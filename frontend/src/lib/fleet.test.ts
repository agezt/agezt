import { describe, it, expect } from "vitest";
import {
  statusKind,
  scheduleAgentSlug,
  scheduleJobTitle,
  rosterTriggers,
  buildFleet,
  filterFleetEntities,
  fleetCensus,
  fleetAgentAuthorityLabel,
  fleetAgentCapabilityLabel,
  fleetAgentHealthOpsSummary,
  fleetAgentLiveOpsSummary,
  fleetAgentRepairOpsSummary,
  fleetEntityCanAct,
  fleetEntityNeedsRepair,
  agentNeedsRepair,
  fleetAgentHierarchyLabel,
  fleetAgentIdentityCardSummary,
  fleetAgentResilienceLabel,
  fleetAgentTaskContractLabel,
  wakeStateDescriptor,
  FLEET_FILTER_LABELS,
  FLEET_KIND_LABEL,
  FLEET_ROSTER_PAGE_SIZE,
  FLEET_ROW_WINDOW,
  FLEET_RUN_LIMIT,
  FLEET_STATE_LABEL,
  type ApiProfile,
  type ApiOrder,
  type ApiSchedule,
  type ApiWorkflow,
  type FleetRun,
} from "@/lib/fleet";

describe("statusKind", () => {
  it("buckets the daemon's run statuses", () => {
    expect(statusKind("running")).toBe("running");
    expect(statusKind("in_progress")).toBe("running");
    expect(statusKind("completed")).toBe("done");
    expect(statusKind("ok")).toBe("done");
    expect(statusKind("failed")).toBe("failed");
    expect(statusKind("cancelled")).toBe("failed");
    expect(statusKind("abandoned")).toBe("other");
    expect(statusKind(undefined)).toBe("other");
  });
});

describe("scheduleAgentSlug", () => {
  it("extracts legacy --agent bindings from old cadence intent text", () => {
    expect(scheduleAgentSlug("run the digest --agent researcher")).toBe("researcher");
    expect(scheduleAgentSlug("--agent=ops-watcher check disks")).toBe("ops-watcher");
    expect(scheduleAgentSlug("plain legacy task")).toBe("");
    expect(scheduleAgentSlug(undefined)).toBe("");
  });
});

const profiles: ApiProfile[] = [
  { slug: "researcher", name: "Researcher", model: "m1", enabled: true },
  { slug: "ops", enabled: true },
  { slug: "idle-bot", enabled: false },
  { slug: "ghost", enabled: true, retired: true },
];
const orders: ApiOrder[] = [
  {
    id: "ord1",
    name: "Nightly digest",
    enabled: true,
    agent: "researcher",
    triggers: [
      { type: "cron", schedule: "0 9 * * *" },
      { type: "event", subject: "task.failed" },
    ],
  },
  // Disabled order must not arm anyone.
  { id: "ord2", enabled: false, agent: "ops", triggers: [{ type: "cron", schedule: "* * * * *" }] },
];
const schedules: ApiSchedule[] = [
  { id: "sch1", intent: "summarize inbox --agent ops", cadence: "daily 09:00", enabled: true, next_run_unix: 1000, fires: 4 },
  { id: "sch2", intent: "noop", agent: "researcher", cadence: "hourly", enabled: true },
  { id: "sch3", intent: "Nightly label", target: "workflow", workflow: "nightly-sync", agent: "ops", model: "gpt-5", cadence: "daily 03:00", enabled: true },
  { id: "sch4", target: "system_task", system_task: "catalog_sync", cadence: "daily 04:00", enabled: true },
  { id: "sch5", target: "tool", tool: "shell", cadence: "hourly", enabled: true },
];
const workflows: ApiWorkflow[] = [
  { id: "wf1", name: "deploy", enabled: true, trigger_kind: "webhook" },
  { id: "wf2", name: "draft", enabled: true, trigger_kind: "manual" },
];
const runs: FleetRun[] = [
  { correlation_id: "r1", status: "running", agent: "ops", started_unix_ms: 500 },
  { correlation_id: "r2", status: "completed", agent: "researcher", started_unix_ms: 300 },
];

