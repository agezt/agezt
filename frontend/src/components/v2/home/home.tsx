// Home: the day so far, what waits for you, and the place to ask for the next thing.
//
// It answers in this order: how did today go (the sentence), when and who (the strip),
// what needs a decision, what happened, what comes next. How the daemon itself is doing
// is one fold at the end, because on a good day nobody asks.
//
// A read that fails is said, and what was read before stays: a page of zeroes after a
// blip looks like a quiet day.
import * as React from "react";
import { ArrowUp } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { money } from "@/app/format";
import { useEvents } from "@/app/events";
import { cn, fmtClock, fmtWhen } from "@/app/utils";
import { Face } from "@/components/Face";
import { Badge, Button, ButtonLink } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Page } from "@/components/ui/v2/page";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import { usePolled } from "@/components/v2/observe/poll";
import { SpendingLimit, spendSub, spendTone } from "@/components/v2/observe/spending-limit";
import { APPROVAL_GLANCE, approvalLabel, approvalToolLine, approvableAtAGlance, useApprovalsQueue, type ApprovalDecision, type PendingApproval } from "@/lib/approvals";
import { useConsoleName } from "@/lib/brand";
import { useChat } from "@/lib/chatStore";
import { scheduleJobTitle } from "@/lib/fleet";
import { goToView } from "@/lib/nav";
import { openRun } from "@/lib/runnav";
import { DayStrip, HOUSE, type Due } from "./day-strip";
import { asked, dayOf, headline, outcome, type Work } from "./day";

/** The events that change what this page shows. */
const MOVES = /^(task\.(received|completed|failed|cancelled)|schedule\.|standing\.)/;
const PAGE = 200;
/** A day that has more runs than this is drawn from its latest ones, and says so. */
const PAGES = 3;
const HAPPENED = 6;
const NEXT = 4;
const ASKS = 3;

interface Today {
  works: Work[];
  /** The day had more than was read. */
  cut: boolean;
}

async function readToday(): Promise<Today> {
  const { start } = dayOf(Date.now());
  const works: Work[] = [];
  let cursor = "";
  for (let i = 0; i < PAGES; i++) {
    const page = await getJSON("/api/runs", { limit: String(PAGE), ...(cursor ? { cursor } : {}) });
    const rows = page.runs ?? [];
    works.push(...rows);
    cursor = page.next_cursor;
    if (!cursor || rows.length === 0 || rows[rows.length - 1].started_unix_ms < start) return { works, cut: false };
  }
  return { works, cut: true };
}

function useNow(everyMs: number): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/** "14:30", "tomorrow 08:00", "Mon 08:00". */
function nextWhen(ms: number, now: number): string {
  const clock = fmtClock(ms);
  const { end } = dayOf(now);
  if (ms < end) return clock;
  if (ms < dayOf(end).end) return `tomorrow ${clock}`;
  return `${new Date(ms).toLocaleDateString("en", { weekday: "short" })} ${clock}`;
}

