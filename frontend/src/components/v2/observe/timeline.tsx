// V2 Timeline — what happened, in order.
//
// WHY THIS EXISTS
//
// The console had two ways to look at what the system did, and neither one
// told a story.
//
// The LIVE STREAM is a firehose: every event, flat, newest first. It is the
// right tool when you do not know what broke and you want to see everything.
// It is the wrong tool when you know WHICH run went wrong and want to read
// what happened to it — because a run's events are scattered through the
// stream, interleaved with every other run's.
//
// The RUNS list is the other way: one row per run, with a status. It is the
// right tool for "show me the history" and the wrong tool for "show me what
// the agent actually did" — because the detail lives in the journal, behind
// a click.
//
// The Timeline is the surface between them: the SAME events, read as a
// NARRATIVE. Events are grouped into runs (see `groups.ts`), each run is
// named after what it was for, and each event says what it MEANS (see
// `kinds.ts`) instead of only naming itself.
//
// THE JOIN KEY
//
// `correlation_id`. It is the run id in this console — `task.received` and
// `task.completed` share one, the Runs list keys on it, the approvals carry
// it, the escalation links carry it. The Timeline groups on it.
//
// HISTORY VS THE LIVE WINDOW
//
// The browser's SSE buffer holds the last 300 events. That is a WINDOW, not
// a history: a run that finished an hour ago is gone from it. So when the
// operator focuses a run, the Timeline reads that run's arc from the JOURNAL
// (`/api/journal?correlation_id=…`) and merges the live events into it — the
// run's complete story, however long ago it happened.
//
// The global view is the live window, and the header says so. A surface that
// shows 300 events and calls itself a history is lying by omission.
import * as React from "react";
import { History } from "lucide-react";
import { getJSON } from "@/app/api";
import { useEvents, type AgentEvent } from "@/app/events";
import { RUN_EVENTS_LIMIT, mergeEvents } from "@/lib/rundetail";
import { cn, fmtTime } from "@/app/utils";
import { Page, EmptyState } from "@/components/ui/v2/page";
import { LANES, laneOf, shortRunId, summarize, toneOf } from "./kinds";
import { FilterBar, filterEvents, useEventFilters } from "./filters";
import { groupByRun } from "./groups";
import { usePolled } from "./poll";

/** The dot colour of a lane. */
const LANE_DOT: Record<string, string> = {
  wake: "bg-status-info",
  plan: "bg-accent",
  act: "bg-ink-muted",
  guard: "bg-status-warn",
  outcome: "bg-status-good",
  other: "bg-line-strong",
};

/** How the run list is polled — the labels do not change second by second. */
const RUNS_MS = 15_000;

/** What the runs list says about one run. */
interface RunLabel {
  intent: string;
  status: string;
  durationMs: number;
}

