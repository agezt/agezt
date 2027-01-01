import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff } from "lucide-react";
import { HTTPError, getJSON, postJSON } from "@/app/api";
import { onSignedIn, onSignedOut, tellSignedIn } from "@/app/api/signed-out";
import { Face } from "@/components/Face";
import type { FaceMood } from "@/lib/agent";
import { Button } from "@/components/ui/v2/button";
import { Input } from "@/components/ui/v2/input";
import { useConsoleName } from "@/lib/brand";

// The lock in front of the console.
//
// The token in the address loads the page; with a password set, every data route also
// needs the session that POST /api/login gives. AuthGate asks /api/authmeta and draws the
// lock INSTEAD of the app, so nothing is read before the login. With no password set the
// gate lets everything through.
//
// A restart of AGEZT forgets both keys. A page that is open then gets the lock OVER it:
// what was written and not sent is still there after the login.

/** The day strip's sky, standing up: night above, first light at the foot. */
const SKY = "linear-gradient(180deg, var(--sky-night) 0%, var(--sky-night) 30%, var(--sky-dusk) 62%, var(--sky-dawn) 88%, var(--sky-day) 100%)";

/** Which key the console wants: none, the password, or a new link. */
type Gate = "unknown" | "ok" | "password" | "link";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Gate>("unknown");
  const [opened, setOpened] = useState(false); // the app was there before the lock

  // An answer from before the login must not lock the console again after it.
  const logins = useRef(0);

  const probe = useCallback(() => {
    const asked = logins.current;
    getJSON("/api/authmeta")
      .then((m) => {
        if (asked === logins.current) setState(m.authed ? "ok" : m.password_required ? "password" : "link");
      })
      // A failing probe (older daemon without the route, or none at all) must
      // not lock the user out of an otherwise-usable console — fall through to
      // the app and let its own requests surface any real auth error.
      .catch(() => setState((was) => (was === "unknown" ? "ok" : was)));
  }, []);

  useEffect(() => {
    probe();
    const off = [onSignedOut(probe), onSignedIn(probe)];
    return () => off.forEach((f) => f());
  }, [probe]);
  useEffect(() => {
    if (state === "ok") setOpened(true);
  }, [state]);

  if (state === "unknown") return <AuthProbeScreen />;
  const lock =
    state === "password" ? (
      <Login
        again={opened}
        onAuthed={() => {
          logins.current++;
          setState("ok");
          tellSignedIn();
        }}
      />
    ) : state === "link" ? (
      <NewLink />
    ) : null;
  return (
    <>
      {(opened || !lock) && children}
      {lock && (opened ? <Above>{lock}</Above> : lock)}
    </>
  );
}

/**
 * Above draws the lock over the page and everything that floats on it. The rest is made
 * inert, and hears nothing of the lock: an open dialog would else take the keyboard back
 * from the password field, or close at the first click on it with what was written in it.
 */
function Above({ children }: { children: React.ReactNode }) {
  const [place] = useState(() => {
    const el = document.createElement("div");
    el.className = "pointer-events-auto";
    return el;
  });
  // The lock is drawn once its place is in the page: a field takes the focus only there.
  const [placed, setPlaced] = useState(false);
  useLayoutEffect(() => {
    const before = document.activeElement;
    const rest: Element[] = [];
    const quieten = () => {
      for (const el of document.body.children) {
        if (el === place || el.hasAttribute("inert")) continue;
        el.setAttribute("inert", "");
        rest.push(el);
      }
    };
    document.body.append(place);
    quieten();
    // A dialog or a notice that opens under the lock is under it too.
    const more = new MutationObserver(quieten);
    more.observe(document.body, { childList: true });
    const quiet = (e: Event) => e.stopPropagation();
    const noise = ["pointerdown", "mousedown", "touchstart", "click", "focusin", "focusout", "wheel", "touchmove"];
    for (const name of noise) place.addEventListener(name, quiet);
    // No key is for the app: Ctrl+K would open the palette under the lock and take the
    // password. Typing, Tab and Enter need no listener.
    const key = (e: KeyboardEvent) => e.stopImmediatePropagation();
    window.addEventListener("keydown", key, true);
    setPlaced(true);
    return () => {
      for (const name of noise) place.removeEventListener(name, quiet);
      window.removeEventListener("keydown", key, true);
      more.disconnect();
      place.remove();
      for (const el of rest) el.removeAttribute("inert");
      if (before instanceof HTMLElement) before.focus();
    };
  }, [place]);
  return placed ? createPortal(children, place) : null;
}

