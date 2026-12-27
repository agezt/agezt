import { describe, expect, it } from "vitest";
import { actorSlug, count, dayTitle, eventSentence, kindWords } from "./words";

describe("the journal in plain words", () => {
  it("says what a known kind means", () => {
    expect(kindWords("memory.written")).toBe("Wrote a note");
    expect(kindWords("task.failed")).toBe("Work failed");
  });

  it("reads an unknown kind off its own name and never shows the machine spelling", () => {
    expect(kindWords("okr.objective.achieved")).toBe("Okr objective achieved");
    expect(kindWords("budget.cap_inert")).toBe("Budget cap inert");
    expect(kindWords(undefined)).toBe("Something happened");
  });

  it("tells an entry as a sentence", () => {
    expect(eventSentence({ kind: "task.failed", note: "failed — disk full — again" })).toBe("Failed: disk full — again");
    expect(eventSentence({ kind: "memory.written", subject: "Report format" })).toBe("Wrote a note: Report format");
    expect(eventSentence({ kind: "provider.retry", note: "provider.retry" })).toBe("Asked the model again");
    // the person's own words are not touched
    expect(eventSentence({ kind: "task.received", note: "Plan the trip — cheap" })).toBe("Plan the trip — cheap");
  });

  it("leaves a tool's own spelling alone", () => {
    expect(eventSentence({ kind: "tool.result", note: "web_search returned" })).toBe("web_search returned");
  });

  it("names the day", () => {
    const now = new Date(2026, 11, 25, 15).getTime();
    expect(dayTitle(now - 3600_000, now)).toBe("Today");
    expect(dayTitle(now - 86_400_000, now)).toBe("Yesterday");
    expect(dayTitle(new Date(2026, 11, 22, 9).getTime(), now)).toBe("Tuesday, December 22");
  });

  it("keeps the author and drops the run it wrote from", () => {
    expect(actorSlug("researcher:run-9")).toBe("researcher");
    expect(actorSlug("operator")).toBe("operator");
    expect(actorSlug(undefined)).toBe("");
    expect(actorSlug("agent-run-01MAVS")).toBe("agezt");
  });

  it("counts one and many", () => {
    expect(count(1, "note")).toBe("1 note");
    expect(count(0, "note")).toBe("0 notes");
    expect(count(2, "person", "people")).toBe("2 people");
  });
});