describe("rosterTriggers", () => {
  it("folds wake sources, ignoring disabled orders/schedules", () => {
    const res = rosterTriggers("researcher", orders, schedules);
    // ord1 cron + ord1 event + sch2 structured agent cadence
    expect(res.map((t) => t.mode)).toEqual(["cron", "event", "cadence"]);
    expect(res[0].via).toBe("Nightly digest");
    expect(res[2].via).toBe("sch2");

    const ops = rosterTriggers("ops", orders, schedules);
    // ord2 disabled; sch1 legacy fallback + sch3 structured workflow schedule running as ops
    expect(ops.map((t) => t.mode)).toEqual(["cadence", "cadence"]);
    expect(ops[0].via).toBe("sch1");
    expect(ops[1].via).toBe("sch3");
    expect(ops[1].needs).toContain('Runs workflow "nightly-sync"');
  });
});

describe("scheduleJobTitle", () => {
  it("names schedules by typed action before optional label text", () => {
    expect(scheduleJobTitle({ id: "s1", target: "workflow", workflow: "nightly-sync", intent: "Nightly label" })).toBe("Run workflow nightly-sync");
    expect(scheduleJobTitle({ id: "s2", target: "system_task", system_task: "catalog_sync" })).toBe("Run system task catalog_sync");
    expect(scheduleJobTitle({ id: "s3", target: "tool", tool: "shell" })).toBe("Run tool shell");
    expect(scheduleJobTitle({ id: "s4", agent: "ops", intent: "check disks" })).toBe("Wake ops: check disks");
    expect(scheduleJobTitle({ id: "s5", intent: "legacy task" })).toBe("legacy task");
  });
});

describe("roster passport labels", () => {
  it("summarizes identity hierarchy and managed sub-agents", () => {
    expect(fleetAgentHierarchyLabel({ system: true })).toBe("system guardian");
    expect(fleetAgentHierarchyLabel({ kind: "subagent", parent_agent: "lead" })).toBe("sub-agent of lead");
    expect(fleetAgentHierarchyLabel({ direct_callable: false, owner_agent: "owner" })).toBe("sub-agent of owner");
    expect(fleetAgentHierarchyLabel({ owner_agent: "team" })).toBe("direct · owner team");
    expect(fleetAgentHierarchyLabel({})).toBe("direct agent");
  });

  it("summarizes lifecycle, task contract, capability and repair posture", () => {
    expect(
      fleetAgentTaskContractLabel({
        lifecycle: { mode: "cycle", completed_cycles: 2, max_cycles: 5 },
        tasklist: [
          { title: "check inbox", scope: "cycle", status: "doing" },
          { title: "finish report", scope: "total", status: "blocked" },
          { title: "old", scope: "total", status: "retired" },
        ],
      }),
    ).toBe("cycle 2/5 · 1 cycle/1 total · 1 doing · 1 blocked");
    expect(fleetAgentTaskContractLabel({ lifecycle: { mode: "retire_on_complete" }, tasklist: [{ title: "ship", scope: "total", status: "done" }] })).toBe(
      "one-shot · 0 cycle/1 total · 1 done",
    );
    expect(fleetAgentCapabilityLabel({ tool_allow: ["memory", "shell"], tool_deny: ["notify"], trust_ceiling: "L2" })).toBe("allow 2 / deny 1 · L2");
    expect(fleetAgentCapabilityLabel({ trust_ceiling: "L3" })).toBe("trust L3");
    expect(fleetAgentCapabilityLabel({ system: true, tool_deny: ["memory"], trust_ceiling: "L4" })).toBe("system quiet · deny 1 · L4");
    expect(fleetAgentAuthorityLabel({ tool_allow: ["memory", "shell"], trust_ceiling: "L2" })).toBe("high-impact allow: shell · L2");
    expect(fleetAgentAuthorityLabel({ tool_allow: ["memory"], trust_ceiling: "L3" })).toBe("allowlisted 1 · L3");
    expect(fleetAgentAuthorityLabel({ system: true, tool_deny: ["memory"], trust_ceiling: "L4" })).toBe("system-governed high-impact · notify gated · L4");
    expect(fleetAgentAuthorityLabel({ tool_deny: ["shell"], trust_ceiling: "L4" })).toBe("broad minus shell · L4");
    expect(fleetAgentAuthorityLabel({})).toBe("open high-impact tools · L4");
    expect(fleetAgentResilienceLabel({ retry_policy: { max_attempts: 3 }, health_policy: { doctor_agent: "doctor" }, self_repair: { enabled: true, max_attempts: 2 } })).toBe(
      "retry 3x · doctor doctor · self-repair 2x",
    );
  });

  it("builds one stable identity-card summary for fleet cards", () => {
    expect(
      fleetAgentIdentityCardSummary({
        slug: "worker",
        enabled: true,
        kind: "subagent",
        parent_agent: "lead",
        tool_deny: ["shell"],
        lifecycle: { mode: "cycle", completed_cycles: 1, max_cycles: 3 },
        tasklist: [{ title: "check queue", scope: "cycle", status: "doing" }],
        retry_policy: { max_attempts: 3 },
      }, "armed"),
    ).toEqual({
      label: "sub-agent of lead · sleeping until trigger",
      detail: "cycle 1/3 · 1 cycle/0 total · 1 doing · broad minus shell · L4 · retry 3x",
      tone: "good",
    });
    expect(
      fleetAgentIdentityCardSummary({ slug: "ops", enabled: true }, "running", true),
    ).toMatchObject({
      label: "direct agent · awake",
      tone: "accent",
    });
    expect(
      fleetAgentIdentityCardSummary({ slug: "guardian", enabled: false, retired: true, system: true }, "retired"),
    ).toEqual({
      label: "system guardian · graveyard",
      detail: "graveyard · revive/remove",
      tone: "muted",
    });
    expect(
      fleetAgentIdentityCardSummary({ slug: "guardian", enabled: true, system: true, tool_deny: ["memory"] }, "armed"),
    ).toEqual({
      label: "system guardian · sleeping until trigger",
      detail: "persistent · no tasks · system-governed high-impact · notify gated · L4 · manual recovery",
      tone: "good",
    });
    expect(fleetAgentIdentityCardSummary({ slug: "open", enabled: true }).tone).toBe("warn");
  });
});

