import { describe, expect, it } from "vitest";
import { asked, at, dayOf, headline, lanes, marks, type Work } from "./day";

const noon = new Date(2026, 5, 10, 12).getTime();
const day = dayOf(noon);
const HOUR = 3_600_000;
let id = 0;
const work = (hour: number, over: Partial<Work> = {}): Work => ({
  correlation_id: `run-${id++}`,
  agent: "ops",
  intent: "check",
  status: "completed",
  started_unix_ms: day.start + hour * HOUR,
  completed_unix_ms: day.start + hour * HOUR + 1000,
  parent_correlation: "",
  answer_preview: "",
  ...over,
});
const times = (n: number, over: Partial<Work> = {}) => Array.from({ length: n }, (_, i) => work(i, over));

describe("the day", () => {
  it("runs from midnight to midnight where the person is", () => {
    expect(new Date(day.start).getHours()).toBe(0);
    expect(new Date(day.end).getDate()).toBe(11);
    expect(at(noon, day)).toBe(50);
    expect(at(day.start - HOUR, day)).toBe(0);
  });

  it("holds work that began yesterday and ended or still runs today", () => {
    const over = { started_unix_ms: day.start - HOUR };
    const runs = [
      work(0, { ...over, completed_unix_ms: day.start + 1 }),
      work(0, { ...over, completed_unix_ms: 0, status: "running" }),
      work(0, { ...over, completed_unix_ms: day.start - 1 }),
    ];
    expect(asked(runs, day, noon)).toEqual(runs.slice(0, 2));
  });

  it("counts a request once, not its helpers", () => {
    expect(asked([work(1), work(1, { parent_correlation: "run-x" })], day, noon)).toHaveLength(1);
  });
});

describe("marks", () => {
  it("draws short work wide enough to be seen, and inside the day", () => {
    const [m] = marks([work(23.99)], day, noon);
    expect(m.width).toBeGreaterThan(1);
    expect(m.left + m.width).toBeLessThanOrEqual(100.001);
  });

  it("puts work that would overlap into one mark and keeps the rest apart", () => {
    const got = marks([work(9), work(3), work(3.01)], day, noon);
    expect(got.map((m) => m.works.length)).toEqual([2, 1]);
  });

  it("holds more work in one mark where the strip is narrow", () => {
    const works = [work(9), work(10)];
    expect(marks(works, day, noon)).toHaveLength(2);
    expect(marks(works, day, noon, 8)).toHaveLength(1);
  });

  it("draws running work up to now", () => {
    const [m] = marks([work(6, { status: "running", completed_unix_ms: 0 })], day, noon);
    expect(m.left).toBe(25);
    expect(m.width).toBe(25);
  });
});

describe("lanes", () => {
  it("gives the busiest agents a lane, keeps one for who is due, and names the rest", () => {
    const got = lanes([work(1), work(2, { agent: "doc" }), work(3, { agent: "doc" })], ["later", "doc"], 2);
    expect(got.shown.map((l) => l.agent)).toEqual(["doc", "ops"]);
    expect(got.rest.map((l) => l.agent)).toEqual(["later"]);
  });
});

describe("the headline", () => {
  it.each([
    [times(4), 1, "Four things got done today. One needs you."],
    [times(1), 0, "One thing got done today."],
    [[...times(2), ...times(1, { status: "failed" })], 0, "Two things got done today, one failed."],
    [times(12), 2, "12 things got done today. Two need you."],
    [times(1, { status: "failed" }), 0, "One thing failed today."],
    [times(1, { status: "running" }), 0, "One thing is running."],
    [[...times(1), ...times(2, { status: "running" })], 0, "One thing got done today. Two are running."],
    [[], 0, "A quiet day so far."],
    [[], 3, "Three need you."],
  ] as [Work[], number, string][])("says %#", (works, waiting, want) => {
    expect(headline(works, waiting)).toBe(want);
  });

  it("says nothing about what it could not read", () => {
    expect(headline(null, 0)).toBe("Today");
    expect(headline(null, 1)).toBe("One needs you.");
    expect(headline([], null)).toBe("A quiet day so far.");
  });
});
