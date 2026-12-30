import { expect, it } from "vitest";
import * as agentlive from "./agentlive";
import * as agentactivity from "./agentactivity";
import * as rosterpassports from "./rosterpassports";

it("keeps prior roster snapshots immutable", () => {
  const prev = { a: { enabled: true } };
  const next = agentlive.reduceAgentLivePatchMap(prev, {
    kind: "roster.updated",
    payload: { slug: "a", enabled: false },
  });
  expect(next.a.enabled).toBe(false);
  expect(prev.a.enabled).toBe(true);
});

it("allows a removed slug to reappear on creation", () => {
  expect(
    agentlive.applyAgentLivePatches(
      [{ slug: "a" }],
      agentlive.reduceAgentLivePatchMap({ a: { removed: false } }, { kind: "roster.created", payload: { slug: "a" } }),
    ).length,
  ).toEqual(1);
  expect(
    agentlive.applyAgentLivePatches(
      [{ slug: "a" }],
      agentlive.reduceAgentLivePatchMap({ a: { removed: true } }, { kind: "roster.created", payload: { slug: "a" } }),
    ).length,
  ).toEqual(1);
});

it("ends a running task on abandonment", () => {
  expect(
    agentlive.reduceAgentLivePatchMap({ a: { status: { active_run_count: 1 } } }, { kind: "task.failed", actor: "a" }).a
      .status?.active_run_count,
  ).toEqual(0);
  expect(
    agentlive.reduceAgentLivePatchMap(
      { a: { status: { active_run_count: 1 } } },
      { kind: "task.abandoned", actor: "a" },
    ).a.status?.active_run_count,
  ).toEqual(0);
});

it("does not carry an old tool into a fresh run", () => {
  expect(
    agentlive.reduceAgentLivePatchMap(
      { a: { status: { active_correlation_id: "old", active_tool: "" } } },
      { kind: "task.received", actor: "a", correlation_id: "new" },
    ).a.status?.active_tool || "",
  ).toEqual("");
  expect(
    agentlive.reduceAgentLivePatchMap(
      { a: { status: { active_correlation_id: "old", active_tool: "ls" } } },
      { kind: "task.received", actor: "a", correlation_id: "new" },
    ).a.status?.active_tool || "",
  ).toEqual("");
});

it("clears a stale failure when a repair succeeds", () => {
  expect(
    agentlive.reduceAgentLivePatchMap(
      { a: { status: { repair_last_error: "" } } },
      { subject: "doctor.auto_repair", payload: { agent: "a", phase: "completed" } },
    ).a.status?.repair_last_error || "",
  ).toEqual("");
  expect(
    agentlive.reduceAgentLivePatchMap(
      { a: { status: { repair_last_error: "stale" } } },
      { subject: "doctor.auto_repair", payload: { agent: "a", phase: "completed" } },
    ).a.status?.repair_last_error || "",
  ).toEqual("");
});

it("shows the same start summary before and after reload", () => {
  expect(
    agentlive.reduceAgentLivePatchMap({}, { actor: "a", kind: "task.completed", payload: { intent: "test" } }).a.status
      ?.last_activity_summary,
  ).toEqual("It finished its work");
  expect(
    agentlive.reduceAgentLivePatchMap({}, { actor: "a", kind: "task.received", payload: { intent: "test" } }).a.status
      ?.last_activity_summary,
  ).toEqual("It started to work: test");
});

it("matches correlation IDs consistently after trimming", () => {
  expect(
    agentactivity.agentActivityEventMatches(
      { correlation_id: "c" },
      "a",
      agentactivity.agentRunCorrelations([{ correlation_id: "c" }]),
    ),
  ).toEqual(true);
  expect(
    agentactivity.agentActivityEventMatches(
      { correlation_id: " c " },
      "a",
      agentactivity.agentRunCorrelations([{ correlation_id: " c " }]),
    ),
  ).toEqual(true);
});

it("attributes operator actions to the affected agent", () => {
  expect(
    agentactivity.agentActivityEventMatches(
      { kind: "info", subject: "agent.repair", payload: { agent: "a" } },
      "a",
      new Set(),
    ),
  ).toEqual(true);
  expect(
    agentactivity.agentActivityEventMatches(
      { kind: "info", subject: "agent.wake", payload: { agent: "a" } },
      "a",
      new Set(),
    ),
  ).toEqual(true);
});

it("attributes incoming scheduled and delegated work before run history loads", () => {
  expect(
    agentactivity.agentActivityEventMatches({ kind: "agent.retry", payload: { agent: "a" } }, "a", new Set()),
  ).toEqual(true);
  expect(
    agentactivity.agentActivityEventMatches({ kind: "subagent.spawned", payload: { agent: "a" } }, "a", new Set()),
  ).toEqual(true);
});

it("counts repair requests sent as info events", () => {
  expect(agentactivity.agentActivityPulse([], [{ kind: "info", subject: "doctor.auto_repair" }]).doctorEvents).toEqual(
    1,
  );
  expect(agentactivity.agentActivityPulse([], [{ kind: "info", subject: "agent.repair" }]).doctorEvents).toEqual(1);
});

it("reports max-cycle lifecycle on a legacy profile", () => {
  expect(rosterpassports.agentLifecycleSummary({ lifecycle: { mode: "cycle", max_cycles: 3 } })).toEqual("cycle 0/3");
  expect(rosterpassports.agentLifecycleSummary({ lifecycle: { mode: "persistent", max_cycles: 3 } })).toEqual(
    "cycle 0/3",
  );
});

it("counts normalized statuses consistently in progress summaries", () => {
  expect(rosterpassports.agentTaskProgressSummary([{ title: "x", status: "done" }])).toEqual(
    "0 cycle / 1 total / 1 done",
  );
  expect(rosterpassports.agentTaskProgressSummary([{ title: "x", status: " Done " }])).toEqual(
    "0 cycle / 1 total / 1 done",
  );
});

it("uses the owner if a managed parent is blank", () => {
  expect(rosterpassports.rosterWakeIssue({ managed: true, parent_agent: "", owner_agent: "a" })).toEqual(
    "managed sub-agent; wake a instead",
  );
  expect(rosterpassports.rosterWakeIssue({ managed: true, parent_agent: " ", owner_agent: "a" })).toEqual(
    "managed sub-agent; wake a instead",
  );
});

it("counts each broadcast only once per normalized recipient", () => {
  expect(rosterpassports.rosterWaitingMailboxCounts([{ id: "1", to: "*" }], ["a"]).a).toEqual(1);
  expect(rosterpassports.rosterWaitingMailboxCounts([{ id: "1", to: "*" }], ["a", "A"]).a).toEqual(1);
});

it("handles direct messages to agents named constructor", () => {
  expect(rosterpassports.rosterWaitingMailboxCounts([{ id: "1", to: "a" }])["a"]).toEqual(1);
  expect(rosterpassports.rosterWaitingMailboxCounts([{ id: "1", to: "constructor" }])["constructor"]).toEqual(1);
});
