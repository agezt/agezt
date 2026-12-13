// The AgentDetail surface's lifecycle rules — the removal cascade preset, the
// retire/revive/remove sentences, the decision ledger and the retry/repair
// summaries.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7a moves `features/agents/components/agentdetail/lifecycle.tsx` WHOLE to
// `lib/agentdetaillifecycle.ts`, and the six pure witnesses that pinned it moved
// with it, bodies unchanged: a moved test that was also rewritten would prove
// nothing about the move.
//
// WHAT WAS WRITTEN HERE
//
// The witnesses below the six are NEW. The first mutation run asked the gates
// about every rule this file carries, and eight of them came back ESCAPED — the
// rule was written down and nothing held it. Each witness below is the one that
// makes its mutation fail, and each is named after the rule it holds so the
// harness can tell a catch from a crash.
import { describe, expect, it } from "vitest";
import {
  agentDetailRemovalCascadePreset,
  agentLifecycleActionResultSummary,
  agentLifecycleDecisionLedger,
  agentLifecycleDetail,
  agentLifecycleInterventionSummary,
  agentRepairCommandSummary,
  agentRepairDecisionSummary,
  agentRepairOperationsSummary,
  agentRetryPolicyDetail,
  agentScheduleBindingTitle,
} from "@/lib/agentdetaillifecycle";

describe("agentRetryPolicyDetail", () => {
  it("spells out attempts, backoff, delay, and retry reasons", () => {
    expect(agentRetryPolicyDetail({ retry_policy: { max_attempts: 3, backoff: "exponential", base_delay_sec: 30, max_delay_sec: 300, retry_on: ["error", "timeout"] } })).toBe(
      "up to 3 attempts · backoff exponential · delay 30s..300s · retry on error, timeout",
    );
    expect(agentRetryPolicyDetail({ retry_policy: { max_attempts: 1 } })).toBe("single attempt; no run-level retry");
    expect(agentRetryPolicyDetail({})).toBe("single attempt; no run-level retry");
  });

  it("summarizes repair command policy, latest event, and cooldown", () => {
    expect(agentRepairCommandSummary({
      retry_policy: { max_attempts: 3, backoff: "linear" },
      health_policy: { doctor_agent: "guardian-doctor" },
      self_repair: { enabled: true, max_attempts: 2, escalate_to: "lead" },
    }, {
      cooldown_sec: 60,
      latest: { phase: "failed", mode: "degraded", error: "tool denied" },
    })).toEqual({
      contract: "up to 3 attempts · backoff linear · no delay · retry on error, timeout · doctor guardian-doctor · self-repair on 2x · escalate lead",
      latest: "failed · doctor · tool denied",
      cooldown: "cooldown 60s",
    });
    expect(agentRepairCommandSummary({}, null).latest).toBe("no repair events yet");
  });
});

describe("agentScheduleBindingTitle", () => {
  it("distinguishes agent wake schedules from workflow/tool schedules running as an agent", () => {
    expect(agentScheduleBindingTitle({ intent: "check disks" }, "ops")).toBe("wakes ops: check disks");
    expect(agentScheduleBindingTitle({ target: "workflow", workflow: "nightly-sync" }, "ops")).toBe("runs workflow nightly-sync as ops");
    expect(agentScheduleBindingTitle({ target: "tool", tool: "shell" }, "ops")).toBe("invokes tool shell as ops");
  });
});

describe("agentRepairOperationsSummary", () => {
  it("summarizes retry, doctor, self-repair, latest repair, and cooldown", () => {
    expect(
      agentRepairOperationsSummary(
        {
          retry_policy: { max_attempts: 3 },
          health_policy: { doctor_agent: "guardian-doctor" },
          self_repair: { enabled: true, max_attempts: 2, escalate_to: "lead" },
        },
        {
          cooldown_sec: 90,
          inflight_count: 0,
          latest: {
            phase: "failed",
            mode: "degraded",
            error: "tool denied",
            self_repair_attempt: 2,
            self_repair_max_attempts: 3,
            incident_id: "inc-child-123456789",
            root_incident_id: "inc-root-123456789",
            root_agent: "builder",
            chain_depth: 1,
          },
        },
      ),
    ).toEqual({
      label: "repair failing",
      detail: "up to 3 attempts · backoff none · no delay · retry on error, timeout · doctor guardian-doctor · self-repair on 2x · escalate lead · latest failed · doctor · tool denied · attempt 2/3 · root builder · hop 1 · incident inc-child-12345678 · cooldown 90s",
      tone: "bad",
    });
    expect(agentRepairOperationsSummary({}, null)).toEqual({
      label: "manual repair",
      detail: "single attempt; no run-level retry · no doctor · self-repair off",
      tone: "muted",
    });
  });

  it("says a repair is in flight while one is queued", () => {
    // Nothing is in flight yet, but the daemon has queued a repair: the operator
    // is waiting on it, so the panel must not read as "manual repair".
    expect(
      agentRepairOperationsSummary({}, { inflight_count: 0, latest: { phase: "queued" } }),
    ).toMatchObject({ label: "repair in flight", tone: "warn" });
    expect(
      agentRepairOperationsSummary({}, { inflight_count: 1, latest: { phase: "running" } }),
    ).toMatchObject({ label: "repair in flight", tone: "warn" });
  });
});

