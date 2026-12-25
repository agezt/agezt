// A day of work, as numbers the strip and the headline can draw.
//
// Pure functions over what the daemon returned: no clock of their own, no fetches, and
// no claim that the numbers do not carry. The day is the browser's, midnight to
// midnight, so "today" means what it means to the person who looks.
import type { RunsListResponseRunsItem } from "@/app/api/types.generated";

/** One piece of work: the members of a run that the day needs. */
export type Work = Pick<
  RunsListResponseRunsItem,
  "correlation_id" | "agent" | "intent" | "status" | "started_unix_ms" | "completed_unix_ms" | "parent_correlation" | "answer_preview"
>;

export interface Day {
  start: number;
  end: number;
}

export function dayOf(now: number): Day {
  const d = new Date(now);
  // Built from the calendar, not by adding 24 hours: a day with a clock change is
  // 23 or 25 hours long and still ends at midnight.
  return {
    start: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(),
    end: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(),
  };
}

/** Where a moment lies on the strip, in percent of the day. */
export function at(ms: number, day: Day): number {
  return Math.min(100, Math.max(0, ((ms - day.start) / (day.end - day.start)) * 100));
}

export type Outcome = "running" | "done" | "failed" | "stopped";

export function outcome(status: string): Outcome {
  switch (status) {
    case "running":
    case "paused":
    case "queued":
      return "running";
    case "completed":
      return "done";
    case "failed":
    case "error":
      return "failed";
    default:
      return "stopped";
  }
}

/** The work somebody or something asked for. A helper's run belongs to its parent, so
 *  counting both would count one request twice. */
export function asked<W extends Work>(runs: W[], day: Day, now: number): W[] {
  return runs.filter(
    (r) =>
      !r.parent_correlation &&
      r.started_unix_ms < day.end &&
      (outcome(r.status) === "running" ? now : r.completed_unix_ms || r.started_unix_ms) >= day.start,
  );
}

/** Work drawn as one mark. Work that lies too close together to be told apart shares
 *  one, which then says how many it holds. */
export interface Mark<W extends Work> {
  left: number;
  width: number;
  works: W[];
}

/** `narrowest` is the least a mark may measure, in percent of the day. Most work takes
 *  seconds and would be invisible at its true width; how much of the day a visible mark
 *  covers depends on how wide the strip is drawn. */
export function marks<W extends Work>(works: W[], day: Day, now: number, narrowest = 100 / 96): Mark<W>[] {
  const out: Mark<W>[] = [];
  for (const w of [...works].sort((a, b) => a.started_unix_ms - b.started_unix_ms)) {
    const left = Math.min(at(w.started_unix_ms, day), 100 - narrowest);
    const until = outcome(w.status) === "running" ? now : w.completed_unix_ms || w.started_unix_ms;
    const right = Math.max(left + narrowest, at(until, day));
    const last = out[out.length - 1];
    if (last && left < last.left + last.width) {
      last.width = Math.max(last.width, right - last.left);
      last.works.push(w);
    } else {
      out.push({ left, width: right - left, works: [w] });
    }
  }
  return out;
}

export interface Lane<W extends Work> {
  agent: string;
  works: W[];
}

/** One lane for each agent that worked or is due, the busiest first. `rest` holds the
 *  agents that found no room. */
export function lanes<W extends Work>(works: W[], due: string[], room: number): { shown: Lane<W>[]; rest: Lane<W>[] } {
  const by = new Map<string, W[]>();
  for (const w of works) by.set(w.agent, [...(by.get(w.agent) ?? []), w]);
  for (const agent of due) if (!by.has(agent)) by.set(agent, []);
  const all = [...by].map(([agent, ws]) => ({ agent, works: ws }));
  all.sort((a, b) => b.works.length - a.works.length || a.agent.localeCompare(b.agent));
  return { shown: all.slice(0, room), rest: all.slice(room) };
}

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const count = (n: number) => WORDS[n] ?? n.toLocaleString();
const things = (n: number) => `${count(n)} ${n === 1 ? "thing" : "things"}`;

/** The day in a sentence or two. `null` for a number means it could not be read, and
 *  nothing is said about it. */
export function headline(works: Work[] | null, waiting: number | null): string {
  const said: string[] = [];
  if (works) {
    const n = (o: Outcome) => works.filter((w) => outcome(w.status) === o).length;
    const [done, failed, running] = [n("done"), n("failed"), n("running")];
    if (done) said.push(`${things(done)} got done today${failed ? `, ${count(failed).toLowerCase()} failed` : ""}.`);
    else if (failed) said.push(`${things(failed)} failed today.`);
    if (running) said.push(`${done || failed ? count(running) : things(running)} still running.`.replace(" still", running === 1 ? " is" : " are"));
    if (!done && !failed && !running && !waiting) said.push("A quiet day so far.");
  }
  if (waiting) said.push(`${count(waiting)} ${waiting === 1 ? "needs" : "need"} you.`);
  return said.join(" ") || "Today";
}
