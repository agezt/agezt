import { describe, expect, it } from "vitest";
import { scheduleRhythm, triggerWords, workflowStart } from "./rhythm";

const now = new Date(2026, 11, 25, 12, 0).getTime();
const say = (s: Parameters<typeof scheduleRhythm>[0]) => scheduleRhythm(s, now);

describe("when things act", () => {
  it("says the rhythm of a schedule from its numbers, not from the daemon's text", () => {
    expect(say({ mode: "", interval_sec: 43_200, cadence: "every 12h0m0s" })).toBe("every 12 hours");
    expect(say({ mode: "daily", at_minutes: 810, days: 62 })).toBe("on weekdays at 13:30");
    expect(say({ mode: "daily", at_minutes: 0, days: 0, tz: "Europe/Istanbul" })).toBe("every day at 00:00 (Europe/Istanbul time)");
    expect(say({ mode: "window", interval_sec: 1800, at_minutes: 540, end_minutes: 1080, days: 62 })).toBe("every 30 minutes from 09:00 to 18:00 on weekdays");
    expect(say({ mode: "continuous", interval_sec: 1800 })).toBe("again 30 minutes after it finishes");
    expect(say({ mode: "continuous", interval_sec: 3600 })).toBe("again one hour after it finishes");
    expect(say({ mode: "once", next_run_unix: new Date(2026, 11, 26, 8, 0).getTime() / 1000 })).toMatch(/^once, tomorrow /);
  });

  it("falls back to what the daemon wrote", () => {
    expect(say({ mode: "lunar", cadence: "at full moon" })).toBe("at full moon");
    expect(say({})).toBe("at a time that is not known");
  });

  it("says what wakes a standing order, and shows a rule it cannot say", () => {
    const name = (slug: string) => (slug === "ops" ? "Operations" : slug);
    expect(triggerWords({ type: "cron", schedule: "30 7 * * 1-5" }, name)).toEqual({ words: "on weekdays at 07:30" });
    expect(triggerWords({ type: "cron", schedule: "7,37 1-5 * 3 *" }, name).raw).toBe("7,37 1-5 * 3 *");
    expect(triggerWords({ type: "event", subject: "board.dm.ops" }, name)).toEqual({ words: "when Operations gets a message" });
    expect(triggerWords({ type: "event", subject: "x.y" }, name).raw).toBe("x.y");
  });

  it("says what starts a workflow", () => {
    expect(workflowStart("cron", "every 3600s").words).toBe("Starts every hour");
    expect(workflowStart("cron", "daily at 08:00").words).toBe("Starts every day at 08:00");
    expect(workflowStart("event", "on memory.>").raw).toBe("memory.>");
    const hook = `${"/hooks/"}mine`;
    expect(workflowStart("webhook", `POST ${hook}`).raw).toBe(hook);
    expect(workflowStart().words).toBe("Starts when somebody asks");
  });
});
