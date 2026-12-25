import { describe, expect, it } from "vitest";
import { journalRows, memoryRows, supersededRows } from "@/components/v2/knowledge/journal-rows";
import type { AlertsResponseEventsItem } from "@/app/api/types.generated";

const event = (seq: number, kind: string, payload?: unknown): AlertsResponseEventsItem => ({
  id: `e-${seq}`,
  seq,
  ts_unix_ms: 1000 + seq,
  prev_hash: "",
  subject: `s-${seq}`,
  actor: "agent",
  kind,
  payload,
});

describe("the Thinking Partners' rows, from the daemon's own fields", () => {
  it("gives the journal newest first, with a time and what happened", () => {
    const rows = journalRows({
      events: [event(1, "webhook.delivered"), event(2, "task.failed", { error: "no key" })],
    });
    expect(rows.map((r) => [r.ts, r.note])).toEqual([
      [1002, "failed: no key"],
      [1001, undefined],
    ]);
    expect(rows[0].data).toEqual({ error: "no key" });
  });

  it("dates a memory by when it was last seen, or made", () => {
    const record = { id: "m", subject: "s", content: "c", type: "fact", confidence: 1, created_ms: 5 };
    const rows = memoryRows({
      records: [
        { ...record, last_seen_ms: 9 },
        { ...record, last_seen_ms: 0 },
      ],
    });
    expect(rows.map((r) => r.ts)).toEqual([9, 5]);
  });

  it("names the memory that replaced another", () => {
    const events = journalRows({
      events: [
        event(1, "memory.superseded", { old_id: "a", new_id: "gone" }),
        event(2, "memory.superseded", { old_id: "b", new_id: "c" }),
      ],
    });
    const rows = supersededRows(events, [{ id: "c", subject: "ops", content: "Prune daily." }]);
    expect(rows.map((r) => [r.supersedes, r.subject, r.content])).toEqual([
      ["b", "ops", "Prune daily."],
      ["a", undefined, "This note is no longer in use either."],
    ]);
  });

  it("gives no rows for an empty or missing answer", () => {
    expect(journalRows(null)).toEqual([]);
    expect(journalRows({ events: null })).toEqual([]);
    expect(memoryRows({ records: null })).toEqual([]);
  });
});
