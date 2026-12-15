// The Thinking Partners' rules — the pure layer both shells read.
//
// V2-3f-1 moved the journal/memory/reflection rules UP out of the legacy
// pages so the V2 layer can use them without importing a feature (R2). This
// file pins every rule, the bounds the forms clamp against, and the
// fallbacks a malformed daemon answer lands on.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RESEARCH_RESULT,
  JOURNAL_LIMIT,
  JOURNAL_TOP_ACTORS,
  REFLECTIVE_KINDS,
  REFLECT_JOURNAL_ENTRIES,
  REFLECT_JOURNAL_LIMIT,
  REFLECT_TOP_SUBJECTS,
  RESEARCH_CLAIMS,
  RESEARCH_DEFAULTS,
  RESEARCH_HISTORY_SIZE,
  RESEARCH_SOURCES,
  RESEARCH_SUB_QUESTIONS,
  boundedCount,
  journalActors,
  journalFilter,
  journalKindTone,
  journalKinds,
  journalList,
  memoryAuditList,
  reflectCorrections,
  reflectJournal,
  reflectLessons,
  reflectSubjects,
  reflectSupersedes,
  researchHasResult,
  type JournalEvent,
  type MemoryEvent,
} from "@/lib/knowledge";

describe("the bounds and defaults the forms draw from", () => {
  it("pins the research form's defaults and limits", () => {
    expect(DEFAULT_RESEARCH_RESULT).toEqual({});
    expect(RESEARCH_HISTORY_SIZE).toBe(8);
    expect(RESEARCH_DEFAULTS).toEqual({ subQuestions: 3, sources: 5, claims: 5 });
    expect(RESEARCH_SUB_QUESTIONS).toEqual({ min: 1, max: 8 });
    expect(RESEARCH_SOURCES).toEqual({ min: 1, max: 20 });
    expect(RESEARCH_CLAIMS).toEqual({ min: 1, max: 20 });
  });

  it("pins the journal and reflection windows", () => {
    expect(JOURNAL_LIMIT).toEqual({ min: 10, max: 500, initial: 50 });
    expect(JOURNAL_TOP_ACTORS).toBe(8);
    expect(REFLECT_JOURNAL_LIMIT).toBe("80");
    expect(REFLECT_TOP_SUBJECTS).toBe(10);
    expect(REFLECT_JOURNAL_ENTRIES).toBe(30);
    expect(Array.from(REFLECTIVE_KINDS).sort()).toEqual([
      "approval.decide",
      "approval.request",
      "memory.supersede",
      "memory.write",
      "policy.decision",
      "run.fail",
    ]);
  });
});

describe("journalKindTone — one tone per kind", () => {
  it("maps every known kind to its tone name", () => {
    expect(journalKindTone("policy.decision")).toBe("warn");
    expect(journalKindTone("provider.fallback")).toBe("bad");
    expect(journalKindTone("tool.invoke")).toBe("accent");
    expect(journalKindTone("tool.result")).toBe("good");
    expect(journalKindTone("memory.write")).toBe("info");
    expect(journalKindTone("memory.supersede")).toBe("info");
    expect(journalKindTone("run.start")).toBe("good");
    expect(journalKindTone("run.end")).toBe("good");
    expect(journalKindTone("run.fail")).toBe("bad");
    expect(journalKindTone("approval.request")).toBe("warn");
    expect(journalKindTone("approval.decide")).toBe("good");
    expect(journalKindTone("channel.message")).toBe("neutral");
  });

  it("falls back to neutral for a missing or unknown kind", () => {
    expect(journalKindTone(undefined)).toBe("neutral");
    expect(journalKindTone("")).toBe("neutral");
    expect(journalKindTone("Some.Future.Kind")).toBe("neutral");
  });
});

describe("boundedCount — clamping a typed number", () => {
  it("clamps into the range and keeps an in-range value", () => {
    expect(boundedCount("99", 50, 10, 500)).toBe(99);
    expect(boundedCount("10", 50, 10, 500)).toBe(10);
    expect(boundedCount("500", 50, 10, 500)).toBe(500);
    expect(boundedCount("3", 50, 10, 500)).toBe(10);
    expect(boundedCount("900", 50, 10, 500)).toBe(500);
    expect(boundedCount("-7", 50, 1, 8)).toBe(1);
  });

  it("keeps the current value when the text is not a number", () => {
    expect(boundedCount("abc", 50, 10, 500)).toBe(50);
    expect(boundedCount("NaN", 3, 1, 8)).toBe(3);
  });

  it("reads an empty string as zero, which snaps to the minimum", () => {
    expect(boundedCount("", 50, 10, 500)).toBe(10);
    expect(boundedCount("", 3, 1, 8)).toBe(1);
  });
});