describe("buildFleet", () => {
  const fleet = buildFleet(profiles, orders, schedules, workflows, runs, { running: true, cadence_sec: 60 });
  const byKey = (k: string) => fleet.find((e) => e.key === k)!;

  it("carries the System guardian flag onto roster entities", () => {
    const f = buildFleet(
      [
        { slug: "guardian-health", enabled: true, system: true, kind: "system" },
        { slug: "worker", enabled: true, kind: "subagent", managed: true },
        { slug: "owned-worker", enabled: true, direct_callable: false, owner_agent: "lead" },
        { slug: "plain", enabled: true, kind: "custom" },
      ],
      [],
      [],
      [],
      [],
    );
    expect(f.find((e) => e.slug === "guardian-health")!.system).toBe(true);
    expect(f.find((e) => e.slug === "guardian-health")!.agentClass).toBe("system");
    expect(f.find((e) => e.slug === "worker")!.agentClass).toBe("subagent");
    expect(f.find((e) => e.slug === "owned-worker")!.agentClass).toBe("subagent");
    expect(f.find((e) => e.slug === "plain")!.agentClass).toBe("custom");
    expect(f.find((e) => e.slug === "plain")!.system).toBeFalsy();
  });

  it("includes every archetype + the three system engines", () => {
    expect(fleet.filter((e) => e.kind === "roster")).toHaveLength(4); // retired kept
    expect(fleet.filter((e) => e.kind === "standing")).toHaveLength(2);
    expect(fleet.filter((e) => e.kind === "schedule")).toHaveLength(5);
    expect(fleet.filter((e) => e.kind === "workflow")).toHaveLength(2);
    expect(fleet.filter((e) => e.kind === "system").map((e) => e.slug).sort()).toEqual(["overseer", "pulse", "reaper"]);
  });

  it("labels Pulse cadence from the daemon's cadence_ms", () => {
    const f = buildFleet([], [], [], [], [], { running: true, cadence_ms: 60000 });
    const pulse = f.find((e) => e.key === "system:pulse")!;
    expect(pulse.triggers[0].label).toBe("every 60s");
    expect(pulse.running).toBe(true);
  });

  it("derives roster state + triggers", () => {
    const ops = byKey("roster:ops");
    expect(ops.running).toBe(true);
    expect(ops.state).toBe("running");
    expect(ops.triggers.map((t) => t.via)).toEqual(["sch1", "sch3"]);

    const res = byKey("roster:researcher");
    expect(res.running).toBe(false);
    expect(res.state).toBe("armed");
    expect(res.lastRunMs).toBe(300);
    expect(res.triggers.map((t) => t.mode)).toEqual(["cron", "event", "cadence"]);

    // No wake sources ⇒ a single "delegation" trigger explaining how to run it.
    const idle = byKey("roster:idle-bot");
    expect(idle.state).toBe("paused");
    expect(idle.triggers).toHaveLength(1);
    expect(idle.triggers[0].mode).toBe("delegation");

    const ghost = byKey("roster:ghost");
    expect(ghost.state).toBe("retired");
    expect(ghost.triggers).toHaveLength(0);
  });

  it("derives workflow + schedule triggers", () => {
    expect(byKey("workflow:wf1").triggers[0].mode).toBe("webhook");
    expect(byKey("workflow:wf2").triggers[0].mode).toBe("manual");
    expect(byKey("workflow:wf2").state).toBe("manual");

    const sc = byKey("schedule:sch1");
    expect(sc.triggers[0].mode).toBe("cadence");
    expect(sc.nextRunMs).toBe(1_000_000); // unix → ms
    expect(sc.fires).toBe(4);
    expect(byKey("schedule:sch3").name).toBe("Run workflow nightly-sync");
    expect(byKey("schedule:sch3").description).toContain("label: Nightly label");
    expect(byKey("schedule:sch3").description).toContain("as ops");
    expect(byKey("schedule:sch3").description).toContain("model: gpt-5");
    expect(byKey("schedule:sch3").triggers[0].needs).toContain('Runs workflow "nightly-sync"');
    expect(byKey("schedule:sch4").name).toBe("Run system task catalog_sync");
    expect(byKey("schedule:sch4").triggers[0].needs).toContain('Runs system task "catalog_sync"');
    expect(byKey("schedule:sch5").name).toBe("Run tool shell");
    expect(byKey("schedule:sch5").triggers[0].needs).toContain('Runs tool "shell"');
    expect(byKey("schedule:sch2").state).toBe("armed");
  });

  it("sorts running first, then armed, then by kind", () => {
    // ops is the only running entity (besides system overseer) → near the front.
    const firstRoster = fleet.find((e) => e.kind === "roster")!;
    expect(firstRoster.key).toBe("roster:ops");
  });
});

