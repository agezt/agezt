// Pure-logic tests for the Memory section's shared rules — the rules BOTH the
// V2 surface and the legacy page read from `lib/memory.ts`.
import { describe, expect, it } from "vitest";
import {
  MEMORY_EXPORT_FILE,
  MEMORY_EXPORT_LIMIT,
  MEMORY_FORGOTTEN_TOAST,
  MEMORY_PROMOTED_TOAST,
  MEMORY_REVISED_TOAST,
  MEMORY_SCOPE_ALL,
  MEMORY_TEACH_TITLE,
  MEM_LOG_PAGE_SIZE,
  MEM_PAGE_SIZE,
  MEM_TYPES,
  MEM_TYPE_META,
  PROFILE_PREFIX,
  PRUNE_DAYS,
  memoryBrandNew,
  memoryBulkForgetConfirm,
  memoryBulkForgetDoneToast,
  memoryByType,
  memoryCleanConfirm,
  memoryCleanDoneToast,
  memoryCleanNothingToast,
  memoryExportJSON,
  memoryForgetConfirm,
  memoryImportToast,
  memoryLearnedToast,
  memoryMatchesQuery,
  memoryOpFailedToast,
  memoryProfile,
  memoryProfileRebuiltToast,
  memoryPromoteConfirm,
  memoryPruneConfirm,
  memoryPruneDoneToast,
  memoryPruneNothingToast,
  memoryRecordScope,
  memoryReviseHeading,
  memoryReviseTitle,
  memoryScopeChipId,
  memoryScopeFilterId,
  memoryScopeFromChipId,
  memoryScopes,
  memorySearchHaystack,
  memorySupersedePayload,
  memoryTeachPayload,
  memoryTidyConfirm,
  memoryTidyDoneToast,
  memoryTidyNothingToast,
  memoryVisibleRecords,
  memoryWriteRow,
  parseMemoryJSON,
  type MemRecord,
} from "@/lib/memory";

describe("parseMemoryJSON", () => {
  it("reads a bare array, a {memory:[…]} and a {records:[…]} wrapper", () => {
    const rec = { content: "a", subject: "s", type: "FACT" };
    expect(parseMemoryJSON(JSON.stringify([rec]))).toHaveLength(1);
    expect(parseMemoryJSON(JSON.stringify({ memory: [rec] }))).toHaveLength(1);
    expect(parseMemoryJSON(JSON.stringify({ version: 1, records: [rec] }))).toHaveLength(1);
  });

  it("keeps content plus optional subject/type/confidence and drops kernel fields", () => {
    const out = parseMemoryJSON(
      JSON.stringify([
        {
          id: "m-1",
          created_ms: 1,
          last_seen_ms: 2,
          source_event: "x",
          tags: { source: "agent" },
          content: "  Owner is in Istanbul  ",
          subject: "  Owner timezone  ",
          type: "preference",
          confidence: 0.8,
        },
      ]),
    );
    expect(out[0]).toEqual({
      content: "Owner is in Istanbul",
      subject: "Owner timezone",
      type: "PREFERENCE",
      confidence: 0.8,
    });
    expect(out[0]).not.toHaveProperty("id");
    expect(out[0]).not.toHaveProperty("tags");
  });

  it("omits a blank subject/type and a zero confidence, and drops entries with no content", () => {
    expect(parseMemoryJSON(JSON.stringify([{ content: "bare fact", subject: "  ", type: "", confidence: 0 }]))).toEqual([
      { content: "bare fact" },
    ]);
    expect(parseMemoryJSON(JSON.stringify([{ content: "keep" }, { subject: "no content" }, { content: "   " }, null, []]))).toEqual([
      { content: "keep" },
    ]);
  });

  it("throws on invalid JSON, a non-array shape or nothing valid", () => {
    expect(() => parseMemoryJSON("nope")).toThrow();
    expect(() => parseMemoryJSON('{"foo":1}')).toThrow(/expected an array of memories/);
    expect(() => parseMemoryJSON("[{}]")).toThrow(/no valid memories/);
  });
});

