// SPDX-License-Identifier: MIT

// Pure-logic tests for the Data Lake's shared rules — the rules BOTH the V2
// surface and the legacy page read from `lib/data.ts`.
import { describe, expect, it } from "vitest";
import {
  DATA_RECORD_WINDOW,
  calendarAgenda,
  coerceField,
  contactRows,
  dataDeleteConfirm,
  dataLakeActorAgent,
  dataLakeAgents,
  dataRecordAttribution,
  dataRecordDialogTitle,
  dataRecordEditTitle,
  dataRecordWriter,
  expenseSummary,
  fieldDefsFor,
  filterDataRecordsByAgent,
  fmtCell,
  fmtMoney,
  habitRows,
  num,
  recordFieldDefs,
  recordFormValues,
  str,
  tagList,
  tasksSplit,
  truthy,
  windowSplit,
  type Collection,
  type DataRecord,
} from "./data";

const rec = (id: string, fields: Record<string, unknown> = {}, extra: Partial<DataRecord> = {}): DataRecord => ({
  id,
  fields,
  ...extra,
});

describe("the record window", () => {
  it("is 60 rows, the shared constant both shells read", () => {
    expect(DATA_RECORD_WINDOW).toBe(60);
  });

  it("splits one render budget between two sections without exceeding it", () => {
    expect(windowSplit([1, 2, 3], [4, 5, 6], 4)).toEqual([[1, 2, 3], [4]]);
    // the first section already spent the whole budget
    expect(windowSplit([1, 2, 3], [4, 5], 2)).toEqual([[1, 2], []]);
    // a limit larger than both keeps both
    expect(windowSplit([1], [2, 3], 10)).toEqual([[1], [2, 3]]);
    // a zero/negative budget draws nothing
    expect(windowSplit([1], [2], 0)).toEqual([[], []]);
    expect(windowSplit([1], [2], -3)).toEqual([[], []]);
  });
});

describe("cell and value formatting", () => {
  it("prints missing values as empty, booleans as check/cross, arrays joined and objects JSON", () => {
    expect(fmtCell(null)).toBe("");
    expect(fmtCell(undefined)).toBe("");
    expect(fmtCell(true)).toBe("✓");
    expect(fmtCell(false)).toBe("✗");
    expect(fmtCell(["a", "b"])).toBe("a, b");
    expect(fmtCell({ a: 1 })).toBe('{"a":1}');
    expect(fmtCell(42)).toBe("42");
    expect(fmtCell("hi")).toBe("hi");
  });

  it("str reads null/undefined as an empty string and never as 'undefined'", () => {
    expect(str(null)).toBe("");
    expect(str(undefined)).toBe("");
    expect(str(0)).toBe("0");
    expect(str(false)).toBe("false");
    expect(str("x")).toBe("x");
  });

  it("truthy coerces the shapes a stored done flag arrives in", () => {
    for (const v of [true, 1, -2, "true", "TRUE", "1", "yes", "YES", "✓", "done", "Done"]) {
      expect(truthy(v), `${String(v)} is truthy`).toBe(true);
    }
    for (const v of [false, 0, "", "false", "no", "0", "nope", null, undefined, {}]) {
      expect(truthy(v), `${String(v)} is falsy`).toBe(false);
    }
  });

  it("num reads numbers, strips currency noise from strings and falls back to 0", () => {
    expect(num(12.5)).toBe(12.5);
    expect(num("$1,200.50")).toBe(1200.5);
    expect(num("-3.25")).toBe(-3.25);
    expect(num("not a number")).toBe(0);
    expect(num(null)).toBe(0);
    expect(num(undefined)).toBe(0);
    expect(num(NaN)).toBe(0);
    expect(num(Infinity)).toBe(0);
  });

  it("fmtMoney uses two fraction digits in the runner's own locale", () => {
    const expected = (n: number) =>
      n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(fmtMoney(15)).toBe(expected(15));
    expect(fmtMoney(1234.5)).toBe(expected(1234.5));
    expect(fmtMoney(0)).toBe(expected(0));
  });

  it("tagList accepts an array or comma text, trimming and dropping blanks", () => {
    expect(tagList(["a", "b"])).toEqual(["a", "b"]);
    expect(tagList([1, 2])).toEqual(["1", "2"]);
    expect(tagList(" a, b ,, c ")).toEqual(["a", "b", "c"]);
    expect(tagList("")).toEqual([]);
    expect(tagList(null)).toEqual([]);
    expect(tagList(7)).toEqual([]);
  });
});