describe("fleetCensus", () => {
  it("tallies by kind + running/armed", () => {
    const fleet = buildFleet(profiles, orders, schedules, workflows, runs, { running: true, cadence_sec: 60 });
    const c = fleetCensus(fleet);
    expect(c.roster).toBe(4);
    expect(c.standing).toBe(2);
    expect(c.schedule).toBe(5);
    expect(c.workflow).toBe(2);
    expect(c.system).toBe(3);
    expect(c.total).toBe(16);
    expect(c.running).toBeGreaterThanOrEqual(2); // ops run + overseer
    expect(c.graveyard).toBe(1);
    expect(c.directAgents).toBe(4);
    expect(c.subagents).toBe(0);
    expect(c.repair).toBe(0);
  });
});

describe("filterFleetEntities", () => {
  it("makes the graveyard a first-class fleet filter", () => {
    const fleet = buildFleet(profiles, orders, schedules, workflows, runs, { running: true, cadence_sec: 60 });
    expect(filterFleetEntities(fleet, "graveyard").map((e) => e.slug)).toEqual(["ghost"]);
    expect(filterFleetEntities(fleet, "graveyard", "gho").map((e) => e.slug)).toEqual(["ghost"]);
    expect(filterFleetEntities(fleet, "graveyard", "research").map((e) => e.slug)).toEqual([]);
  });

  it("separates direct roster agents from managed sub-agents", () => {
    const fleet = buildFleet(
      [
        { slug: "lead", enabled: true },
        { slug: "worker", enabled: true, kind: "subagent", parent_agent: "lead" },
        { slug: "owned-worker", enabled: true, direct_callable: false, owner_agent: "lead" },
        { slug: "guardian", enabled: true, system: true, kind: "system" },
      ],
      [],
      [],
      [],
      [],
    );
    expect(filterFleetEntities(fleet, "direct").map((e) => e.slug)).toEqual(["lead"]);
    expect(filterFleetEntities(fleet, "subagents").map((e) => e.slug).sort()).toEqual(["owned-worker", "worker"]);
  });

  it("surfaces agents that need repair or have repair work in flight", () => {
    const fleet = buildFleet(
      [
        { slug: "healthy", enabled: true, status: { health_state: "healthy", repair_state: "idle" } },
        { slug: "broken", enabled: true, status: { health_state: "degraded", repair_state: "idle" } },
        { slug: "queued", enabled: true, status: { health_state: "healthy", repair_state: "queued", repair_inflight: 1 } },
        { slug: "retrying", enabled: true, status: { health_state: "healthy", repair_state: "idle", retry_count: 2 } },
      ],
      [],
      [],
      [],
      [],
    );
    expect(fleet.filter(fleetEntityNeedsRepair).map((e) => e.slug).sort()).toEqual(["broken", "queued", "retrying"]);
    expect(filterFleetEntities(fleet, "repair").map((e) => e.slug).sort()).toEqual(["broken", "queued", "retrying"]);
    expect(fleetCensus(fleet).repair).toBe(3);
  });
});

