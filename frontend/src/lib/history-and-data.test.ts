import { expect, it } from "vitest";
import * as data from "./data";
import * as alerts from "./alerts";
import * as alertfeed from "./alertfeed";
import * as activity from "./activity";
import * as rundetail from "./rundetail";

it("trims and removes blank array tags", () => {
  expect(data.tagList(" a, b ")).toEqual(["a", "b"]);
  expect(data.tagList([" a ", "", "b"])).toEqual(["a", "b"]);
});

it("reads scientific notation without concatenating digits", () => {
  expect(data.num("$1,200.50")).toEqual(1200.5);
  expect(data.num("1e3")).toEqual(1000);
});

it("saving a displayed true flag preserves its meaning", () => {
  expect(data.coerceField({ name: "done", type: "bool" }, "yes")).toEqual(true);
  expect(data.coerceField({ name: "done", type: "bool" }, "YES")).toEqual(true);
});

it("prevents impossible dates rolling into another month", () => {
  expect(data.fmtDay("2026-03-01", new Date(2026, 0, 1))).toEqual("1 Mar");
  expect(data.fmtDay("2026-02-30", new Date(2026, 0, 1))).toEqual("2026-02-30");
});

it("resolves tied halt and resume by journal sequence", () => {
  expect(
    alerts.daemonHalted([
      { kind: "halt", seq: 2, ts_unix_ms: 11 },
      { kind: "resume", seq: 1, ts_unix_ms: 10 },
    ]),
  ).toEqual(true);
  expect(
    alerts.daemonHalted([
      { kind: "halt", seq: 2, ts_unix_ms: 10 },
      { kind: "resume", seq: 1, ts_unix_ms: 10 },
    ]),
  ).toEqual(true);
});

it("a later halt cannot revive an earlier resolved halt", () => {
  expect(
    alerts
      .recentAttentionAlerts(["halt", "resume"].map((kind, seq) => ({ kind, ts_unix_ms: seq + 1, seq })))
      .filter((a) => a.level === "critical").length,
  ).toEqual(0);
  expect(
    alerts
      .recentAttentionAlerts(["halt", "resume", "halt"].map((kind, seq) => ({ kind, ts_unix_ms: seq + 1, seq })))
      .filter((a) => a.level === "critical").length,
  ).toEqual(1);
});

it("uses sequence order for alerts in one millisecond", () => {
  expect(
    alertfeed.mergeEvents(
      [{ kind: "halt", seq: 1, ts_unix_ms: 10 }],
      [{ kind: "resume", seq: 2, ts_unix_ms: 11 }],
    )[0].seq,
  ).toEqual(2);
  expect(
    alertfeed.mergeEvents(
      [{ kind: "halt", seq: 1, ts_unix_ms: 10 }],
      [{ kind: "resume", seq: 2, ts_unix_ms: 10 }],
    )[0].seq,
  ).toEqual(2);
});

it("starting a resumed run clears its old end time", () => {
  const initial = activity.seedFromRuns([{ correlation_id: "x", status: "running" }]);
  const failed = activity.foldActivityEvent(initial, { kind: "task.failed", correlation_id: "x", ts_unix_ms: 8 });
  for (const kind of ["agent.retry", "task.received"]) {
    expect(
      activity.foldActivityEvent(failed, { kind, correlation_id: "x", ts_unix_ms: 10 }).x.endedMs,
    ).toBeUndefined();
  }
});

it("retains the newest finish when timestamps tie", () => {
  const runs = Array.from({ length: 21 }, (_, i) => ({ correlation_id: String(i), status: "running" }));
  for (const tied of [false, true]) {
    const state = runs.reduce(
      (s, run, i) =>
        activity.foldActivityEvent(s, {
          kind: "task.completed",
          seq: i,
          ts_unix_ms: tied ? 1 : i + 1,
          correlation_id: run.correlation_id,
        }),
      activity.seedFromRuns(runs),
    );
    expect(state["20"]).toBeDefined();
    expect(state["0"]).toBeUndefined();
  }
});

it("keeps grandchildren visible in the two-level tree", () => {
  for (const length of [2, 3]) {
    const runs = Array.from({ length }, (_, i) => ({
      correlation_id: "r" + i,
      parent_correlation: i ? "r" + (i - 1) : "",
      status: "running",
    }));
    const tree = activity.buildTree(activity.seedFromRuns(runs));
    expect(tree.reduce((n, x) => n + 1 + x.children.length, 0)).toBe(length);
  }
});

it("restores parent from child receipt without spawn", () => {
  expect(
    activity.foldActivityEvent(
      {},
      { kind: "task.received", correlation_id: "c", payload: { parent_correlation: "", wake_source: "subagent" } },
    ).c.parentCorr,
  ).toEqual("");
  expect(
    activity.foldActivityEvent(
      {},
      {
        kind: "task.received",
        correlation_id: "c",
        payload: { parent_correlation: "lead", wake_source: "subagent" },
      },
    ).c.parentCorr,
  ).toEqual("lead");
});

it("resets stale terminal answers on restart", () => {
  expect(rundetail.deriveDetail([{ kind: "task.received" }]).status).toBeUndefined();
  expect(
    rundetail.deriveDetail([
      { kind: "task.failed", seq: 1, payload: { error: "old" } },
      { seq: 2, kind: "task.completed", payload: { answer: "new" } },
    ]).answer ?? null,
  ).toEqual("new");
  expect(
    rundetail.deriveDetail([
      { kind: "task.failed", seq: 1, payload: { error: "old" } },
      { seq: 2, kind: "task.received", payload: { answer: "new" } },
    ]).answer ?? null,
  ).toEqual(null);
});

it("records abandoned task status", () => {
  expect(rundetail.deriveDetail([{ kind: "task." + "failed" }]).status ?? null).toEqual("failed");
  expect(rundetail.deriveDetail([{ kind: "task." + "abandoned" }]).status ?? null).toEqual("abandoned");
});