describe("the memory record fold", () => {
  const records: MemRecord[] = [
    { id: "old", subject: "alpha", content: "first fact", type: "FACT", created_ms: 1000, tags: { source: "operator" } },
    { id: "new", subject: "beta", content: "second fact", type: "preference", created_ms: 3000, tags: { scope: "researcher", source: "agent" } },
    { id: "mid", subject: "gamma", content: "third fact", created_ms: 2000, tags: { scope: "ops" } },
    {
      id: "p1",
      subject: "operator profile: expertise",
      content: "Go and React.",
      type: "PREFERENCE",
      created_ms: 2500,
      tags: { source: "profile" },
    },
  ];

  it("namespaces the learned profile facets and leaves them out of the general list", () => {
    expect(PROFILE_PREFIX).toBe("operator profile: ");
    expect(memoryProfile(records).map((r) => r.id)).toEqual(["p1"]);
    expect(memoryVisibleRecords(records, "", null).map((r) => r.id)).toEqual(["new", "mid", "old"]);
  });

  it("sorts newest first and keeps a stable order for records with no timestamp", () => {
    const untimed: MemRecord[] = [
      { id: "a", content: "a" },
      { id: "b", content: "b", created_ms: 5 },
      { id: "c", content: "c" },
    ];
    expect(memoryVisibleRecords(untimed, "", null).map((r) => r.id)).toEqual(["b", "a", "c"]);
  });

  it("reads a record's scope from its tags, empty for the shared brain", () => {
    expect(memoryRecordScope(records[0])).toBe("");
    expect(memoryRecordScope(records[1])).toBe("researcher");
    expect(memoryRecordScope({ id: "x" })).toBe("");
  });

  it("folds scopes into shared + private counts, most populated first", () => {
    const scoped: MemRecord[] = [
      { id: "1", tags: {} },
      { id: "2", tags: { scope: "researcher" } },
      { id: "3", tags: { scope: "researcher" } },
      { id: "4", tags: { scope: "ops" } },
      { id: "5" },
    ];
    expect(memoryScopes(scoped)).toEqual({
      shared: 2,
      scoped: [
        ["researcher", 2],
        ["ops", 1],
      ],
    });
  });

  it("filters the visible list by scope before searching", () => {
    expect(memoryVisibleRecords(records, "", "researcher").map((r) => r.id)).toEqual(["new"]);
    expect(memoryVisibleRecords(records, "", "").map((r) => r.id)).toEqual(["old"]);
    expect(memoryVisibleRecords(records, "second", "researcher").map((r) => r.id)).toEqual(["new"]);
    expect(memoryVisibleRecords(records, "second", "ops")).toEqual([]);
  });

  it("searches subject, content, type and tag values case-insensitively", () => {
    expect(memoryVisibleRecords(records, "  ALPHA ", null).map((r) => r.id)).toEqual(["old"]);
    expect(memoryVisibleRecords(records, "third fact", null).map((r) => r.id)).toEqual(["mid"]);
    expect(memoryVisibleRecords(records, "preference", null).map((r) => r.id)).toEqual(["new"]);
    // the tag value "operator" matches the source tag, not only the subject
    expect(memoryVisibleRecords(records, "operator", null).map((r) => r.id)).toEqual(["old"]);
    expect(memoryMatchesQuery(records[0], "")).toBe(true);
  });

  it("joins only defined fields into the haystack, so a subject-less record cannot match 'undefined'", () => {
    const bare: MemRecord = { id: "b", content: "plain" };
    expect(memorySearchHaystack(bare)).toBe("plain");
    expect(memoryMatchesQuery(bare, "undefined")).toBe(false);
  });

  it("breaks records down by type over the loaded list, defaulting to FACT and upper-casing", () => {
    expect(memoryByType(records)).toEqual([
      { label: "FACT", count: 2 },
      { label: "PREFERENCE", count: 2 },
    ]);
    expect(memoryByType([])).toEqual([]);
  });

  it("maps the write-log row fields and keeps an absent timestamp null", () => {
    expect(
      memoryWriteRow({ seq: 7, op: "write", record_id: "m-1", agent: "operator", summary: "added", ts_unix_ms: 123 }),
    ).toEqual({ seq: 7, op: "write", recordId: "m-1", agent: "operator", summary: "added", ts: 123 });
    expect(memoryWriteRow({})).toEqual({ seq: 0, op: "", recordId: "", agent: "", summary: "", ts: null });
  });
});

describe("the brand-new brain test", () => {
  const base = { loading: false, recordCount: 0, total: 0, query: "", usable: 0 };

  it("is true only for an empty, unfiltered, un-audited store after the first load", () => {
    expect(memoryBrandNew(base)).toBe(true);
    expect(memoryBrandNew({ ...base, total: null })).toBe(true);
    expect(memoryBrandNew({ ...base, loading: true })).toBe(false);
    expect(memoryBrandNew({ ...base, recordCount: 1 })).toBe(false);
    expect(memoryBrandNew({ ...base, total: 3 })).toBe(false);
    expect(memoryBrandNew({ ...base, query: "x" })).toBe(false);
    expect(memoryBrandNew({ ...base, query: "   " })).toBe(true);
    expect(memoryBrandNew({ ...base, usable: 1 })).toBe(false);
  });
});

