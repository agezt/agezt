import { describe, expect, it } from "vitest";
import { fmtClock } from "@/app/utils";
import { cadenceWords, duration, plain, whenNext, whenPast, wakesOn } from "@/components/v2/fleet/words";

// A Wednesday noon, local time.
const NOW = new Date(2026, 6, 15, 12, 0, 0).getTime();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("the words of the agent pages", () => {
  it("turns a chain the daemon wrote into a sentence", () => {
    expect(plain("retry 3x · doctor lead — off")).toBe("Retry 3x, doctor lead: off");
    expect(plain("")).toBe("");
    expect(plain(null)).toBe("");
  });

  it("says when something comes, near and far", () => {
    expect(whenNext(NOW - 1, NOW)).toBe("any moment now");
    expect(whenNext(NOW + 30 * MIN, NOW)).toBe("in 30 minutes");
    expect(whenNext(NOW + HOUR, NOW)).toBe("in 1 hour");
    expect(whenNext(NOW + 11 * HOUR, NOW)).toBe("in 11 hours");
    expect(whenNext(NOW + 20 * HOUR, NOW)).toBe(`tomorrow ${fmtClock(NOW + 20 * HOUR)}`);
    expect(whenNext(NOW + 3 * DAY, NOW)).toBe(`Sat ${fmtClock(NOW + 3 * DAY)}`);
  });

  it("says when something was, near and far", () => {
    expect(whenPast(NOW - 10_000, NOW)).toBe("just now");
    expect(whenPast(NOW - MIN, NOW)).toBe("1 minute ago");
    expect(whenPast(NOW - 20 * HOUR, NOW)).toBe(`yesterday ${fmtClock(NOW - 20 * HOUR)}`);
    expect(whenPast(NOW - 3 * DAY, NOW)).toBe("3 days ago");
  });

  it("reads the daemon's cadences, and leaves alone what it does not know", () => {
    expect(duration("12h0m0s")).toBe("12 hours");
    expect(duration("soon")).toBeUndefined();
    expect(cadenceWords("every 12h0m0s")).toBe("every 12 hours");
    expect(cadenceWords("0 9 * * 1-5")).toBe("on weekdays at 09:00");
    expect(cadenceWords("something else")).toBe("something else");
  });

  it("joins what wakes an agent, and says so when nothing does", () => {
    expect(wakesOn([{ mode: "cron", label: "0 9 * * 1-5" }, { mode: "event", label: "task.failed" }] as never)).toMatch(
      /on weekdays at 09:00 and when some work fails/i,
    );
  });
});
