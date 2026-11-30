// The shared workflow vocabulary (V2-3c-5).
//
// WHY THIS FILE HOLDS DOWN
//
// These derivations used to live inside `features/workflows/components/page.tsx`
// and were moved UP to `lib/workflows.ts`, so that the V2 table could read the
// same rules without importing a feature (src/boundaries.test.ts, R2).
//
// A moved derivation is only a move if it is the SAME derivation: the two
// consoles must not be able to disagree about which bucket a workflow is in,
// how many workflows a bucket holds, or which names are legal. These tests
// pin the rules, not the implementation.
import { describe, it, expect } from "vitest";
import {
  WORKFLOW_NAME_RULE,
  WORKFLOW_WINDOW,
  filterWorkflows,
  workflowChainId,
  workflowChainKind,
  workflowCounts,
  workflowNameError,
  type WorkflowRow,
} from "@/lib/workflows";

/** A row as the daemon sends it. */
function row(over: Partial<WorkflowRow> = {}): WorkflowRow {
  return {
    id: "w1",
    name: "nightly",
    enabled: true,
    trigger_kind: "cron",
    trigger_detail: "0 3 * * *",
    node_count: 3,
    edge_count: 2,
    created_ms: 1,
    updated_ms: 2,
    ...over,
  };
}

describe("the workflow name rule", () => {
  it("accepts a lowercase name", () => {
    expect(WORKFLOW_NAME_RULE.test("nightly")).toBe(true);
    expect(WORKFLOW_NAME_RULE.test("nightly.build-2")).toBe(true);
    expect(workflowNameError("nightly")).toBe("");
  });

  it("refuses an empty name and an illegal one, and says why", () => {
    expect(workflowNameError("")).toBe("a name is required");
    expect(workflowNameError("   ")).toBe("a name is required");
    expect(workflowNameError("Nightly")).not.toBe("");
    expect(workflowNameError("_new")).not.toBe("");
  });

  it("refuses a name that the reserved create name could shadow", () => {
    // `_new` is the create flow's address, so it must never be a legal
    // workflow name — otherwise the two could be confused.
    expect(workflowNameError("_new")).not.toBe("");
  });
});

describe("the chain kind — HOW a workflow starts", () => {
  it("a disabled workflow is a draft, whatever its trigger says", () => {
    expect(workflowChainId(row({ enabled: false, trigger_kind: "cron" }))).toBe("draft");
    expect(workflowChainKind(row({ enabled: false, trigger_kind: "cron" })).label).toBe("draft");
  });

  it("a cron trigger is scheduled, an event or webhook is reactive", () => {
    expect(workflowChainId(row({ trigger_kind: "cron" }))).toBe("scheduled");
    expect(workflowChainId(row({ trigger_kind: "event" }))).toBe("reactive");
    expect(workflowChainId(row({ trigger_kind: "webhook" }))).toBe("reactive");
    // The WORD the row shows is the contract too — the id is internal.
    expect(workflowChainKind(row({ trigger_kind: "cron" })).label).toBe("scheduled");
    expect(workflowChainKind(row({ trigger_kind: "event" })).label).toBe("reactive");
  });

  it("anything else runs on demand", () => {
    expect(workflowChainId(row({ trigger_kind: "manual" }))).toBe("on-demand");
    expect(workflowChainKind(row({ trigger_kind: "manual" })).label).toBe("on demand");
  });

  it("every kind carries a word, a sentence and a tone", () => {
    for (const kind of [
      workflowChainKind(row({ enabled: false })),
      workflowChainKind(row({ trigger_kind: "cron" })),
      workflowChainKind(row({ trigger_kind: "event" })),
      workflowChainKind(row({ trigger_kind: "manual" })),
    ]) {
      expect(kind.label).not.toBe("");
      expect(kind.detail).not.toBe("");
      expect(["accent", "good", "warn", "bad", "muted"]).toContain(kind.tone);
    }
  });
});

describe("the counts on the filter chips", () => {
  const rows = [
    row({ id: "1", name: "a", trigger_kind: "cron" }),
    row({ id: "2", name: "b", trigger_kind: "cron" }),
    row({ id: "3", name: "c", trigger_kind: "event" }),
    row({ id: "4", name: "d", enabled: false }),
  ];

  it("counts every bucket, and the buckets never change", () => {
    const counts = workflowCounts(rows);
    expect(counts.map((c) => c.id)).toEqual([
      "all",
      "draft",
      "scheduled",
      "reactive",
      "on-demand",
    ]);
    expect(counts.find((c) => c.id === "all")!.count).toBe(4);
    expect(counts.find((c) => c.id === "scheduled")!.count).toBe(2);
    expect(counts.find((c) => c.id === "reactive")!.count).toBe(1);
    expect(counts.find((c) => c.id === "draft")!.count).toBe(1);
    expect(counts.find((c) => c.id === "on-demand")!.count).toBe(0);
  });

  it("an empty list is all zeroes, not an error", () => {
    const counts = workflowCounts(null);
    expect(counts.every((c) => c.count === 0)).toBe(true);
  });

  it("filters the rows to one bucket", () => {
    expect(filterWorkflows(rows, "all")).toHaveLength(4);
    expect(filterWorkflows(rows, "scheduled").map((w) => w.name)).toEqual(["a", "b"]);
    expect(filterWorkflows(rows, "draft").map((w) => w.name)).toEqual(["d"]);
    expect(filterWorkflows(rows, "on-demand")).toHaveLength(0);
  });

  it("the window is a positive number of rows", () => {
    expect(WORKFLOW_WINDOW).toBeGreaterThan(0);
  });
});