describe("journalKinds and journalActors — the two distributions", () => {
  const events: JournalEvent[] = [
    { kind: "tool.invoke", actor: "agent" },
    { kind: "policy.decision", actor: "governor" },
    { kind: "tool.invoke", actor: "agent" },
    { kind: "tool.invoke", actor: "router" },
    { kind: "run.fail", actor: "agent" },
    { actor: "ghost" },
    { kind: "tool.result" },
  ];

  it("counts every kind, most frequent first, and ignores a missing kind", () => {
    expect(journalKinds(events)).toEqual([
      ["tool.invoke", 3],
      ["policy.decision", 1],
      ["run.fail", 1],
      ["tool.result", 1],
    ]);
  });

  it("counts every actor, most frequent first, and ignores a missing actor", () => {
    // `ghost` has an actor but no kind, so it is still counted; only the
    // kindless-and-actorless row is skipped.
    expect(journalActors(events)).toEqual([
      ["agent", 3],
      ["governor", 1],
      ["router", 1],
      ["ghost", 1],
    ]);
  });

  it("caps the actors at the limit and defaults it to eight", () => {
    const many: JournalEvent[] = Array.from({ length: 11 }, (_, i) => ({
      actor: `actor-${i}`,
      kind: "tool.invoke",
    }));
    expect(journalActors(many)).toHaveLength(JOURNAL_TOP_ACTORS);
    expect(journalActors(many)[0][0]).toBe("actor-0");
    expect(journalActors(many, 3).map(([a]) => a)).toEqual(["actor-0", "actor-1", "actor-2"]);
  });
});

describe("journalFilter — the kind and pattern filters", () => {
  const events: JournalEvent[] = [
    {
      ts: 1,
      kind: "policy.decision",
      actor: "governor",
      subject: "warden",
      correlation_id: "corr-alpha",
      note: "trust raised",
      data: { tool: "deploy" },
    },
    {
      ts: 2,
      kind: "tool.invoke",
      actor: "agent",
      subject: "fs.read",
      correlation_id: "corr-beta",
      note: "read a file",
      data: { path: "/etc/hosts" },
    },
    {
      ts: 3,
      kind: "run.fail",
      actor: "agent",
      subject: "sched-1",
      note: "rolled back due to auth failure",
    },
  ];

  it("returns every event for the all kind and an empty pattern", () => {
    expect(journalFilter(events, "all", "")).toHaveLength(3);
    expect(journalFilter(events, "all", "   ")).toHaveLength(3);
  });

  it("keeps only the chosen kind", () => {
    expect(journalFilter(events, "tool.invoke", "").map((e) => e.subject)).toEqual(["fs.read"]);
    expect(journalFilter(events, "no.such.kind", "")).toEqual([]);
  });

  it("matches the pattern against actor, subject, correlation id, note and data", () => {
    expect(journalFilter(events, "all", "GOVERNOR").map((e) => e.subject)).toEqual(["warden"]);
    expect(journalFilter(events, "all", "sched-1").map((e) => e.kind)).toEqual(["run.fail"]);
    expect(journalFilter(events, "all", "corr-beta").map((e) => e.subject)).toEqual(["fs.read"]);
    expect(journalFilter(events, "all", "rolled back").map((e) => e.subject)).toEqual(["sched-1"]);
    expect(journalFilter(events, "all", "deploy").map((e) => e.subject)).toEqual(["warden"]);
    expect(journalFilter(events, "all", "/etc/HOSTS").map((e) => e.subject)).toEqual(["fs.read"]);
    // the fields are joined with a space, so a pattern can span two of them
    expect(journalFilter(events, "all", "governor warden").map((e) => e.subject)).toEqual(["warden"]);
  });

  it("combines the kind and the pattern", () => {
    expect(journalFilter(events, "tool.invoke", "agent").map((e) => e.subject)).toEqual(["fs.read"]);
    expect(journalFilter(events, "policy.decision", "agent")).toEqual([]);
  });

  it("returns nothing for a pattern no row carries", () => {
    expect(journalFilter(events, "all", "zebra")).toEqual([]);
  });
});

describe("researchHasResult — whether there is an answer to show", () => {
  it("is false for the empty view and for empty lists", () => {
    expect(researchHasResult({})).toBe(false);
    expect(researchHasResult({ markdown: "", sub_questions: [], sources: [] })).toBe(false);
  });

  it("is true for markdown, a sub-question, or a source", () => {
    expect(researchHasResult({ markdown: "An answer" })).toBe(true);
    expect(researchHasResult({ sub_questions: ["What?"] })).toBe(true);
    expect(
      researchHasResult({
        sources: [{ id: "s-1", hash: "h-1", rank: 1, title: "Source", url: "https://example.test" }],
      }),
    ).toBe(true);
  });
});

