// When a schedule or a standing order acts, in words. Pure.
import type { Sched } from "@/lib/schedules";
import type { StandingTrigger } from "@/lib/standing";
import { clockOf, cronWords, every, moment, onDays } from "@/components/v2/observe/words";

type Timing = Pick<Sched, "mode" | "interval_sec" | "at_minutes" | "end_minutes" | "days" | "tz" | "cadence" | "next_run_unix">;

/** "every 12 hours", "on weekdays at 13:30", "once, tomorrow 08:00". What the daemon wrote
 *  stands in only where its numbers are missing: it says "every 12h0m0s". */
export function scheduleRhythm(s: Timing, now: number): string {
  const sec = s.interval_sec || 0;
  const zone = s.tz ? ` (${s.tz} time)` : "";
  switch (s.mode || "interval") {
    case "interval":
      if (sec > 0) return every(sec);
      break;
    case "continuous":
      if (sec > 0) return `again ${every(sec).replace(/^every (?=\d)/, "").replace(/^every /, "one ")} after it finishes`;
      break;
    case "window":
      if (sec > 0 && s.at_minutes !== undefined && s.end_minutes !== undefined) {
        const days = onDays(s.days || 0);
        return `${every(sec)} from ${clockOf(s.at_minutes)} to ${clockOf(s.end_minutes)}${days === "every day" ? "" : ` ${days}`}${zone}`;
      }
      break;
    case "daily":
      if (s.at_minutes !== undefined) return `${onDays(s.days || 0)} at ${clockOf(s.at_minutes)}${zone}`;
      break;
    case "once":
      return s.next_run_unix ? `once, ${moment(s.next_run_unix * 1000, now)}` : "once";
  }
  return s.cadence || "at a time that is not known";
}

/** Subjects the daemon and its own agents use, by what they mean. */
const SUBJECTS: Record<string, string> = {
  "budget.exceeded": "when the daily budget is used up",
  "budget.cap.inert": "when a spending limit has no effect",
  "task.failed": "when a run fails",
  "task.completed": "when a run finishes",
  "provider.fallback": "when a backup model has to take over",
  "rate.limited": "when a provider asks to slow down",
  "pulse.initiative.act": "when it notices something that can be done",
  "pulse.observer.self:health": "when the daemon notices a problem with itself",
  "pulse.observer.system:reaper": "when agents or work are found dead or stuck",
  "pulse.observer.system:disk": "when the disk is filling up",
};

/** What wakes a standing order. `raw` is the rule as it was written, given when the words
 *  could not be made or leave something out. */
export function triggerWords(t: StandingTrigger, nameOf: (slug: string) => string): { words: string; raw?: string } {
  if (t.type === "event") {
    const subject = (t.subject || "").trim();
    if (!subject) return { words: "on an event that is not named" };
    if (SUBJECTS[subject]) return { words: SUBJECTS[subject] };
    const board = /^board\.(dm|help)\.([^.*>]+)$/.exec(subject);
    if (board) return { words: board[1] === "dm" ? `when ${nameOf(board[2])} gets a message` : `when someone asks ${nameOf(board[2])} for help` };
    return { words: "when this happens:", raw: subject };
  }
  const rule = (t.schedule || "").trim();
  const words = cronWords(rule);
  return words ? { words } : { words: "by the time rule", raw: rule };
}

/** What starts a workflow, from the daemon's short description of its trigger. */
export function workflowStart(kind = "manual", detail = ""): { words: string; raw?: string } {
  switch (kind) {
    case "cron": {
      const sec = /^every (\d+)s$/.exec(detail);
      if (sec) return { words: `Starts ${every(Number(sec[1]))}` };
      const daily = /^daily at (.+)$/.exec(detail);
      if (daily) return { words: `Starts every day at ${daily[1]}` };
      return detail ? { words: "Starts", raw: detail } : { words: "Starts by the clock" };
    }
    case "event":
      return detail ? { words: "Starts when this happens:", raw: detail.replace(/^on /, "") } : { words: "Starts on an event" };
    case "webhook":
      return detail ? { words: "Starts when another service calls", raw: detail.replace(/^POST /, "") } : { words: "Starts when another service calls" };
    default:
      return { words: "Starts when somebody asks" };
  }
}