export function TimelineV2() {
  const { events } = useEvents();
  const { filters, toggleLane, setQuery, focusRun, clear } = useEventFilters();

  // The run names. A correlation id on its own says nothing to a human; the
  // runs list says what the run was FOR.
  const runs = usePolled("runs", () => getJSON("/api/runs", { limit: "50" }), RUNS_MS);
  const labels = React.useMemo(() => {
    const map = new Map<string, RunLabel>();
    for (const r of runs.data?.runs ?? []) {
      if (!r.correlation_id) continue;
      map.set(r.correlation_id, {
        intent: r.intent || "",
        status: r.status || "",
        durationMs: r.duration_ms || 0,
      });
    }
    return map;
  }, [runs.data]);

  // The focused run's arc, read from the journal — the history the browser's
  // live buffer does not keep.
  const [arc, setArc] = React.useState<AgentEvent[] | null>(null);
  const [arcError, setArcError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const corr = filters.correlation;
    if (!corr) {
      setArc(null);
      setArcError(null);
      return;
    }
    let stopped = false;
    setArc(null);
    getJSON("/api/journal", { correlation_id: corr, limit: RUN_EVENTS_LIMIT })
      .then((d) => {
        if (stopped) return;
        setArc(d.events ?? []);
        setArcError(null);
      })
      .catch((e) => {
        if (stopped) return;
        setArcError((e as Error).message);
      });
    return () => {
      stopped = true;
    };
  }, [filters.correlation]);

  // The events the timeline reads: the live buffer, plus the focused run's
  // journal arc. `mergeEvents` de-duplicates by journal sequence, so an event
  // delivered by both paths is one event.
  const merged = React.useMemo(() => {
    if (!arc) return events;
    return mergeEvents(arc, events);
  }, [arc, events]);

  const shown = filterEvents(merged, filters);
  const groups = React.useMemo(() => groupByRun(shown), [shown]);
  const focused = filters.correlation;

  return (
    <Page
      icon={History}
      title="Timeline"
      description="what happened, in order — every run read as a story"
      width="wide"
      actions={
        <span className="text-xs text-ink-muted">
          {focused ? "this run's full history" : "the last 300 events"}
        </span>
      }
    >
      <FilterBar
        filters={filters}
        events={merged}
        onToggleLane={toggleLane}
        onQuery={setQuery}
        onFocusRun={focusRun}
        onClear={clear}
      />

      {arcError && (
        <p
          role="alert"
          className="rounded-control border border-status-warn/40 bg-status-warn/10 px-inline py-field-gap text-xs text-status-warn"
        >
          The run's history could not be read from the journal: {arcError}. What is shown below is
          only the part of it this browser has seen.
        </p>
      )}

      {groups.length === 0 ? (
        <EmptyState
          icon={History}
          title={merged.length === 0 ? "Nothing has happened yet" : "Nothing matches these filters"}
          description={
            merged.length === 0
              ? "The timeline fills as the daemon publishes. It shows the last 300 events until you focus a run — then it reads that run's full history from the journal."
              : "There are events, but none of them survive the current filters."
          }
        />
      ) : (
        <ol className="flex flex-col gap-block">
          {groups.map((group, gi) => {
            const label = group.runId ? labels.get(group.runId) : undefined;
            const title = group.runId
              ? label?.intent || "run"
              : "The daemon itself";
            return (
              <li key={`${group.runId}-${gi}`}>
                <RunHeader
                  title={title}
                  runId={group.runId}
                  status={label?.status}
                  lanes={group.lanes}
                  count={group.events.length}
                  startedAt={group.startedAt}
                  focused={focused === group.runId && group.runId !== ""}
                  onFocus={() => focusRun(group.runId || null)}
                />
                <ul className="mt-field-gap flex flex-col gap-px border-l border-line-subtle pl-inline">
                  {group.events.map((e, i) => (
                    <TimelineRow key={e.seq ?? `${e.id}-${i}`} event={e} />
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      )}
    </Page>
  );
}

/**
 * The header of one run's thread.
 *
 * It says what the run was for (from the runs list), whether it is still
 * going, and which phases it went through — the lane dots are the run's
 * shape at a glance.
 */
function RunHeader({
  title,
  runId,
  status,
  lanes,
  count,
  startedAt,
  focused,
  onFocus,
}: {
  title: string;
  runId: string;
  status?: string;
  lanes: string[];
  count: number;
  startedAt: number;
  focused: boolean;
  onFocus: () => void;
}) {
  const tone =
    status === "failed" || status === "abandoned"
      ? "text-status-bad"
      : status === "running"
        ? "text-accent"
        : status === "completed"
          ? "text-status-good"
          : "text-ink-muted";

  return (
    <div className="flex flex-wrap items-center gap-field-gap">
      <span className={cn("text-sm font-semibold text-ink-primary", tone)}>
        {title}
        {runId && (
          <span className="ml-field-gap font-mono text-xs font-normal text-ink-muted">
            {" · "}
            {shortRunId(runId)}
          </span>
        )}
      </span>
      {status && (
        <span className="rounded-control border border-line-default px-field-gap font-mono text-[10px] uppercase tracking-wide text-ink-muted">
          {status}
        </span>
      )}
      <span className="flex items-center gap-field-gap" title={lanes.join(" → ")}>
        {lanes.map((lane) => (
          <span
            key={lane}
            className={cn("size-1.5 rounded-full", LANE_DOT[lane] ?? LANE_DOT.other)}
            title={LANES.find((l) => l.id === lane)?.label}
          />
        ))}
      </span>
      <span className="text-xs text-ink-muted">
        {count} event{count === 1 ? "" : "s"}
        {startedAt > 0 && ` · ${fmtTime(startedAt)}`}
      </span>
      {runId && (
        // The run's own ADDRESS. The focus button below narrows the Timeline
        // to this run; this link LEAVES the Timeline for the run's own page,
        // where the whole arc, the tool calls and the steer controls are.
        <a
          href={`#runs/${encodeURIComponent(runId)}`}
          title="Open this run's own page"
          className={cn(
            "ml-auto rounded-control border border-line-default px-row-gap py-field-gap text-[10px] transition-colors",
            "text-ink-muted hover:text-ink-primary",
            "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
          )}
        >
          open run
        </a>
      )}
      {runId && (
        <button
          type="button"
          onClick={onFocus}
          className={cn(
            "rounded-control border px-row-gap py-field-gap font-mono text-[10px] transition-colors",
            "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
            focused
              ? "border-accent bg-accent/10 text-accent"
              : "border-line-default text-ink-muted hover:text-ink-primary",
          )}
          title={focused ? "Showing this run's full history" : "Show this run's full history"}
        >
          {focused ? "focused" : `focus ${shortRunId(runId)}`}
        </button>
      )}
    </div>
  );
}

/** One event in the story. */
function TimelineRow({ event }: { event: AgentEvent }) {
  const lane = laneOf(event);
  const tone = toneOf(event.kind);
  return (
    <li
      className={cn(
        "flex items-center gap-field-gap rounded-control px-row-gap py-field-gap text-sm",
        tone === "bad" && "bg-status-bad/5",
      )}
    >
      <span className="w-16 shrink-0 font-mono text-[11px] text-ink-muted">
        {fmtTime(event.ts_unix_ms)}
      </span>
      <span
        className={cn("size-1.5 shrink-0 rounded-full", LANE_DOT[lane] ?? LANE_DOT.other)}
        title={LANES.find((l) => l.id === lane)?.label}
      />
      <span className="w-40 shrink-0 truncate font-mono text-[11px] text-ink-secondary">
        {event.kind || "?"}
      </span>
      <span className="min-w-0 flex-1 truncate text-ink-primary">{summarize(event)}</span>
      {event.actor && (
        <span className="hidden shrink-0 text-xs text-ink-muted sm:inline">{event.actor}</span>
      )}
    </li>
  );
}
