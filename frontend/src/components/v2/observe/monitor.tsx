// V2 Mission Control — the cockpit.
//
// WHY THIS EXISTS
//
// The legacy Mission Control was the only page in the console that answered
// "is anything wrong right now", and it answered it with a page that had been
// designed once and never re-examined: a four-tile row, an attention list, a
// live-stream strip and a side rail, on the legacy tokens and the legacy
// widgets.
//
// The V2 cockpit keeps the same four questions and answers them on the V2
// primitives:
//
//   1. how fast is the system moving?      (events per second)
//   2. what is running right now?          (runs in flight)
//   3. what wants my eyes?                 (approvals, pulse asks)
//   4. what has it cost?                   (spend today)
//
// and adds the fifth the legacy page was missing: WHAT TO LOOK AT NEXT. The
// cockpit is where an operator starts, so it should say where the answers
// live — the Timeline for the story, Runs for the history, Chat to talk to the
// agent.
//
// THE ERROR IS NOT A ZERO
//
// The legacy page had a comment worth keeping: when the daemon could not be
// read, the numbers were the LAST values the page read, not a current
// reading — and the page said so. A cockpit that silently shows zeroes after
// a blip is worse than one that shows nothing, because it looks healthy. So
// the banner is here, and the numbers keep their last values.
import * as React from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  CircleDollarSign,
  Gauge,
  ListTree,
  MessageSquare,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Waves,
} from "lucide-react";
import { getJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { cn, fmtTime } from "@/app/utils";
import { Page } from "@/components/ui/v2/page";
import { StatGrid, StatRow, StatTile } from "@/components/ui/v2/tiles";
import { SpendingLimit, spendSub, spendTone, spentText } from "./spending-limit";
import { usePolled } from "./poll";

/** How often the cockpit re-reads the daemon. */
const PULSE_MS = 10_000;
/** How often the attention queue re-reads. */
const ATTENTION_MS = 15_000;
/** How often the spend tile re-reads. */
const SPEND_MS = 60_000;
/** The window the attention queue reads. */
const ATTENTION_WINDOW = "5m";

export function MonitorV2() {
  const { events } = useEvents();

  const runs = usePolled("runs", () => getJSON("/api/runs", { limit: "100" }), PULSE_MS);
  const agents = usePolled("agents", () => getJSON("/api/agents", {}), PULSE_MS);
  const approvals = usePolled("approvals", () => getJSON("/api/approvals"), PULSE_MS);
  const version = usePolled("version", () => getJSON("/api/version"), 60_000);
  const spend = usePolled("spend", () => getJSON("/api/budget"), SPEND_MS);
  const attention = usePolled(
    "attention",
    () => getJSON("/api/attention", { window: ATTENTION_WINDOW }),
    ATTENTION_MS,
  );

  // The live window: the last minute of events, capped. The events/sec figure
  // is measured over THIS window, so it says what the system is doing now
  // rather than what it did over the lifetime of the tab.
  const recent = React.useMemo(() => {
    const cutoff = Date.now() - 60_000;
    return events.filter((e) => (e.ts_unix_ms ?? 0) >= cutoff).slice(0, 200);
  }, [events]);

  const eventsPerSec = React.useMemo(() => {
    if (recent.length < 2) return 0;
    const span = (recent[recent.length - 1].ts_unix_ms! - recent[0].ts_unix_ms!) / 1000;
    return span > 0 ? +(recent.length / span).toFixed(2) : 0;
  }, [recent]);

  const running = (runs.data?.runs ?? []).filter((r) => r.status === "running");
  const awaiting = approvals.data?.count ?? 0;
  const agentCount = agents.data?.profiles?.length ?? agents.data?.total ?? 0;

  // The cockpit's own health. Any of these reads failing is worth saying
  // out loud — the tile values stay at their last good reading.
  const failures = [
    runs.error && "the run list",
    approvals.error && "the approval queue",
    agents.error && "the agent roster",
    version.error && "the daemon version",
    spend.error && "today's spend",
  ].filter(Boolean) as string[];

  return (
    <Page
      icon={Gauge}
      title="Mission Control"
      description="what the system is doing right now — refreshed every ten seconds"
      width="wide"
      actions={
        <button
          type="button"
          onClick={() => {
            runs.reload();
            approvals.reload();
            agents.reload();
            version.reload();
            spend.reload();
            attention.reload();
          }}
          title="Refresh"
          className={cn(
            "inline-flex h-8 w-8 items-center justify-center rounded-control border border-line-default text-ink-muted",
            "outline-none transition-colors hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring",
          )}
        >
          <RefreshCw className={cn("size-4", runs.loading && "animate-spin")} />
        </button>
      }
    >
      {failures.length > 0 && (
        <p
          role="alert"
          className="rounded-control border border-status-bad/40 bg-status-bad/10 px-inline py-field-gap text-xs text-status-bad"
        >
          The daemon could not be read ({failures.join(", ")}). The numbers below are the last values
          this page read, not a current reading.
        </p>
      )}

      <StatGrid>
        <StatTile
          icon={Radio}
          label="Events/sec"
          value={eventsPerSec.toFixed(2)}
          tone={eventsPerSec > 1 ? "good" : "muted"}
          hint="how many journal events the daemon published in the last minute"
        />
        <StatTile
          icon={Activity}
          label="Runs in flight"
          value={running.length}
          tone={running.length > 0 ? "accent" : "muted"}
          hint="runs the daemon is working on right now"
        />
        <StatTile
          icon={AlertTriangle}
          label="Awaiting you"
          value={awaiting}
          tone={awaiting > 0 ? "warn" : "muted"}
          hint="approvals waiting for a decision"
        />
        <StatTile
          icon={CircleDollarSign}
          label="Spend today"
          value={spend.data ? spentText(spend.data.spent_mc) : "—"}
          tone={spendTone(spend.data)}
          hint="what the daemon has spent today, against its daily limit"
          sub={spendSub(spend.data)}
        />
      </StatGrid>

      <div className="grid gap-block lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-block">
          <AttentionCard
            items={attention.data?.items ?? []}
            error={attention.error}
            loading={attention.loading && attention.data === null}
          />
          <InFlightCard runs={running} />
        </div>

        <aside className="flex min-w-0 flex-col gap-block">
          <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">System</h2>
            <dl className="mt-field-gap flex flex-col gap-field-gap">
              <StatRow
                icon={ShieldCheck}
                label="Daemon version"
                value={version.data?.agezt || "—"}
                mono
              />
              {version.data?.revision && (
                <StatRow label="Build" value={version.data.revision.slice(0, 8)} mono />
              )}
              <StatRow icon={Bot} label="Agents" value={agentCount} />
              <StatRow icon={Waves} label="Live events" value={`${recent.length}/60s`} />
            </dl>
          </section>

          <SpendingLimit budget={spend.data} onChange={spend.reload} />

          <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
            <h2 className="flex items-center gap-field-gap text-xs font-semibold uppercase tracking-wider text-ink-muted">
              <Sparkles className="size-3.5" />
              Where to look
            </h2>
            <ul className="mt-field-gap flex flex-col gap-field-gap text-sm">
              <li>
                <WhereLink href="#timeline" icon={Waves}>
                  Timeline — what happened, in order
                </WhereLink>
              </li>
              <li>
                <WhereLink href="#runs" icon={ListTree}>
                  Runs — the history, searchable
                </WhereLink>
              </li>
              <li>
                <WhereLink href="#chat" icon={MessageSquare}>
                  Chat — talk to the agent
                </WhereLink>
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </Page>
  );
}

/** One "where to look" link. */
function WhereLink({
  href,
  icon: Icon,
  children,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      className={cn(
        "flex items-center gap-field-gap text-ink-secondary transition-colors",
        "outline-none hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring",
      )}
    >
      <Icon className="size-3.5 shrink-0 text-ink-muted" />
      {children}
    </a>
  );
}

/**
 * The attention queue — the items that want the operator's eyes.
 *
 * The three states are distinct and all three are honest: a queue that could
 * not be read is NOT an empty queue, and the card says so. That distinction
 * is the whole point of the card: "nothing requires your eyes" and "I could
 * not find out" are different sentences.
 */
function AttentionCard({
  items,
  error,
  loading,
}: {
  items: { id: string; kind: string; summary: string; ts: number }[];
  error: string | null;
  loading: boolean;
}) {
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
      <header className="flex items-center justify-between gap-field-gap">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
          Needs your attention
        </h2>
        <span className="text-[11px] text-ink-muted">last 5 minutes</span>
      </header>

      {error ? (
        <p className="mt-field-gap text-sm text-ink-muted">
          The attention queue could not be read, so this is not a statement that nothing needs you.
        </p>
      ) : loading ? (
        <p className="mt-field-gap text-sm text-ink-muted">Reading the attention queue…</p>
      ) : items.length === 0 ? (
        <p className="mt-field-gap text-sm text-ink-muted">
          Nothing requires your eyes. The system is running cleanly.
        </p>
      ) : (
        <ul className="mt-field-gap flex flex-col gap-field-gap">
          {items.map((a) => (
            <li
              key={a.id}
              className="flex items-start gap-field-gap rounded-control border border-line-subtle bg-surface-sunken px-row-gap py-field-gap text-sm"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-status-warn" />
              <span className="min-w-0 flex-1 break-words text-ink-primary">{a.summary}</span>
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-wide text-ink-muted">
                {a.kind}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The runs in flight.
 *
 * The cockpit's second question — "what is running right now" — is a question
 * about the RUN LIST, not about the event stream. The event stream says what
 * the daemon is doing; the run list says what it is working ON.
 */
function InFlightCard({
  runs,
}: {
  runs: {
    correlation_id: string;
    status: string;
    intent: string;
    phase?: string;
    tool?: string;
    started_unix_ms: number;
  }[];
}) {
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
      <header className="flex items-center justify-between gap-field-gap">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">In flight</h2>
        <span className="text-[11px] text-ink-muted">{runs.length}</span>
      </header>

      {runs.length === 0 ? (
        <p className="mt-field-gap text-sm text-ink-muted">
          Nothing is running right now. Start a run from Chat or the CLI.
        </p>
      ) : (
        <ul className="mt-field-gap flex flex-col gap-field-gap">
          {runs.map((r) => (
            <li
              key={r.correlation_id || r.started_unix_ms}
              className="flex items-center gap-field-gap rounded-control border border-line-subtle bg-surface-sunken px-row-gap py-field-gap text-sm"
            >
              <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />
              <span className="min-w-0 flex-1 truncate text-ink-primary">
                {r.intent || r.correlation_id || "run"}
              </span>
              {(r.phase || r.tool) && (
                <span className="shrink-0 text-xs text-accent">
                  {[r.phase, r.tool].filter(Boolean).join(" · ")}
                </span>
              )}
              <span className="shrink-0 font-mono text-[11px] text-ink-muted">
                {fmtTime(r.started_unix_ms)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