describe("agentNeedsRepair", () => {
  it("holds every repair and health state the daemon can report", () => {
    // The ONE home of the rule: the roster filter and the fleet catalogue both
    // read it, so every branch is named here once and nowhere else.
    expect(agentNeedsRepair({})).toBe(false);
    expect(agentNeedsRepair({ status: {} })).toBe(false);
    expect(agentNeedsRepair({ status: { health_state: "healthy", repair_state: "idle", repair_inflight: 0, retry_count: 0 } })).toBe(false);
    expect(agentNeedsRepair({ status: { repair_inflight: 1 } })).toBe(true);
    expect(agentNeedsRepair({ status: { retry_count: 1 } })).toBe(true);
    expect(agentNeedsRepair({ status: { repair_state: "queued" } })).toBe(true);
    expect(agentNeedsRepair({ status: { repair_state: "failed" } })).toBe(true);
    expect(agentNeedsRepair({ status: { repair_state: "attempts_exhausted" } })).toBe(true);
    expect(agentNeedsRepair({ status: { health_state: "degraded" } })).toBe(true);
    expect(agentNeedsRepair({ status: { health_state: "misconfigured" } })).toBe(true);
    expect(agentNeedsRepair({ status: { health_state: "unstable" } })).toBe(true);
    expect(agentNeedsRepair({ status: { health_state: "force_failed" } })).toBe(true);
    expect(agentNeedsRepair({ status: { health_state: "force_exhausted" } })).toBe(true);
    // A state the rule does not name is not repair.
    expect(agentNeedsRepair({ status: { health_state: "stale", repair_state: "idle" } })).toBe(false);
    expect(agentNeedsRepair({ status: { health_state: "stabilizing", repair_state: "completed" } })).toBe(false);
    expect(agentNeedsRepair({ status: { health_state: "retired" } })).toBe(false);
    // The daemon's casing is not the browser's contract: the states are
    // compared case-insensitively.
    expect(agentNeedsRepair({ status: { health_state: "DEGRADED" } })).toBe(true);
    expect(agentNeedsRepair({ status: { repair_state: "QUEUED" } })).toBe(true);
  });

  it("reads a roster entity's own status row, and only a roster entity", () => {
    const fleet = buildFleet([{ slug: "ops", enabled: true, status: { health_state: "degraded" } }], [], [], [], []);
    const roster = fleet.find((e) => e.kind === "roster")!;
    expect(fleetEntityNeedsRepair(roster)).toBe(true);
    expect(fleetEntityNeedsRepair({ ...roster, kind: "standing" })).toBe(false);
  });
});

// The three passports and the wake-state descriptor moved here with their rules
// (V2-3e-5). They were tested in `features/agents/components/Fleet.test.tsx`,
// against the copy that lived in the surface; the surface's copy is gone, so the
// tests follow the rule to its one home.