describe("agentRepairDecisionSummary", () => {
  it("summarizes backend repair contract and next action", () => {
    const decision = agentRepairDecisionSummary({
      contract: {
        retry_attempts: 3,
        retry_backoff: "exponential",
        retry_on: ["error", "timeout"],
        doctor_agent: "guardian-doctor",
        failure_threshold: 2,
        self_repair_enabled: true,
        self_repair_attempts: 2,
        escalate_to: "lead",
        cooldown_sec: 1800,
        authority_boundary: "agent identity owns repair",
      },
      next_action: {
        action: "wait_inflight",
        label: "repair in flight",
        detail: "doctor/self-repair run is already queued",
        tone: "accent",
        fingerprint: "fp-2",
        phase: "queued",
      },
    });
    expect(decision.label).toBe("repair in flight");
    expect(decision.tone).toBe("accent");
    expect(decision.detail).toContain("doctor/self-repair run is already queued");
    expect(decision.detail).toContain("retry 3x exponential");
    expect(decision.detail).toContain("signals error, timeout");
    expect(decision.detail).toContain("doctor guardian-doctor");
    expect(decision.detail).toContain("self-repair 2x");
    expect(decision.detail).toContain("agent identity owns repair");
  });

  it("falls back when repair status is still loading", () => {
    expect(agentRepairDecisionSummary(null)).toEqual({
      label: "decision loading",
      detail: "repair status has not arrived yet",
      tone: "muted",
    });
  });

  it("falls back to the daemon's own action name", () => {
    // A next_action the daemon sent without a label is still an answer; reading
    // it as "manual repair" would tell the operator nothing happened.
    expect(agentRepairDecisionSummary({ next_action: { action: "escalate_owner" } }).label).toBe(
      "escalate_owner",
    );
    expect(agentRepairDecisionSummary({ next_action: { action: "cooldown", label: "waiting" } }).label).toBe(
      "waiting",
    );
    expect(agentRepairDecisionSummary({}).label).toBe("manual repair");
  });
});

describe("agentDetailRemovalCascadePreset", () => {
  it("hands the caller's mode to the Roster's own cascade preset", () => {
    // The literal `workspace: false` in front of the spread is OVERWRITTEN by
    // the spread, because `agentRemovalCascadePreset` always answers `workspace`.
    // So this wrapper does not default the workspace off — it relays the mode,
    // and that is what is pinned here. The dead literal is filed, not removed:
    // this slice moves the rule, it does not change what it does.
    expect(agentDetailRemovalCascadePreset("clean_all")).toEqual({
      standing: true,
      schedules: true,
      memory: true,
      authored_memory: true,
      skills: true,
      config: true,
      workspace: true,
      subagents: true,
    });
    expect(agentDetailRemovalCascadePreset("keep_all")).toEqual({
      standing: false,
      schedules: false,
      memory: false,
      authored_memory: false,
      skills: false,
      config: false,
      workspace: false,
      subagents: false,
    });
  });
});

describe("agentLifecycleActionResultSummary", () => {
  it("says a removal the daemon refused as if it did not happen", () => {
    expect(agentLifecycleActionResultSummary("remove", "ops", { removed: false })).toEqual({
      label: "ops not removed",
      detail: "identity deletion was not applied",
      tone: "warn",
    });
  });
});

describe("agentLifecycleInterventionSummary", () => {
  it("marks a graveyard identity whose removal is blocked", () => {
    const blocked = { cleanupPlan: [], keepPlan: [], blockedBySubagents: true };
    const clear = { cleanupPlan: [], keepPlan: [], blockedBySubagents: false };
    expect(agentLifecycleInterventionSummary({ retired: true }, blocked).tone).toBe("bad");
    expect(agentLifecycleInterventionSummary({ retired: true, system: true }, blocked).tone).toBe("muted");
    expect(agentLifecycleInterventionSummary({ retired: true }, clear).tone).toBe("warn");
  });
});

describe("agentLifecycleDecisionLedger", () => {
  const plan = { cleanupPlan: [], keepPlan: [], blockedBySubagents: false };

  it("reads the identity's state in the ledger's first row", () => {
    expect(agentLifecycleDecisionLedger({ retired: true }, plan)[0].tone).toBe("muted");
    expect(agentLifecycleDecisionLedger({ system: true }, plan)[0].tone).toBe("warn");
    expect(agentLifecycleDecisionLedger({}, plan)[0].tone).toBe("good");
  });

  it("says an identity with no durable tasks has none", () => {
    expect(agentLifecycleDecisionLedger({}, plan)[1]).toEqual({
      label: "tasks",
      value: "no durable tasks",
      detail: "cycle tasks repeat on wake; total tasks persist until done, blocked, retired, or identity removal",
      tone: "muted",
    });
  });
});

describe("agentLifecycleDetail", () => {
  it("reads a persistent agent with a cap as a cycling one", () => {
    expect(
      agentLifecycleDetail({ slug: "ops", lifecycle: { mode: "persistent", max_cycles: 5, completed_cycles: 2 } }),
    ).toBe("2/5 cycles complete; retires at max cycles");
    expect(agentLifecycleDetail({ slug: "ops", lifecycle: { mode: "persistent" } })).toBe(
      "stays alive after successful runs",
    );
  });
});