export function Home() {
  const now = useNow(30_000);
  const { events, subscribe } = useEvents();
  const { name: house } = useConsoleName();

  const today = usePolled(`today-${dayOf(now).start}`, readToday, 20_000);
  const agents = usePolled("agents", () => getJSON("/api/agents", {}), 60_000);
  const schedules = usePolled("schedules", () => getJSON("/api/schedules"), 60_000);
  const spend = usePolled("spend", () => getJSON("/api/budget"), 60_000);
  const version = usePolled("version", () => getJSON("/api/version"), 300_000);
  const attention = usePolled("attention", () => getJSON("/api/attention", { window: "60m" }), 15_000);
  const queue = useApprovalsQueue();

  // Work that starts or ends shows at once, not at the next poll.
  const { reload: reloadToday } = today;
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe((e) => {
      if (!MOVES.test(e.kind ?? "")) return;
      clearTimeout(timer);
      timer = setTimeout(reloadToday, 400);
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [subscribe, reloadToday]);

  const names = React.useMemo(
    () => new Map((agents.data?.profiles ?? []).map((a) => [a.slug, a.name || a.slug])),
    [agents.data],
  );
  const nameOf = (slug: string) => (slug === HOUSE ? house : names.get(slug) ?? slug);

  const day = dayOf(now);
  const all = today.data?.works ?? [];
  const works = asked(all, day, now);
  const latest = (works.length > 0 ? works : all.filter((w) => !w.parent_correlation))
    .slice()
    .sort((a, b) => b.started_unix_ms - a.started_unix_ms)
    .slice(0, HAPPENED);
  const due: Due[] = (schedules.data?.schedules ?? [])
    .filter((s) => s.enabled && s.next_run_unix > 0)
    .map((s) => ({
      id: s.id,
      agent: s.agent || HOUSE,
      what: s.agent && s.intent ? s.intent : scheduleJobTitle(s as Parameters<typeof scheduleJobTitle>[0]),
      at: s.next_run_unix * 1000,
    }))
    .filter((d) => d.at > now)
    .sort((a, b) => a.at - b.at);
  const flagged = (attention.data?.items ?? []).filter((a) => a.kind !== "approval");
  const waiting = queue.pending.length;

  const unread = [
    today.error && "today's work",
    queue.error && "what waits for you",
    agents.error && "the agents",
    schedules.error && "the schedules",
    spend.error && "today's spend",
    attention.error && "what was flagged",
  ].filter(Boolean) as string[];

  const lastMinute = events.filter((e) => (e.ts_unix_ms ?? 0) >= now - 60_000).length;

  return (
    <Page
      width="wide"
      title={today.data || today.error ? headline(today.data ? works : null, queue.error || queue.loading && !waiting ? null : waiting) : "Today"}
      description={
        <>
          {new Date(now).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" })}
          {spend.data && `. Spent ${money(spend.data.spent_mc)} ${spendSub(spend.data).replace(/ · .*/, "")}.`}
        </>
      }
      className="gap-section"
    >
      {unread.length > 0 && (
        <p role="alert" className="rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
          Could not read {unread.join(", ")}. What you see is from the last time it worked.
        </p>
      )}

      {(waiting > 0 || flagged.length > 0) && (
        <section aria-labelledby="needs-you" className="rounded-2xl bg-ask-surface p-gutter">
          <h2 id="needs-you" className="text-lg font-semibold text-ask-ink">
            Needs you
          </h2>
          <ul className="mt-inline grid gap-block xl:grid-cols-2">
            {queue.pending.slice(0, ASKS).map((a, i) => (
              <Ask key={a.id || i} ask={a} onDecided={() => void queue.reload()} />
            ))}
            {flagged.slice(0, ASKS).map((a) => (
              <li key={a.id} className="flex items-start gap-inline">
                <Face slug="agezt" mood="trouble" size={36} />
                <p className="min-w-0 break-words pt-1.5 text-sm text-ink-primary">
                  {a.summary}{" "}
                  {a.href && (
                    <a href={a.href} className="font-medium underline underline-offset-2">
                      Open it
                    </a>
                  )}
                </p>
              </li>
            ))}
          </ul>
          {waiting > ASKS && (
            <ButtonLink href="#approvals" variant="secondary" className="mt-block">
              See all {waiting}
            </ButtonLink>
          )}
        </section>
      )}

      <div>
        <DayStrip works={works} due={due} nameOf={nameOf} now={now} />
        {today.data?.cut && (
          <p className="mt-field-gap text-sm text-ink-muted">A busy day: this shows its latest {today.data.works.length} runs.</p>
        )}
      </div>

      <Composer house={house} />

      <div className="grid gap-section lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-labelledby="happened">
          <h2 id="happened" className="text-lg font-semibold text-ink-primary">
            {works.length > 0 || latest.length === 0 ? "What happened" : "The last time they worked"}
          </h2>
          {latest.length === 0 ? (
            <p className="mt-field-gap max-w-prose text-sm text-ink-muted">
              Nothing yet. Ask for something above, and the answer and the way to it show up here.
            </p>
          ) : (
            <ul className="mt-field-gap divide-y divide-line-subtle">
              {latest.map((w) => (
                <Happened key={w.correlation_id} work={w} nameOf={nameOf} now={now} />
              ))}
            </ul>
          )}
          {latest.length > 0 && (
            <a href="#runs" className="mt-field-gap inline-block text-sm font-medium text-accent hover:underline">
              All runs
            </a>
          )}
        </section>

        <section aria-labelledby="next">
          <h2 id="next" className="text-lg font-semibold text-ink-primary">
            Next up
          </h2>
          {due.length === 0 ? (
            <p className="mt-field-gap text-sm text-ink-muted">
              Nothing is planned.{" "}
              <a href="#schedules" className="font-medium text-accent hover:underline">
                Plan something
              </a>
            </p>
          ) : (
            <ul className="mt-field-gap divide-y divide-line-subtle">
              {due.slice(0, NEXT).map((d) => (
                <li key={d.id} className="flex items-start gap-inline py-inline">
                  <Face slug={d.agent || "agezt"} mood="asleep" size={32} />
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-sm text-ink-primary">{d.what}</p>
                    <p className="text-xs text-ink-muted">
                      {nameOf(d.agent)}, {nextWhen(d.at, now)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Disclosure summary="Spending and system">
        <div className="grid gap-block pt-field-gap lg:grid-cols-[minmax(0,1fr)_20rem]">
          <StatGrid>
            <StatTile label="Spent today" value={spend.data ? money(spend.data.spent_mc) : "Not read"} tone={spendTone(spend.data)} sub={spendSub(spend.data)} />
            <StatTile label="Agents" value={agents.data ? names.size : "Not read"} />
            <StatTile label="Events in the last minute" value={lastMinute} />
            <StatTile label="Version" value={version.data?.agezt || "Not read"} sub={version.data?.revision?.slice(0, 8)} />
          </StatGrid>
          <SpendingLimit budget={spend.data} onChange={spend.reload} />
        </div>
      </Disclosure>
    </Page>
  );
}

function Happened({ work, nameOf, now }: { work: Work; nameOf: (slug: string) => string; now: number }) {
  const o = outcome(work.status);
  const reply = work.answer_preview.trim();
  return (
    <li>
      <button
        type="button"
        onClick={() => openRun(work.correlation_id)}
        className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-inline rounded-lg px-2 py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <Face slug={work.agent || "agezt"} mood={o === "running" ? "working" : o === "failed" ? "trouble" : "idle"} size={32} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-medium text-ink-primary">{work.intent || "Untitled work"}</span>
          {reply && <span className="line-clamp-2 break-words text-sm text-ink-muted">{reply}</span>}
          <span className="block text-xs text-ink-muted">
            {nameOf(work.agent)}, {fmtWhen(work.started_unix_ms, now)}
          </span>
        </span>
        {o !== "done" && (
          <Badge tone={o === "failed" ? "bad" : o === "running" ? "accent" : "neutral"}>
            {o === "failed" ? "Failed" : o === "running" ? "Running" : "Stopped"}
          </Badge>
        )}
      </button>
    </li>
  );
}

function Ask({ ask, onDecided }: { ask: PendingApproval; onDecided: () => void }) {
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState("");
  const label = approvalLabel(ask);
  async function decide(decision: ApprovalDecision) {
    setBusy(true);
    setFailed("");
    try {
      await postAction("/api/decide", { id: ask.id!, decision });
    } catch (e) {
      setFailed((e as Error).message);
    } finally {
      setBusy(false);
      onDecided();
    }
  }
  return (
    <li className="flex items-start gap-inline">
      <Face slug="agezt" mood="asking" size={36} />
      <div className="min-w-0">
        <p className="break-words pt-1.5 text-sm font-medium text-ink-primary">{label}</p>
        {ask.input && (
          <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-md bg-surface-raised px-2.5 py-2 font-mono text-xs text-ink-primary">
            {ask.input.length > APPROVAL_GLANCE ? `${ask.input.slice(0, APPROVAL_GLANCE)}…` : ask.input}
          </pre>
        )}
        <p className="mt-1 text-xs text-ask-ink">
          {[
            ask.actor && `Asked by ${ask.actor}`,
            approvalToolLine(ask) && `with the tool ${approvalToolLine(ask)}`,
          ]
            .filter(Boolean)
            .join(" ")}{" "}
          <a href="#approvals" className="font-medium underline underline-offset-2">
            All details
          </a>
        </p>
        {ask.id && (
          <div className="mt-field-gap flex gap-field-gap">
            {approvableAtAGlance(ask) ? (
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void decide("grant")} aria-label={`Approve ${label}`}>
                Approve
              </Button>
            ) : (
              <ButtonLink size="sm" variant="primary" href="#approvals" aria-label={`Review ${label}`}>
                Review
              </ButtonLink>
            )}
            <Button size="sm" disabled={busy} onClick={() => void decide("deny")} aria-label={`Deny ${label}`}>
              Deny
            </Button>
          </div>
        )}
        {failed && (
          <p role="alert" className="mt-1 text-sm text-status-bad">
            {failed}
          </p>
        )}
      </div>
    </li>
  );
}

function Composer({ house }: { house: string }) {
  const chat = useChat();
  const [text, setText] = React.useState("");
  const [starting, setStarting] = React.useState("");
  const ask = (e: React.FormEvent) => {
    e.preventDefault();
    const say = text.trim();
    if (!say) return;
    if (chat.busy) {
      // A new chat would stop the answer that is being written; wait in line instead.
      chat.enqueue(say);
      goToView("chat");
      return;
    }
    chat.newChat();
    setStarting(say);
  };
  // `send` carries the messages of the render it belongs to, so the new chat has to be
  // on screen first: sent at once, the old conversation would go along with it.
  const fresh = chat.messages.length === 0;
  React.useEffect(() => {
    if (!starting || !fresh) return;
    setStarting("");
    chat.send(starting);
    goToView("chat");
  }, [starting, fresh, chat]);
  return (
    <form
      onSubmit={ask}
      className={cn(
        "flex items-center gap-field-gap rounded-2xl border border-line-control bg-surface-raised py-field-gap pl-block pr-field-gap shadow-e1",
        "focus-within:ring-2 focus-within:ring-focus-ring",
      )}
    >
      <label htmlFor="ask-next" className="sr-only">
        What should {house} do next?
      </label>
      <input
        id="ask-next"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={`What should ${house} do next?`}
        autoComplete="off"
        className="h-10 min-w-0 flex-1 bg-transparent text-base text-ink-primary outline-none placeholder:text-ink-muted"
      />
      <Button type="submit" variant="primary" size="icon" className="size-10 rounded-xl" disabled={!text.trim()} aria-label="Ask" title="Ask">
        <ArrowUp />
      </Button>
    </form>
  );
}