describe("record provenance", () => {
  it("prints the writer as updated_by over created_by over unknown", () => {
    expect(dataRecordWriter({ updated_by: "ops", created_by: "researcher" })).toBe("ops");
    expect(dataRecordWriter({ created_by: "researcher" })).toBe("researcher");
    expect(dataRecordWriter({})).toBe("unknown");
    expect(dataRecordWriter({ created_by: "", updated_by: "" })).toBe("unknown");
  });

  it("reduces an actor id to its agent prefix, leaving a bare name intact", () => {
    expect(dataLakeActorAgent("researcher:corr-2")).toBe("researcher");
    expect(dataLakeActorAgent("planner")).toBe("planner");
    expect(dataLakeActorAgent("  ops:corr-1  ")).toBe("ops");
    expect(dataLakeActorAgent("")).toBe("");
    expect(dataLakeActorAgent(undefined)).toBe("");
    expect(dataLakeActorAgent("   ")).toBe("");
  });

  it("builds the attribution sentence for created-only, updated and both", () => {
    expect(dataRecordAttribution({ created_by: "researcher" })).toBe("created by researcher");
    expect(dataRecordAttribution({})).toBe("creator unknown");
    expect(dataRecordAttribution({ updated_by: "ops" })).toBe("creator unknown · updated by ops");
    const both = dataRecordAttribution({ created_by: "researcher", updated_by: "ops" });
    expect(both).toBe("created by researcher · updated by ops");
  });

  it("lists the distinct writer agents, sorted and with blanks dropped", () => {
    const records = [
      rec("r1", {}, { created_by: "ops:corr-1" }),
      rec("r2", {}, { created_by: "researcher:corr-2", updated_by: "ops:corr-3" }),
      rec("r3", {}, { created_by: "planner" }),
      rec("r4", {}, { created_by: "", updated_by: "   " }),
      // an agent that only ever UPDATED a record is still a writer — the set
      // must fold both actors, not only the creator (m025).
      rec("r5", {}, { updated_by: "reviewer:corr-9" }),
    ];
    expect(dataLakeAgents(records)).toEqual(["ops", "planner", "researcher", "reviewer"]);
    expect(dataLakeAgents([])).toEqual([]);
  });

  it("filters by either creation or last-update agent, and a blank filter returns all", () => {
    const records = [
      rec("r1", {}, { created_by: "ops:corr-1" }),
      rec("r2", {}, { created_by: "researcher:corr-2", updated_by: "ops:corr-3" }),
      rec("r3", {}, { created_by: "planner" }),
    ];
    expect(filterDataRecordsByAgent(records, "ops").map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(filterDataRecordsByAgent(records, "researcher").map((r) => r.id)).toEqual(["r2"]);
    expect(filterDataRecordsByAgent(records, " ops ").map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(filterDataRecordsByAgent(records, "").map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
    expect(filterDataRecordsByAgent(records, "   ").map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
    expect(filterDataRecordsByAgent(records, "nobody")).toEqual([]);
  });

  it("builds the edit tooltip with the creator, the time and the updater when known", () => {
    expect(dataRecordEditTitle({ created_by: "ops", created_ms: 1000 })).toMatch(/^edit · added by ops /);
    expect(dataRecordEditTitle({ created_by: "ops", created_ms: 1000 })).not.toContain("updated by");
    expect(dataRecordEditTitle({ created_by: "ops", updated_by: "researcher" })).toContain(" · updated by researcher");
    expect(dataRecordEditTitle({})).toMatch(/^edit · added by \? /);
  });
});

describe("field inference and the record form", () => {
  const withFields: Collection = {
    name: "notes",
    title: "Notes",
    fields: [
      { name: "title", type: "text", label: "Title" },
      { name: "body", type: "note" },
    ],
  };

  it("uses the schema fields when declared, including an empty label/type", () => {
    expect(fieldDefsFor(withFields, [rec("r1", { other: 1 })])).toEqual(withFields.fields);
  });

  it("infers columns from the union of record keys when the schema has no fields", () => {
    const records = [rec("r1", { title: "a", due: "today" }), rec("r2", { title: "b", tags: [] })];
    expect(fieldDefsFor({ name: "notes" }, records)).toEqual([
      { name: "title" },
      { name: "due" },
      { name: "tags" },
    ]);
    expect(fieldDefsFor(null, records)).toEqual([{ name: "title" }, { name: "due" }, { name: "tags" }]);
    expect(fieldDefsFor({ name: "notes", fields: null }, records)).toEqual([
      { name: "title" },
      { name: "due" },
      { name: "tags" },
    ]);
  });

  it("recordFieldDefs falls back to the row's keys when the schema has none", () => {
    expect(recordFieldDefs(withFields, rec("r1", { ignored: 1 }))).toEqual(withFields.fields);
    expect(recordFieldDefs({ name: "log" }, rec("r1", { date: "2026-09-01", note: "seed" }))).toEqual([
      { name: "date" },
      { name: "note" },
    ]);
    expect(recordFieldDefs({ name: "log" }, null)).toEqual([]);
  });

  it("initializes the form values from the record, JSON-stringifying objects", () => {
    const defs = [{ name: "title" }, { name: "tags" }, { name: "meta" }, { name: "empty" }];
    expect(
      recordFormValues(defs, rec("r1", { title: "Note", tags: ["a", "b"], meta: { k: 1 }, empty: null })),
    ).toEqual({
      title: "Note",
      tags: '["a","b"]',
      meta: '{"k":1}',
      empty: "",
    });
    expect(recordFormValues(defs, null)).toEqual({ title: "", tags: "", meta: "", empty: "" });
    expect(recordFormValues(defs, rec("r2", { title: 0 }))).toEqual({
      title: "0",
      tags: "",
      meta: "",
      empty: "",
    });
  });

  it("coerces empty text to null before any type branch", () => {
    for (const type of ["text", "number", "money", "bool", "tags", "date", "note"]) {
      expect(coerceField({ name: "x", type }, "   "), `${type} empty`).toEqual(null);
    }
  });

  it("coerces number and money to a finite number, keeping a non-numeric string as typed", () => {
    expect(coerceField({ name: "n", type: "number" }, " 42 ")).toBe(42);
    expect(coerceField({ name: "n", type: "money" }, "12.50")).toBe(12.5);
    expect(coerceField({ name: "n", type: "number" }, "abc")).toBe("abc");
    expect(coerceField({ name: "n", type: "money" }, "12abc")).toBe("12abc");
  });

  it("coerces bool and tags the way the editor documents", () => {
    for (const raw of ["true", "1", "yes", "✓"]) {
      expect(coerceField({ name: "b", type: "bool" }, raw)).toBe(true);
    }
    for (const raw of ["false", "0", "no", "off"]) {
      expect(coerceField({ name: "b", type: "bool" }, raw)).toBe(false);
    }
    expect(coerceField({ name: "t", type: "tags" }, " a, b ,, c ")).toEqual(["a", "b", "c"]);
    expect(coerceField({ name: "t", type: "tags" }, "solo")).toEqual(["solo"]);
  });

  it("canonicalizes date fields on write and leaves other text trimmed", () => {
    expect(coerceField({ name: "d", type: "date" }, "2026-9-5")).toBe("2026-09-05");
    expect(coerceField({ name: "d", type: "date" }, "2026/9/5")).toBe("2026-09-05");
    expect(coerceField({ name: "d", type: "date" }, "2026-9-5 extra")).toBe("2026-9-5 extra");
    expect(coerceField({ name: "x" }, "  hello  ")).toBe("hello");
    expect(coerceField({ name: "x", type: "note" }, "  line  ")).toBe("line");
  });
});

describe("the dialog title and delete confirmation", () => {
  it("titles the record dialog Add/Edit + the collection's display name", () => {
    expect(dataRecordDialogTitle({ name: "notes", title: "Notes" }, null)).toBe("Add Notes record");
    expect(dataRecordDialogTitle({ name: "notes", title: "Notes" }, rec("r1"))).toBe("Edit Notes record");
    expect(dataRecordDialogTitle({ name: "notes" }, null)).toBe("Add notes record");
    expect(dataRecordDialogTitle({ name: "notes", title: "" }, rec("r1"))).toBe("Edit notes record");
  });

  it("asks ONE delete confirmation naming the record id", () => {
    expect(dataDeleteConfirm(rec("rec-9"))).toEqual({
      title: "Delete record?",
      message: "rec-9",
      confirmLabel: "Delete",
      danger: true,
    });
  });
});

describe("expenseSummary", () => {
  it("totals all records and only this local month's records", () => {
    const records = [
      rec("a", { date: "2026-09-05", amount: 10, category: "food" }),
      rec("b", { date: "2026-9-20", amount: 5, category: "food" }),
      rec("c", { date: "2026-8-15", amount: 100, category: "travel" }),
    ];
    const s = expenseSummary(records, new Date(2026, 8, 6));
    expect(s.total).toBe(115);
    expect(s.thisMonth).toBe(15); // the non-canonical "2026-9-20" canonicalizes into September
    expect(s.categories).toEqual([
      { category: "travel", amount: 100 },
      { category: "food", amount: 15 },
    ]);
  });

  it("groups a missing category under uncategorized and sums currency strings", () => {
    const s = expenseSummary(
      [
        rec("a", { amount: "$1,200.50" }),
        rec("b", { amount: 4, category: "" }),
        rec("c", { amount: 0, category: null }),
      ],
      new Date(2026, 8, 6),
    );
    expect(s.total).toBe(1204.5);
    expect(s.categories).toEqual([{ category: "uncategorized", amount: 1204.5 }]);
  });

  it("orders recent records by canonical day, newest first, with unreadable dates last", () => {
    const records = [
      rec("s", { date: "2026-9-5" }),
      rec("o", { date: "2026-10-01" }),
      rec("g", { date: "junk" }),
    ];
    expect(expenseSummary(records, new Date(2026, 9, 1)).recent.map((r) => r.id)).toEqual([
      "o",
      "s",
      "g",
    ]);
  });

  it("handles an empty record set", () => {
    const s = expenseSummary([], new Date(2026, 8, 6));
    expect(s).toEqual({ total: 0, thisMonth: 0, categories: [], recent: [] });
  });
});

describe("tasksSplit", () => {
  it("separates pending above done using the stored done shapes", () => {
    const records = [
      rec("1", { title: "a" }),
      rec("2", { title: "b", done: true }),
      rec("3", { title: "c", done: "yes" }),
      rec("4", { title: "d", done: 0 }),
      rec("5", { title: "e", done: "false" }),
    ];
    const s = tasksSplit(records);
    expect(s.pending.map((r) => r.id)).toEqual(["1", "4", "5"]);
    expect(s.done.map((r) => r.id)).toEqual(["2", "3"]);
  });
});

describe("calendarAgenda", () => {
  it("files today and later as upcoming (soonest first) and earlier as past (newest first)", () => {
    const records = [
      rec("late", { date: "2026-10-20" }),
      rec("today", { date: "2026-10-05" }),
      rec("early", { date: "2026-10-01" }),
      rec("mid", { date: "2026-10-9" }),
      rec("past2", { date: "2026-09-01" }),
    ];
    const a = calendarAgenda(records, new Date(2026, 9, 5));
    expect(a.upcoming.map((r) => r.id)).toEqual(["today", "mid", "late"]);
    expect(a.past.map((r) => r.id)).toEqual(["early", "past2"]);
  });

  it("canonicalizes non-canonical dates before comparing and sorting", () => {
    const records = [
      rec("sep20", { date: "2026-9-20" }),
      rec("oct20", { date: "2026-10-20" }),
      rec("oct9", { date: "2026-10-9" }),
    ];
    const a = calendarAgenda(records, new Date(2026, 8, 5));
    expect(a.upcoming.map((r) => r.id)).toEqual(["sep20", "oct9", "oct20"]);
    expect(a.past).toEqual([]);
  });

  it("sinks an unreadable date into Past rather than presenting it as upcoming", () => {
    const a = calendarAgenda([rec("g", { date: "xyz" }), rec("u", { date: "2026-10-20" })], new Date(2026, 9, 5));
    expect(a.upcoming.map((r) => r.id)).toEqual(["u"]);
    expect(a.past.map((r) => r.id)).toEqual(["g"]);
  });
});

describe("habitRows and contactRows", () => {
  it("orders habits by numeric streak, biggest first", () => {
    const records = [
      rec("a", { streak: "3" }),
      rec("b", { streak: 12 }),
      rec("c", { streak: "nope" }),
      rec("d", { streak: "7 days" }),
    ];
    expect(habitRows(records).map((r) => r.id)).toEqual(["b", "d", "a", "c"]);
  });

  it("orders contacts by display name, missing names first", () => {
    const records = [
      rec("c", { name: "Cara" }),
      rec("x", {}),
      rec("a", { name: "Ada" }),
      rec("b", { name: "Bob" }),
    ];
    expect(contactRows(records).map((r) => r.id)).toEqual(["x", "a", "b", "c"]);
  });
});