describe("the scope chip translation", () => {
  it("round-trips every scope through a non-empty chip id", () => {
    for (const scope of [null, "", "researcher", "ops"]) {
      const id = memoryScopeFilterId(scope);
      expect(id.length).toBeGreaterThan(0);
      expect(memoryScopeFromChipId(id)).toBe(scope);
    }
    expect(memoryScopeChipId("researcher")).toBe("scope:researcher");
    expect(memoryScopeFromChipId(MEMORY_SCOPE_ALL)).toBeNull();
  });

  it("falls back to every scope for an id it did not mint", () => {
    expect(memoryScopeFromChipId("researcher")).toBeNull();
  });
});

describe("the memory write payloads and headings", () => {
  it("trims the teach payload's content and subject", () => {
    expect(memoryTeachPayload("  UTC+3  ", "  Timezone ", "FACT")).toEqual({
      content: "UTC+3",
      subject: "Timezone",
      type: "FACT",
    });
  });

  it("builds the supersede payload with the old id, trimmed fields and the carried confidence", () => {
    const record: MemRecord = { id: "mem-9", confidence: 0.9, subject: "Owner tz", content: "Owner is in UTC" };
    expect(memorySupersedePayload(record, "  Owner is in Istanbul, UTC+3  ", " Owner tz ", "PREFERENCE")).toEqual({
      old_id: "mem-9",
      content: "Owner is in Istanbul, UTC+3",
      subject: "Owner tz",
      type: "PREFERENCE",
      confidence: 0.9,
    });
  });

  it("carries a zero confidence and omits an absent one", () => {
    expect(memorySupersedePayload({ id: "m", confidence: 0 }, "c", "", "FACT")).toEqual({
      old_id: "m",
      content: "c",
      subject: "",
      type: "FACT",
      confidence: 0,
    });
    expect(memorySupersedePayload({ id: "m" }, "c", "s", "FACT")).not.toHaveProperty("confidence");
  });

  it("names the revise dialog and form from the record and the typed subject", () => {
    expect(MEMORY_TEACH_TITLE).toBe("Teach memory");
    expect(memoryReviseTitle({ subject: "alpha" })).toBe("Revise alpha");
    expect(memoryReviseTitle({})).toBe("Revise memory");
    expect(memoryReviseHeading({ id: "mem-9", subject: " Owner tz " })).toBe("Owner tz");
    expect(memoryReviseHeading({ id: "mem-9", subject: "  " })).toBe("mem-9");
    expect(memoryReviseHeading({})).toBe("Memory revision");
  });

  it("exports the records under a versioned wrapper and names the constants", () => {
    expect(MEM_PAGE_SIZE).toBe(100);
    expect(MEM_LOG_PAGE_SIZE).toBe(50);
    expect(MEMORY_EXPORT_LIMIT).toBe("1000");
    expect(MEMORY_EXPORT_FILE).toBe("agezt-memory.json");
    expect(PRUNE_DAYS).toBe(30);
    expect(MEM_TYPES).toEqual(["FACT", "PREFERENCE", "OBSERVATION"]);
    expect(MEM_TYPE_META.map((m) => [m.type, m.label])).toEqual([
      ["FACT", "fact"],
      ["PREFERENCE", "preference"],
      ["OBSERVATION", "observation"],
    ]);
    const json = memoryExportJSON([{ id: "m1", content: "one" }]);
    expect(JSON.parse(json)).toEqual({ version: 1, memory: [{ id: "m1", content: "one" }] });
    expect(json).toContain("\n  ");
  });
});

