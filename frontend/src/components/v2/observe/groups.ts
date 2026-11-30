// Runs in the timeline — how events become a story.
//
// WHY THIS EXISTS
//
// A timeline is not a list with a timestamp on it. A list is ordered by TIME;
// a timeline is ordered by CAUSE, and it says what belongs together.
//
// The console's join key for "belongs together" is the CORRELATION ID: it is
// the run id. `task.received` and `task.completed` share one, the Runs list
// keys on it, the approvals carry it, the escalation links carry it, and the
// live-run fold keys on it. So the Timeline groups on it.
//
// THE GROUPING IS CONSECUTIVE, NOT BY KEY
//
// The events are read oldest→newest and a new group starts whenever the run
// CHANGES. That is what makes the surface a timeline rather than an index:
// the reader sees the moment a run took over, and the moment it handed back.
// A run whose events are interrupted by another run comes back as a second
// thread with the same header — which is the truth: it was interrupted.
//
// Grouping by key instead (all of run A, then all of run B) would read as a
// per-run index and would lose the only thing a timeline is for.
import type { AgentEvent } from "@/app/events";
import { laneOf, runIdOf, type Lane } from "./kinds";

export interface RunGroup {
  /** The correlation id — "" for the events that belong to no run. */
  runId: string;
  /** The events, oldest first. */
  events: AgentEvent[];
  /** The lanes this group touches, in the order they first appear. */
  lanes: Lane[];
  /** The first event's timestamp (0 when unknown). */
  startedAt: number;
  /** The last event's timestamp (0 when unknown). */
  endedAt: number;
}

/** The event order the Timeline reads: oldest first, by journal sequence. */
function bySeq(a: AgentEvent, b: AgentEvent): number {
  const sa = a.seq ?? Number.MAX_SAFE_INTEGER;
  const sb = b.seq ?? Number.MAX_SAFE_INTEGER;
  if (sa !== sb) return sa - sb;
  return (a.ts_unix_ms ?? 0) - (b.ts_unix_ms ?? 0);
}

/**
 * Group the events into consecutive runs.
 *
 * The events are sorted first: the caller may hand over a newest-first
 * buffer, and a timeline that runs backwards is not a timeline.
 */
export function groupByRun(events: AgentEvent[]): RunGroup[] {
  const sorted = [...events].sort(bySeq);
  const groups: RunGroup[] = [];
  let current: RunGroup | null = null;

  for (const e of sorted) {
    const runId = runIdOf(e);
    if (!current || current.runId !== runId) {
      current = { runId, events: [], lanes: [], startedAt: 0, endedAt: 0 };
      groups.push(current);
    }
    current.events.push(e);
    const lane = laneOf(e);
    if (!current.lanes.includes(lane)) current.lanes.push(lane);
    const ts = e.ts_unix_ms ?? 0;
    if (ts > 0) {
      if (current.startedAt === 0) current.startedAt = ts;
      current.endedAt = ts;
    }
  }

  return groups;
}
