import { describe, expect, it } from "vitest";
import { cronWords, distance, every, moment, onDays, took } from "./words";

describe("words for time", () => {
  it("says how long", () => {
    expect([11, 4_240, 200_000, 180_000, 7_500_000].map(took)).toEqual(["11 ms", "4.2 s", "3 min 20 s", "3 min", "2 h 5 min"]);
    expect(took(59_990)).not.toContain("NaN");
  });

  it("says how far and when", () => {
    const now = new Date(2026, 11, 25, 12, 0).getTime();
    expect(distance(now + 11 * 3_600_000, now)).toBe("in 11 hours");
    expect(distance(now - 180_000, now)).toBe("3 minutes ago");
    expect(moment(new Date(2026, 11, 26, 8, 46).getTime(), now)).toMatch(/^tomorrow /);
    expect(moment(new Date(2026, 11, 24, 8, 46).getTime(), now)).toMatch(/^yesterday /);
    expect(moment(new Date(2026, 11, 28, 8, 46).getTime(), now)).toMatch(/^Mon /);
    expect(moment(new Date(2025, 10, 14, 8, 46).getTime(), now)).toMatch(/^14 Nov 2025, /);
  });

  it("says a repeat", () => {
    expect([43_200, 86_400, 3600, 5400, 90, 60].map(every)).toEqual([
      "every 12 hours", "every day", "every hour", "every 90 minutes", "every 90 seconds", "every minute",
    ]);
    expect([0, 127, 62, 65, 0b0001010].map(onDays)).toEqual([
      "every day", "every day", "on weekdays", "at weekends", "every Monday and Wednesday",
    ]);
  });

  it("says a cron rule", () => {
    expect(cronWords("0 8 * * *")).toBe("every day at 08:00");
    expect(cronWords("30 9 * * 1-5")).toBe("on weekdays at 09:30");
    expect(cronWords("0 9 * * 7")).toBe("every Sunday at 09:00");
    expect(cronWords("*/15 * * * *")).toBe("every 15 minutes");
    expect(cronWords("0 */6 * * *")).toBe("every 6 hours");
    expect(cronWords("5 * * * *")).toBe("every hour at 5 past");
    expect(cronWords("0 9 1 * *")).toBe("every month on day 1 at 09:00");
  });

  it("does not guess at a rule it does not know", () => {
    for (const rule of ["*/7 * * * *", "0 9 1 * 1", "0 9 * 3 *", "0 9-17 * * *", "1,31 * * * *", "0 25 * * *", "nope", "0 9 * * 9"]) {
      expect(cronWords(rule), rule).toBeNull();
    }
  });
});
