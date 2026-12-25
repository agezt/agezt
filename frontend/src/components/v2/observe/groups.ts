// The timeline's grouping: every event with the run it belongs to.
import type { AgentEvent } from "@/app/events";
import { laneOf, runIdOf, type Lane } from "./kinds";

export interface RunGroup {
  /** The run's ID, or "" for the events that belong to no run. */
  runId: string;
  /** Oldest first. */
  events: AgentEvent[];
  /** The lanes the group touches, in the order they first appear. */
  lanes: Lane[];
  /** 0 when unknown. */
  startedAt: number;
  endedAt: number;
}

function bySeq(a: AgentEvent, b: AgentEvent): number {
  const sa = a.seq ?? Number.MAX_SAFE_INTEGER;
  const sb = b.seq ?? Number.MAX_SAFE_INTEGER;
  if (sa !== sb) return sa - sb;
  return (a.ts_unix_ms ?? 0) - (b.ts_unix_ms ?? 0);
}

/** One group for each run, in the order the runs began. Runs overlap; each keeps its
 *  events together, so its story reads without the others in between. */
export function groupByRun(events: AgentEvent[]): RunGroup[] {
  const groups = new Map<string, RunGroup>();
  for (const e of [...events].sort(bySeq)) {
    const runId = runIdOf(e);
    let g = groups.get(runId);
    if (!g) groups.set(runId, (g = { runId, events: [], lanes: [], startedAt: 0, endedAt: 0 }));
    g.events.push(e);
    const lane = laneOf(e);
    if (!g.lanes.includes(lane)) g.lanes.push(lane);
    const ts = e.ts_unix_ms ?? 0;
    if (ts > 0) {
      if (g.startedAt === 0) g.startedAt = ts;
      g.endedAt = ts;
    }
  }
  return [...groups.values()];
}