describe("wakeStateDescriptor", () => {
  it("spells out live, sleeping, manual, paused, and retired states", () => {
    expect(
      wakeStateDescriptor(
        { kind: "roster", state: "running", running: true },
        { mode: "cadence", label: "daily 03:00" },
      ),
    ).toMatchObject({ label: "awake now", detail: "cadence: daily 03:00", mode: "running" });

    expect(
      wakeStateDescriptor(
        { kind: "roster", state: "armed", running: false },
        { mode: "cron", label: "0 9 * * *" },
      ),
    ).toMatchObject({ label: "sleeping until trigger", mode: "armed" });

    expect(wakeStateDescriptor({ kind: "roster", state: "manual", running: false })).toMatchObject({
      label: "sleeping",
      detail: "manual / delegated",
      mode: "manual",
    });

    // The same state on an entity that is NOT an identity is not a sleeping
    // agent: a schedule, an order or a workflow in this state is run by hand,
    // and the band has to say so rather than borrow the identity's word.
    expect(wakeStateDescriptor({ kind: "schedule", state: "manual", running: false })).toMatchObject({
      label: "manual",
      detail: "manual / delegated",
      mode: "manual",
    });

    // The band never merely restates the header pill: a paused card said
    // "paused" under a PAUSED pill. It now says what is disabled, and what the
    // wake WOULD have been.
    expect(wakeStateDescriptor({ kind: "workflow", state: "paused", running: false })).toMatchObject({
      label: "wake disabled",
      detail: "paused by operator",
      mode: "paused",
    });
    expect(
      wakeStateDescriptor({ kind: "standing", state: "armed", running: false }, { mode: "event", label: "budget.exceeded" }),
    ).toMatchObject({ label: "waiting for trigger", detail: "event: budget.exceeded", mode: "armed" });

    expect(wakeStateDescriptor({ kind: "roster", state: "retired", running: false, retired: true })).toMatchObject({
      label: "graveyard",
      detail: "retired identity",
      mode: "retired",
    });

    // The retired FLAG is enough on its own: an identity the daemon marked
    // retired is in the graveyard whatever its state field happens to say.
    expect(wakeStateDescriptor({ kind: "roster", state: "armed", running: false, retired: true })).toMatchObject({
      label: "graveyard",
      mode: "retired",
    });

    // A paused entity says what it WOULD have woken on, when there is a trigger
    // to name — "paused by operator" is only true when there is nothing to say.
    expect(
      wakeStateDescriptor({ kind: "roster", state: "paused", running: false }, { mode: "cron", label: "0 9 * * *" }),
    ).toMatchObject({ label: "wake disabled", detail: "would wake on cron: 0 9 * * *", mode: "paused" });

    // A running automation is not an identity that is "awake now": it is a thing
    // that is running, and the band says so. Both carry the live tone.
    expect(wakeStateDescriptor({ kind: "workflow", state: "running", running: true })).toMatchObject({
      label: "running now",
      detail: "live execution",
      tone: "live",
      mode: "running",
    });
    expect(wakeStateDescriptor({ kind: "roster", state: "running", running: true })).toMatchObject({
      label: "awake now",
      tone: "live",
    });

    // A manual identity that still has a trigger names it: "manual / delegated"
    // is what the band says when there is no trigger to name.
    expect(
      wakeStateDescriptor(
        { kind: "roster", state: "manual", running: false },
        { mode: "delegation", label: "researcher" },
      ),
    ).toMatchObject({ label: "sleeping", detail: "delegation: researcher", mode: "manual" });
  });
});