describe("the memory confirm sentences", () => {
  it("asks before forgetting one record, naming it when it has a subject", () => {
    expect(memoryForgetConfirm("alpha")).toEqual({
      title: "Forget this memory?",
      message: "“alpha” will be permanently removed.",
      confirmLabel: "Forget",
      danger: true,
    });
    expect(memoryForgetConfirm()).toEqual({
      title: "Forget this memory?",
      message: "This memory will be permanently removed.",
      confirmLabel: "Forget",
      danger: true,
    });
  });

  it("asks before sharing a private note with every agent", () => {
    expect(memoryPromoteConfirm("researcher", "draft")).toEqual({
      title: "Share this memory with every agent?",
      message:
        "“draft” is currently private to “researcher”. Promoting moves it into the shared memory all agents recall.",
      confirmLabel: "Share",
    });
    expect(memoryPromoteConfirm("ops").message).toBe(
      "This note is currently private to “ops”. Promoting moves it into the shared memory all agents recall.",
    );
  });

  it("counts the bulk forget in the title and says it is a soft delete", () => {
    expect(memoryBulkForgetConfirm(2)).toEqual({
      title: "Forget 2 memory records?",
      message: "Soft-delete — the records stay recoverable until the next prune.",
      confirmLabel: "Forget",
      danger: true,
    });
    expect(memoryBulkForgetConfirm(1).title).toBe("Forget 1 memory record?");
  });

  it("asks before pruning, tidying and cleaning with the dry-run count", () => {
    expect(memoryPruneConfirm(1)).toEqual({
      title: "Prune old deleted memories?",
      message:
        "1 forgotten/superseded record older than 30 days will be permanently removed. Active memories are never touched.",
      confirmLabel: "Prune",
      danger: true,
    });
    expect(memoryPruneConfirm(3, 7).message).toContain("3 forgotten/superseded records older than 7 days");
    expect(memoryTidyConfirm(2)).toEqual({
      title: "Tidy duplicate distilled notes?",
      message:
        "2 near-duplicate auto-distilled notes will be collapsed — the strongest note per subject is kept, the rest forgotten (reversible). Curated memories you wrote are never touched.",
      confirmLabel: "Tidy",
    });
    expect(memoryTidyConfirm(1).message).toContain("1 near-duplicate auto-distilled note will be collapsed");
    expect(memoryCleanConfirm(2)).toEqual({
      title: "Clean low-value memories?",
      message:
        "2 records look like logs, transient notes, or low-value automatic memories. They will be permanently deleted because log output is not memory.",
      confirmLabel: "Delete",
    });
    expect(memoryCleanConfirm(1).message).toContain("1 record look like logs");
  });
});

describe("the memory toast sentences", () => {
  it("reports the dry-run nothing-to-do cases", () => {
    expect(memoryPruneNothingToast()).toBe("Nothing to prune — no soft-deleted records older than 30 days");
    expect(memoryPruneNothingToast(7)).toBe("Nothing to prune — no soft-deleted records older than 7 days");
    expect(memoryTidyNothingToast()).toBe("Nothing to tidy — no duplicate distilled notes");
    expect(memoryCleanNothingToast()).toBe("Nothing to clean — no low-value active memories found");
  });

  it("reports what each action did", () => {
    expect(memoryPruneDoneToast(4)).toBe("Pruned 4 record(s)");
    expect(memoryTidyDoneToast(2)).toBe("Collapsed 2 duplicate note(s)");
    expect(memoryCleanDoneToast(3)).toBe("Deleted 3 low-value record(s)");
    expect(memoryBulkForgetDoneToast(1)).toBe("Forgot 1 record");
    expect(memoryBulkForgetDoneToast(2)).toBe("Forgot 2 records");
    expect(memoryLearnedToast("Timezone")).toBe("Learned: “Timezone”");
    expect(memoryLearnedToast("")).toBe("Memory added");
  });

  it("reports the import count with its tone", () => {
    expect(memoryImportToast(1, 1)).toEqual({ message: "Imported 1/1 memory", tone: "success" });
    expect(memoryImportToast(2, 3)).toEqual({ message: "Imported 2/3 memories", tone: "success" });
    expect(memoryImportToast(0, 2)).toEqual({ message: "Imported 0/2 memories", tone: "error" });
  });

  it("reports the profile rebuild by what it wrote, or as an info line for an empty store", () => {
    expect(memoryProfileRebuiltToast(1, 5)).toEqual({
      message: "Operator profile rebuilt: 1 facet from 5 memories",
      tone: "success",
    });
    expect(memoryProfileRebuiltToast(3, 9)).toEqual({
      message: "Operator profile rebuilt: 3 facets from 9 memories",
      tone: "success",
    });
    expect(memoryProfileRebuiltToast(0, 0)).toEqual({
      message: "Nothing to learn from yet — no accumulated memory",
      tone: "info",
    });
  });

  it("formats every failure toast as '<op> failed: <reason>'", () => {
    expect(memoryOpFailedToast("forget", new Error("nope"))).toBe("forget failed: nope");
    expect(memoryOpFailedToast("bulk forget", new Error("boom"))).toBe("bulk forget failed: boom");
    expect(memoryOpFailedToast("export", "plain")).toBe("export failed: plain");
    expect(MEMORY_FORGOTTEN_TOAST).toBe("Memory forgotten");
    expect(MEMORY_REVISED_TOAST).toBe("Memory revised");
    expect(MEMORY_PROMOTED_TOAST).toBe("Memory shared with every agent");
  });
});
