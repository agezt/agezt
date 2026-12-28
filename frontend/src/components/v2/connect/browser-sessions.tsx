// Browser sessions: where agents are signed in as the person, the way to end it, and to
// sign in before an agent needs it.
//
// The daemon knows for which site it opened a window, not whether the person signed in there,
// so the page says no more than that.
import * as React from "react";
import { getJSON, postAction } from "@/app/api";
import { fmtDateTime } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { BrowserSignInDialog } from "@/components/v2/connect/browser-sign-in-dialog";
import { ReloadButton } from "@/components/v2/fleet/parts";
import { whenPast } from "@/components/v2/fleet/words";
import type {
  BrowserSessionsResponse,
  BrowserSessionsResponseSessionsItem,
  BrowserSessionsResponseSignIn,
} from "@/app/api/types.generated";

const WINDOW = 60;
const POLL_MS = 2000; // while a sign-in window is open

export function BrowserSessionsV2() {
  const ui = useUI();
  const [read, setRead] = React.useState<BrowserSessionsResponse | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [win, setWin] = React.useState(WINDOW);
  const [asking, setAsking] = React.useState(false);

  const reload = React.useCallback(async () => {
    setLoading(true);
    try {
      setRead(await getJSON("/api/browser_sessions"));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  const desk = read?.sign_in;
  const waiting = desk?.last?.open ?? false;
  React.useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(id);
  }, [waiting, reload]);

  async function signIn(url: string, session = "") {
    await postAction("/api/browser_sessions/sign_in", { url, session });
    await reload();
  }

  async function signInAgain(site: string, session: string) {
    setBusy(session);
    try {
      await signIn(`https://${site}/`, session);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function end(id: string) {
    const ok = await ui.confirm({
      title: `End session "${id}"?`,
      message:
        "Agents are signed out of every site in it, and what the browser kept there is deleted. Somebody has to sign in again before they can go on.",
      confirmLabel: "End session",
      danger: true,
    });
    if (!ok) return;
    setBusy(id);
    try {
      await postAction("/api/browser_sessions/end", { id });
      ui.toast(`Ended "${id}"`, "success");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
      await reload();
    }
  }

  const sessions = read?.sessions ?? [];
  const more = (read?.count ?? 0) - sessions.length;
  return (
    <Page
      title="Browser Sessions"
      description="Where agents can act as you: the sites you signed in to for them."
      actions={
        <>
          <ReloadButton onClick={() => void reload()} loading={loading} />
          {desk && !desk.unavailable && (
            <Button variant="primary" disabled={waiting} onClick={() => setAsking(true)}>
              Sign in to a site
            </Button>
          )}
        </>
      }
    >
      {asking && desk && (
        <BrowserSignInDialog computer={desk.computer} onClose={() => setAsking(false)} onOpen={(address) => signIn(address)} />
      )}
      {desk && <SignInNote desk={desk} />}
      {err ? (
        <ErrorState title="The browser sessions could not be read" message={err} onRetry={() => void reload()} />
      ) : !read ? (
        <LoadingState label="Browser Sessions" />
      ) : sessions.length === 0 ? (
        <EmptyState
          title="No browser session"
          description="Sign in to a site here before an agent needs it, or wait until one asks you. The sign-in is kept until you end it."
        />
      ) : (
        <>
          <ul aria-label="Browser sessions" className="divide-y divide-line-subtle border-y border-line-subtle">
            {sessions.slice(0, win).map((s) => (
              <SessionRow key={s.id} session={s} busy={busy === s.id} onEnd={() => void end(s.id)} onSignIn={desk && !desk.unavailable && !waiting ? (site) => void signInAgain(site, s.id) : undefined} />
            ))}
          </ul>
          {sessions.length > win && (
            <Button className="self-start" onClick={() => setWin((w) => w + WINDOW)}>
              Show {Math.min(WINDOW, sessions.length - win)} more
            </Button>
          )}
          {more > 0 && <p className="text-sm text-ink-muted">{more} older sessions are not shown. End some of these to see them.</p>}
        </>
      )}
    </Page>
  );
}

/** What the person must know of the window: that it waits for them, or why it did not work. */
function SignInNote({ desk }: { desk: BrowserSessionsResponseSignIn }) {
  const last = desk.last;
  let text: React.ReactNode = null;
  if (desk.unavailable) text = <>You cannot sign in from here. {desk.unavailable}</>;
  else if (last?.open)
    text = (
      <>
        A window for <span className="font-medium text-ink-primary">{last.site}</span> is open on {desk.computer}. Sign in there, then
        close the browser.
      </>
    );
  else if (last?.problem)
    text = (
      <>
        The last sign-in, {whenPast(last.opened_ms)}, did not work: {last.problem}
      </>
    );
  return (
    <div role="status" className={text ? "break-words text-sm text-ink-secondary" : "sr-only"}>
      {text}
    </div>
  );
}

function SessionRow({
  session: s,
  busy,
  onEnd,
  onSignIn,
}: {
  session: BrowserSessionsResponseSessionsItem;
  busy: boolean;
  onEnd: () => void;
  /** Opens a window for a site again; undefined while that is not possible. */
  onSignIn?: (site: string) => void;
}) {
  const signIns = s.sign_ins ?? [];
  const pages = s.pages ?? [];
  return (
    <li className="flex items-start gap-field-gap py-inline">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-row-gap gap-y-1">
          <h2 className="break-all text-base font-semibold text-ink-primary">{s.id}</h2>
          {s.in_use ? (
            <Badge tone="accent">Open now</Badge>
          ) : (
            s.used_ms > 0 && (
              <span className="text-sm text-ink-muted" title={fmtDateTime(s.used_ms)}>
                last used {whenPast(s.used_ms)}
              </span>
            )
          )}
        </div>
        {signIns.map((i) => (
          <p key={i.site} className="break-words text-sm text-ink-secondary" title={fmtDateTime(i.unix_ms)}>
            You opened <span className="font-medium text-ink-primary">{i.site}</span> to sign in, {whenPast(i.unix_ms)}.{" "}
            {onSignIn && !s.in_use && (
              <button
                type="button"
                className="text-accent underline-offset-2 hover:underline disabled:opacity-50"
                disabled={busy}
                aria-label={`Sign in again at ${i.site} in ${s.id}`}
                onClick={() => onSignIn(i.site)}
              >
                Sign in again
              </button>
            )}
          </p>
        ))}
        {signIns.length === 0 && (
          <p className="text-sm text-ink-secondary">No window was opened for you here. An agent may have signed in itself.</p>
        )}
        {pages.length > 0 && <p className="break-words text-sm text-ink-muted">Pages kept from {pages.join(", ")}</p>}
      </div>
      <Button
        onClick={onEnd}
        disabled={busy || s.in_use}
        title={s.in_use ? "A browser has it open. Wait until it is closed." : undefined}
        aria-label={`End session ${s.id}`}
      >
        End
      </Button>
    </li>
  );
}