describe("fleetAgentRepairOpsSummary", () => {
  it("prioritizes live repair state and falls back to guarded/manual policy", () => {
    expect(fleetAgentRepairOpsSummary({ retired: true }, null)).toEqual({
      value: "graveyard",
      detail: "repair blocked until revived",
      tone: "muted",
    });
    expect(fleetAgentRepairOpsSummary({}, null)).toEqual({
      value: "manual repair",
      detail: "no retry, doctor, or self-repair policy configured",
      tone: "warn",
    });
    expect(fleetAgentRepairOpsSummary({
      retry_policy: { max_attempts: 3 },
      health_policy: { doctor_agent: "doctor" },
      self_repair: { enabled: true, max_attempts: 2, escalate_to: "lead" },
    }, null)).toEqual({
      value: "repair guarded",
      detail: "retry 3x · doctor doctor · self-repair 2x · escalate lead",
      tone: "good",
    });
    expect(fleetAgentRepairOpsSummary({}, {
      repairInflight: 1,
      repairText: "doctor 1",
      repairKindText: "doctor",
      repairDetail: "attempt 1/2",
      repairTone: "accent",
    } as any)).toEqual({
      value: "doctor 1",
      detail: "doctor · attempt 1/2",
      tone: "accent",
    });
    expect(fleetAgentRepairOpsSummary({}, {
      repairText: "repair exhausted",
      repairKindText: "repair",
      repairDetail: "attempt 2/2",
      repairIncidentDetail: "root lead",
      repairTone: "bad",
    } as any)).toEqual({
      value: "repair exhausted",
      detail: "repair · attempt 2/2 · root lead",
      tone: "bad",
    });

    // A repair in flight with nothing else to say is still a repair in flight:
    // the count becomes the value, and the tone is the accent. Without the
    // branch this reads as a profile with no repair policy at all.
    expect(fleetAgentRepairOpsSummary({}, { repairInflight: 2 } as any)).toEqual({
      value: "repair 2",
      detail: "repair",
      tone: "accent",
    });

    // Whole-run retry pressure outranks the configured policy, and it is bad.
    expect(fleetAgentRepairOpsSummary({ retry_policy: { max_attempts: 3 } }, {
      retryText: "retry 2/3",
      retryDetail: "whole-run retry pressure is active",
    } as any)).toEqual({
      value: "retry 2/3",
      detail: "whole-run retry pressure is active",
      tone: "bad",
    });
  });
});

describe("fleetAgentLiveOpsSummary", () => {
  it("combines awake/sleep state, health, repair, and next wake into one live ops passport", () => {
    expect(
      fleetAgentLiveOpsSummary(
        { kind: "roster", state: "running", running: true, nextRunMs: 0 },
        {
          activePhase: "using tool",
          liveText: "running 1",
          liveDetail: "shell",
          activeModel: "gpt-5",
          activeTool: "shell",
        } as any,
        { mode: "cadence", label: "hourly" },
        { value: "repair guarded", detail: "retry 3x", tone: "good" },
      ),
    ).toMatchObject({
      value: "awake · using tool",
      tone: "accent",
    });

    expect(
      fleetAgentLiveOpsSummary(
        { kind: "roster", state: "armed", running: false, nextRunMs: Date.UTC(2026, 0, 1, 12, 0, 0) },
        null,
        { mode: "cron", label: "0 * * * *" },
        { value: "manual repair", detail: "no policy", tone: "warn" },
      ),
    ).toMatchObject({
      value: "sleeping · armed",
      tone: "warn",
    });

    expect(
      fleetAgentLiveOpsSummary(
        { kind: "roster", state: "retired", running: false, retired: true },
        null,
        undefined,
        null,
      ),
    ).toEqual({
      value: "graveyard · asleep",
      detail: "retired identity · retired identity is inspectable but asleep",
      tone: "muted",
    });

    // A broken identity must not read as calm just because it happens to be
    // asleep: a bad health OR a bad repair outranks the sleep state in the tone.
    expect(
      fleetAgentLiveOpsSummary(
        { kind: "roster", state: "armed", running: false, nextRunMs: 0 },
        { healthText: "degraded", healthTone: "bad" } as any,
        { mode: "cron", label: "0 * * * *" },
        { value: "manual repair", detail: "no policy", tone: "warn" },
      ),
    ).toMatchObject({ value: "sleeping · armed", tone: "bad" });

    expect(
      fleetAgentLiveOpsSummary(
        { kind: "roster", state: "armed", running: false, nextRunMs: 0 },
        null,
        { mode: "cron", label: "0 * * * *" },
        { value: "repair in flight", detail: "doctor 1", tone: "bad" },
      ),
    ).toMatchObject({ value: "sleeping · armed", tone: "bad" });

    // The next wake is part of the passport: the entity's own next run, or the
    // runtime's next wake when the daemon knows one the row does not carry.
    const withNextRun = fleetAgentLiveOpsSummary(
      { kind: "roster", state: "armed", running: false, nextRunMs: Date.UTC(2026, 0, 1, 12, 0, 0) },
      null,
      { mode: "cron", label: "0 * * * *" },
      null,
    );
    expect(withNextRun.detail).toContain("next ");

    const withRuntimeWake = fleetAgentLiveOpsSummary(
      { kind: "roster", state: "armed", running: false, nextRunMs: 0 },
      { nextWakeMs: Date.UTC(2026, 0, 1, 12, 0, 0) } as any,
      { mode: "cron", label: "0 * * * *" },
      null,
    );
    expect(withRuntimeWake.detail).toContain("next ");
  });
});