describe("memoryAuditList and journalList — reading a daemon answer", () => {
  it("prefers memories.audit and falls back to memories.memories", () => {
    const a: MemoryEvent = { id: "m-1", content: "one" };
    const b: MemoryEvent = { id: "m-2", content: "two" };
    expect(memoryAuditList({ audit: [a] })).toEqual([a]);
    expect(memoryAuditList({ memories: [b] })).toEqual([b]);
    expect(memoryAuditList({ audit: [a], memories: [b] })).toEqual([a]);
  });

  it("answers an empty list for a missing or malformed answer", () => {
    expect(memoryAuditList(null)).toEqual([]);
    expect(memoryAuditList(undefined)).toEqual([]);
    expect(memoryAuditList({})).toEqual([]);
    expect(journalList(null)).toEqual([]);
    expect(journalList({})).toEqual([]);
    const e: JournalEvent = { kind: "run.start" };
    expect(journalList({ events: [e] })).toEqual([e]);
  });
});

describe("the reflection rules", () => {
  const memories: MemoryEvent[] = [
    { id: "m-1", ts: 1, subject: "world", content: "I learned that the agent prefers plain JSON." },
    { id: "m-2", ts: 2, subject: "world", content: "Mistake — never write to /tmp directly." },
    { id: "m-3", ts: 3, subject: "ops", content: "Keep in mind the nightly prune.", superseded_by: "m-4" },
    { id: "m-4", ts: 4, subject: "ops", content: "A plain fact, said twice.", supersedes: "m-3" },
    { id: "m-5", ts: 5, subject: "quiet", content: "Next time check the key store first." },
    { id: "m-6", ts: 6, subject: "quiet", content: "In future, a fixed budget keeps us honest." },
    { id: "m-7", ts: 7, subject: "quiet" },
  ];
  const journal: JournalEvent[] = [
    { ts: 10, kind: "run.fail", actor: "agent", subject: "sched-1", note: "rolled back due to auth failure" },
    { ts: 11, kind: "policy.decision", actor: "governor", subject: "warden" },
    { ts: 12, kind: "memory.write", actor: "agent", subject: "world" },
    { ts: 13, kind: "channel.message", actor: "agent", subject: "world", note: "a message in the channel" },
    { ts: 14, kind: "run.start", actor: "agent", subject: "sched-2" },
  ];

  it("collects the lessons by their wording, skipping empty content", () => {
    expect(reflectLessons(memories).map((m) => m.id)).toEqual(["m-1", "m-3", "m-5", "m-6"]);
  });

  it("collects corrections from memory records first, then journal notes", () => {
    const out = reflectCorrections(memories, journal);
    expect(out).toHaveLength(3);
    expect("content" in out[0] && out[0].id).toBe("m-2");
    expect("content" in out[1] && out[1].id).toBe("m-6");
    expect("note" in out[2] && out[2].subject).toBe("sched-1");
  });

  it("ignores a memory with no content and a journal row with no correction wording", () => {
    expect(reflectCorrections([{ id: "x" }], [{ kind: "policy.decision", note: "all good" }])).toEqual([]);
  });

  it("collects the memories that replaced or were replaced", () => {
    expect(reflectSupersedes(memories).map((m) => m.id)).toEqual(["m-3", "m-4"]);
    expect(reflectSupersedes([{ id: "plain", content: "no links" }])).toEqual([]);
  });

  it("counts subjects across memory and journal, most frequent first", () => {
    expect(reflectSubjects(memories, journal)).toEqual([
      ["world", 4],
      ["quiet", 3],
      ["ops", 2],
      ["sched-1", 1],
      ["warden", 1],
      ["sched-2", 1],
    ]);
  });

  it("caps the subjects at ten and honours a custom limit", () => {
    const manyMem: MemoryEvent[] = Array.from({ length: 12 }, (_, i) => ({
      subject: `subj-${i}`,
      content: "x",
    }));
    expect(reflectSubjects(manyMem, [])).toHaveLength(REFLECT_TOP_SUBJECTS);
    expect(reflectSubjects(manyMem, [], 4)).toHaveLength(4);
  });

  it("keeps only the reflective journal kinds, in order, capped at thirty", () => {
    expect(reflectJournal(journal).map((j) => j.kind)).toEqual([
      "run.fail",
      "policy.decision",
      "memory.write",
    ]);
    const many: JournalEvent[] = Array.from({ length: 70 }, (_, i) => ({
      kind: i % 2 === 0 ? "memory.write" : "run.start",
      ts: i,
    }));
    const out = reflectJournal(many);
    expect(out).toHaveLength(REFLECT_JOURNAL_ENTRIES);
    expect(out.every((j) => j.kind === "memory.write")).toBe(true);
    expect(reflectJournal(many, 3)).toHaveLength(3);
  });
});