/** NewLink is for a console without a password: only a new link opens it. */
function NewLink() {
  return (
    <LockScreen mood="asleep" title="This link is no longer valid">
      <p className="mt-1 text-sm text-ink-muted" role="alert">
        AGEZT makes a new link each time it starts. Open the one it printed at its last start.
      </p>
    </LockScreen>
  );
}

/** LockScreen is the sky, the face and the card that every lock stands on. */
function LockScreen({ mood, title, children }: { mood: FaceMood; title: string; children: React.ReactNode }) {
  const { name } = useConsoleName();
  return (
    <div className="fixed inset-0 z-[300] overflow-y-auto" style={{ background: SKY }}>
      <main className="mx-auto flex min-h-full w-full max-w-sm flex-col items-center justify-center p-4">
        {/* It sits on the edge of the card, asleep until the password is right. */}
        <Face slug="agezt" mood={mood} size={112} className="-mb-3" />
        <div className="relative w-full rounded-2xl bg-surface-raised p-gutter shadow-e3">
          <h1 className="truncate text-2xl font-semibold text-ink-primary">{name}</h1>
          <h2 className="mt-block text-lg font-semibold text-ink-primary">{title}</h2>
          {children}
        </div>
      </main>
    </div>
  );
}

export function Login({ onAuthed, again }: { onAuthed: () => void; again?: boolean }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!pw || busy) return;
    setBusy(true);
    setErr("");
    try {
      await postJSON("/api/login", { password: pw });
      setPw("");
      // Verify the session is actually accepted by the DATA routes before
      // revealing the app. In strict mode (token AND session) — or against an
      // older daemon — a token-less password login mints a cookie but every
      // /api/* still 401s; surface that here instead of dropping the user into
      // an app that fails on every request. A failed probe is treated as
      // success (optimistic) so a transient blip never locks a usable console.
      try {
        const m = await getJSON("/api/authmeta");
        if (m.password_required && !m.authed) {
          setErr(
            "The password is right, but the daemon also wants the token (strict mode). Open the link with the token that the daemon prints when it starts.",
          );
          return;
        }
      } catch {
        /* probe failed — be optimistic; the app's own requests surface real errors */
      }
      onAuthed();
    } catch (e) {
      const status = e instanceof HTTPError ? e.status : 0;
      setErr(
        status === 401
          ? "That is not the password."
          : status === 429
            ? "Too many wrong tries. Wait five minutes, then try again."
            : (e as Error).message || "That did not work. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <LockScreen mood={busy ? "working" : err ? "trouble" : pw ? "idle" : "asleep"} title="Console locked">
      <form onSubmit={submit} aria-label="Console login">
        <p className="mt-1 text-sm text-ink-muted">
          {again
            ? "AGEZT was restarted. Enter the password to go on where you were."
            : "Enter the password to wake it up."}
        </p>
        <div className="relative mt-inline">
          <Input
            type={showPw ? "text" : "password"}
            value={pw}
            autoFocus
            autoComplete="current-password"
            onChange={(e) => {
              setPw(e.target.value);
              if (err) setErr("");
            }}
            placeholder="Password"
            aria-label="Console password"
            className="h-12 pr-12 text-base"
          />
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-1.5 top-1.5"
            onClick={() => setShowPw((v) => !v)}
            title={showPw ? "Hide password" : "Show password"}
            aria-label={showPw ? "Hide password" : "Show password"}
          >
            {showPw ? <EyeOff /> : <Eye />}
          </Button>
        </div>
        {err && (
          <p className="mt-row-gap text-sm text-status-bad" role="alert">
            {err}
          </p>
        )}
        <Button type="submit" variant="primary" className="mt-inline h-12 w-full" disabled={busy || !pw} aria-label="Unlock console">
          {busy ? "Checking…" : "Unlock"}
        </Button>
      </form>
    </LockScreen>
  );
}

function AuthProbeScreen() {
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-surface-frame" role="status">
      <div className="flex items-center gap-row-gap text-sm text-ink-muted">
        <Face slug="nobody" shape="circle" mood="working" muted size={28} />
        <span>Checking console session</span>
      </div>
    </div>
  );
}