// The four rules and three tables the V2 Directory row and the legacy card both
// read (V2-3e-5) were never asserted directly before the move: the surface's
// copy was only exercised through a render. A rule that TWO surfaces read is a
// rule whose words need a witness of their own — otherwise the second surface
// is free to drift from the first one silently.

describe("the Directory's own rules", () => {
  it("offers the quick actions to a live roster identity and to nothing else", () => {
    expect(fleetEntityCanAct({ kind: "roster", retired: false })).toBe(true);
    expect(fleetEntityCanAct({ kind: "roster" })).toBe(true);
    // A retired identity has nothing to wake.
    expect(fleetEntityCanAct({ kind: "roster", retired: true })).toBe(false);
    // Every other archetype is managed on its own page.
    for (const kind of ["standing", "schedule", "workflow", "system"] as const) {
      expect(fleetEntityCanAct({ kind, retired: false })).toBe(false);
    }
  });

  it("names every archetype and every resting state", () => {
    expect(FLEET_KIND_LABEL).toEqual({
      roster: "Roster agent",
      standing: "Standing order",
      schedule: "Schedule",
      workflow: "Workflow",
      system: "System engine",
    });
    expect(FLEET_STATE_LABEL).toEqual({
      running: "running",
      armed: "armed",
      manual: "manual",
      paused: "paused",
      retired: "retired",
    });
  });

  it("offers the filter buckets in the order the row draws them", () => {
    expect(FLEET_FILTER_LABELS.map((f) => f.id)).toEqual([
      "all",
      "guardians",
      "direct",
      "subagents",
      "repair",
      "graveyard",
      "roster",
      "standing",
      "schedule",
      "workflow",
      "system",
      "running",
    ]);
    expect(FLEET_FILTER_LABELS.map((f) => f.label)).toEqual([
      "All",
      "Guardians",
      "Direct",
      "Sub-agents",
      "Repair",
      "Inactive",
      "Roster",
      "Standing",
      "Schedules",
      "Workflows",
      "System",
      "Running",
    ]);
  });

  it("keeps the three windows the census, the table and the roster page read", () => {
    // The runs window is a window, not the journal: the census only needs "is it
    // running now" and "when did this agent last start".
    expect(FLEET_RUN_LIMIT).toBe(300);
    expect(FLEET_ROW_WINDOW).toBe(60);
    expect(FLEET_ROSTER_PAGE_SIZE).toBe(100);
  });
});

describe("fleetAgentHealthOpsSummary", () => {
  it("says what the daemon last reported, and never invents pressure", () => {
    expect(fleetAgentHealthOpsSummary({ running: false, state: "retired", retired: true }, null)).toEqual({
      value: "graveyard",
      detail: "retired identity is inspectable but asleep",
      tone: "muted",
    });
    expect(fleetAgentHealthOpsSummary({ running: true, state: "running" }, null)).toEqual({
      value: "awake",
      detail: "live execution",
      tone: "accent",
    });
    // A running identity's health is what the daemon says it is doing, not a
    // generic "live execution" — the phase and the detail are both the daemon's.
    expect(
      fleetAgentHealthOpsSummary({ running: true, state: "running" }, {
        activePhase: "using tool",
        liveDetail: "shell",
      } as any),
    ).toEqual({ value: "using tool", detail: "shell", tone: "accent" });
    expect(
      fleetAgentHealthOpsSummary({ running: false, state: "armed" }, {
        healthText: "degraded",
        healthTone: "bad",
        configIssues: ["bad model"],
      } as any),
    ).toEqual({ value: "degraded", detail: "bad model", tone: "bad" });
    expect(fleetAgentHealthOpsSummary({ running: false, state: "paused" }, null)).toEqual({
      value: "paused",
      detail: "wake disabled",
      tone: "warn",
    });
    // No status row at all is not a health problem: it is the absence of one.
    expect(fleetAgentHealthOpsSummary({ running: false, state: "manual" }, null)).toEqual({
      value: "nominal",
      detail: "no health pressure reported",
      tone: "good",
    });
  });
});
