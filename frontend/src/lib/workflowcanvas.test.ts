// The canvas's shared vocabulary — the rules both consoles read.
//
// WHAT THIS FILE IS
//
// The node form's rules used to live inside the legacy page: the per-node-type
// field table, the reliability rules, the one-line summary and the run fold.
// They moved up to `lib/workflowcanvas.ts` in V2-3c-6a, because the V2 panels
// need them and the V2 layer may not import a feature (R2).
//
// So the rules are pinned HERE — as behaviour, not as markup. A test that
// walks the whole field table and asserts that every key is unique, that
// every choice field HAS choices, and that every label is a sentence the
// operator can read is the thing that keeps the table honest.
import { describe, expect, it } from "vitest";
import {
  WORKFLOW_FAILABLE,
  workflowFieldSpecs,
  workflowNodeSummary,
  workflowReliabilitySpecs,
  workflowRunSourceLabel,
  workflowRunStatus,
} from "@/lib/workflowcanvas";
import type { WfRun } from "@/lib/workflows";

const TYPES = [
  "trigger",
  "tool",
  "llm",
  "condition",
  "transform",
  "delay",
  "http",
  "code",
  "map",
  "filter",
  "switch",
  "merge",
  "approval",
  "subworkflow",
];

describe("the node field table", () => {
  it("gives every node type at least one field", () => {
    for (const type of TYPES) {
      expect(workflowFieldSpecs(type).length, `${type} has no fields`).toBeGreaterThan(0);
    }
  });

  it("gives every node type a UNIQUE set of keys", () => {
    for (const type of TYPES) {
      const keys = workflowFieldSpecs(type).map((f) => f.key);
      expect(new Set(keys).size, `${type} repeats a key`).toBe(keys.length);
    }
  });

  it("gives every choice field its choices, and no other field any", () => {
    for (const type of TYPES) {
      for (const f of workflowFieldSpecs(type)) {
        if (f.kind === "select") {
          expect(f.options?.length, `${type}.${f.key} is a select with no options`).toBeGreaterThan(0);
        } else {
          expect(f.options, `${type}.${f.key} is not a select but carries options`).toBeUndefined();
        }
      }
    }
  });

  it("labels every field with something the operator can read", () => {
    for (const type of TYPES) {
      for (const f of workflowFieldSpecs(type)) {
        expect(f.label.length, `${type}.${f.key} has no label`).toBeGreaterThan(1);
        expect(f.label.trim(), `${type}.${f.key} has a blank label`).toBe(f.label);
      }
    }
  });

  it("keeps the trigger's choices to the four kinds the daemon knows", () => {
    const kind = workflowFieldSpecs("trigger").find((f) => f.key === "kind");
    expect(kind?.options).toEqual(["manual", "cron", "event", "webhook"]);
  });
});

describe("the reliability rules", () => {
  it("gives the trigger no reliability settings at all", () => {
    expect(workflowReliabilitySpecs("trigger")).toEqual([]);
  });

  it("gives every other node a timeout", () => {
    for (const type of TYPES.filter((t) => t !== "trigger")) {
      const specs = workflowReliabilitySpecs(type);
      expect(specs[0]?.key, `${type} has no timeout`).toBe("timeout_sec");
    }
  });

  it("offers retries ONLY where failure is transient by nature", () => {
    for (const type of TYPES) {
      const keys = workflowReliabilitySpecs(type).map((f) => f.key);
      const failable = WORKFLOW_FAILABLE.has(type);
      expect(keys.includes("retries"), `${type} offers retries`).toBe(failable);
    }
  });
});

describe("the node summary", () => {
  it("says what the node does, in one line", () => {
    expect(workflowNodeSummary("trigger", { kind: "cron", interval_sec: 30 })).toBe("cron every 30s");
    expect(workflowNodeSummary("trigger", { kind: "event", subject: "memory.>" })).toBe(
      "event on memory.>",
    );
    expect(workflowNodeSummary("trigger")).toBe("manual");
    expect(workflowNodeSummary("http", { method: "GET", url: "https://x" })).toBe("GET https://x");
    expect(workflowNodeSummary("condition", { left: "{{a}}", op: "gt", right: "5" })).toBe("{{a}} gt 5");
    expect(workflowNodeSummary("merge", {})).toBe("any");
  });

  it("says nothing about a node type it does not know", () => {
    expect(workflowNodeSummary("nonsense", { a: 1 })).toBe("");
  });
});

describe("the run fold", () => {
  const run: WfRun = {
    correlation_id: "run-001",
    status: "failed",
    runner: "agent",
    agent: "ops",
    node_events: [
      { node: "start", ok: true },
      { node: "rescue", ok: false, handled: true, port: "error" },
      { node: "call", ok: false },
    ],
  };

  it("counts a HANDLED failure as done — it went down its error branch", () => {
    expect(workflowRunStatus(run)).toEqual({ start: "done", rescue: "done", call: "failed" });
    expect(workflowRunStatus({ correlation_id: "x", status: "running" })).toEqual({});
  });

  it("says who invoked the run", () => {
    expect(workflowRunSourceLabel(run)).toBe("agent ops");
    expect(workflowRunSourceLabel({ runner: "schedule", schedule_id: "sch-2" })).toBe("schedule sch-2");
    expect(workflowRunSourceLabel({ runner: "webhook", trigger_subject: "webhook:hooked" })).toBe(
      "webhook:hooked",
    );
    expect(workflowRunSourceLabel({})).toBe("manual");
  });
});
