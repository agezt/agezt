// V2 Live Stream — the raw firehose, on the V2 primitives.
//
// WHY THIS EXISTS
//
// The Live Stream is the console's DIAGNOSTIC. When something is wrong and
// you do not know what, you want every event, unfiltered, with its payload
// one click away. That job does not change in V2, so this surface keeps the
// legacy behaviour and changes everything else:
//
//   - it reads the V2 event taxonomy, so a row says WHAT the event MEANS
//     ("the run failed — the model refused") instead of only naming it;
//   - it is written on the V2 tokens and the V2 primitives, so it looks like
//     the rest of the V2 shell;
//   - its filters are the SHARED ones (see `filters.tsx`), so the Live Stream
//     and the Timeline filter the same way.
//
// IT STAYS RAW (O4)
//
// The plan's O4 decision: the Timeline sits BESIDE the Live Stream, not
// instead of it. The Live Stream keeps every event, including the ones the
// console has no name for, and keeps the payload. The Timeline groups the
// same events into a story. Both read the same buffer; neither replaces the
// other.
//
// The buffer is the browser's: the SSE provider keeps the last 300 events
// (newest first). This surface shows what the browser has SEEN — it is a
// live window, not a history, and the panel says so.
import * as React from "react";
import { Radio } from "lucide-react";
import { connectionState, useEvents, type AgentEvent } from "@/app/events";
import { cn, fmtTime } from "@/app/utils";
import { Page, EmptyState } from "@/components/ui/v2/page";
import { JsonView } from "@/components/ui/v2/json";
import { LANES, laneOf, shortRunId, summarize, toneOf } from "./kinds";
import { FilterBar, filterEvents, useEventFilters } from "./filters";

/** The dot colour of a lane. */
const LANE_DOT: Record<string, string> = {
  wake: "bg-status-info",
  plan: "bg-accent",
  act: "bg-ink-muted",
  guard: "bg-status-warn",
  outcome: "bg-status-good",
  other: "bg-line-strong",
};

/** The row's own identity — the key it keeps open, and its React key. */
function rowKey(e: AgentEvent, i: number): string {
  return e.seq != null ? `s${e.seq}` : e.id ? `i${e.id}` : `r${i}`;
}

export function LiveStreamV2() {
  const { events, connected, lastEventAt } = useEvents();
  // The freeze. While paused, the list keeps the snapshot it had — a
  // diagnostic you are reading must not change under your cursor.
  //
  // The snapshot is STATE, not a ref: a ref written during render would be
  // one event behind (the effect that fills it runs after the render that
  // reads it), and the first paint would show an empty stream.
  const [snapshot, setSnapshot] = React.useState<AgentEvent[]>([]);
  const [paused, setPaused] = React.useState(false);
  const [open, setOpen] = React.useState<string | null>(null);
  const { filters, toggleLane, setQuery, focusRun, clear } = useEventFilters();

  React.useEffect(() => {
    if (!paused) setSnapshot(events);
  }, [events, paused]);

  const shown = filterEvents(snapshot, filters);
  const link = connectionState({ connected, lastEventAt });
  const tone = link.state === "live" ? "good" : link.state === "stale" ? "warn" : "bad";

  return (
    <Page
      icon={Radio}
      title="Live Stream"
      description="every event the console has seen, newest first — the raw diagnostic"
      width="wide"
      actions={
        <span
          className={cn(
            "inline-flex items-center gap-field-gap rounded-control border px-row-gap py-field-gap text-xs",
            tone === "good"
              ? "border-status-good/40 text-status-good"
              : tone === "warn"
                ? "border-status-warn/40 text-status-warn"
                : "border-status-bad/40 text-status-bad",
          )}
          title={link.label}
        >
          <span className={cn("size-1.5 rounded-full bg-current", connected && "animate-pulse")} />
          {link.state}
        </span>
      }
    >
      <FilterBar
        filters={filters}
        events={snapshot}
        onToggleLane={toggleLane}
        onQuery={setQuery}
        onFocusRun={focusRun}
        onClear={clear}
        paused={paused}
        onTogglePause={() => setPaused((v) => !v)}
      />

      {shown.length === 0 ? (
        <EmptyState
          icon={Radio}
          title={snapshot.length === 0 ? "No events yet" : "Nothing matches these filters"}
          description={
            snapshot.length === 0
              ? "The daemon is quiet. Events appear here the moment the kernel publishes them."
              : "The stream has events, but none of them survive the current filters."
          }
        />
      ) : (
        <ul className="overflow-hidden rounded-control border border-line-subtle bg-surface-raised">
          {shown.map((e, i) => {
            const key = rowKey(e, i);
            const lane = laneOf(e);
            const tone_ = toneOf(e.kind);
            const isOpen = open === key;
            return (
              <li key={key} className="border-b border-line-subtle last:border-b-0">
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : key)}
                  aria-expanded={isOpen}
                  className={cn(
                    "flex w-full items-center gap-field-gap px-inline py-field-gap text-left transition-colors",
                    "outline-none hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring",
                    tone_ === "bad" && "bg-status-bad/5",
                  )}
                >
                  <span className="w-16 shrink-0 font-mono text-[11px] text-ink-muted">
                    {fmtTime(e.ts_unix_ms)}
                  </span>
                  <span
                    className={cn("size-1.5 shrink-0 rounded-full", LANE_DOT[lane] ?? LANE_DOT.other)}
                    title={LANES.find((l) => l.id === lane)?.label}
                  />
                  <span className="w-40 shrink-0 truncate font-mono text-[11px] text-ink-secondary">
                    {e.kind || "?"}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-ink-primary">
                    {summarize(e)}
                  </span>
                  {e.actor && (
                    <span className="hidden shrink-0 text-xs text-ink-muted sm:inline">{e.actor}</span>
                  )}
                  {e.correlation_id && (
                    <span
                      className="shrink-0 rounded-control border border-line-default px-field-gap font-mono text-[10px] text-ink-muted"
                      title={`run ${e.correlation_id}`}
                    >
                      {shortRunId(e.correlation_id)}
                    </span>
                  )}
                </button>
                {isOpen && (
                  <div className="grid gap-field-gap border-t border-line-subtle bg-surface-sunken px-inline py-field-gap">
                    <div className="flex flex-wrap items-center gap-field-gap text-[11px] text-ink-muted">
                      <span>seq {e.seq ?? "—"}</span>
                      <span>actor {e.actor || "—"}</span>
                      <span>subject {e.subject || "—"}</span>
                      {e.correlation_id && (
                        <button
                          type="button"
                          onClick={() => focusRun(e.correlation_id ?? null)}
                          className="rounded-control border border-line-default px-field-gap font-mono hover:text-ink-primary"
                          title="Show only this run"
                        >
                          focus run {shortRunId(e.correlation_id)}
                        </button>
                      )}
                    </div>
                    <JsonView data={e.payload} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
