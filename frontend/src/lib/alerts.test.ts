import { describe, it, expect } from "vitest";
import {
  classifyAlert,
  isAlert,
  LEVEL_ORDER,
  attentionAlertCount,
  recentAttentionAlerts,
  daemonHalted,
} from "@/lib/alerts";
import type { AgentEvent } from "@/app/events";

function ev(kind: string, payload: any = {}): AgentEvent {
  return { kind, payload } as AgentEvent;
}

describe("classifyAlert", () => {
  it("maps a self-health observer delta with its severity", () => {
    const a = classifyAlert(
      ev("observer.delta", {
        source: "self:health",
        kind: "health_degraded",
        summary: "daemon health healthy → degraded: tool errors 4/12 (33%)",
        hints: { severity: "high" },
      }),
    )!;
    expect(a.level).toBe("warning");
    expect(a.source).toBe("self:health");
    expect(a.title).toContain("degraded");
  });

  it("escalates a critical-severity delta to critical", () => {
    const a = classifyAlert(
      ev("observer.delta", { summary: "x", hints: { severity: "critical" } }),
    )!;
    expect(a.level).toBe("critical");
  });

  it("treats a low/medium delta as info", () => {
    const a = classifyAlert(
      ev("observer.delta", {
        summary: "recovered",
        hints: { severity: "medium" },
      }),
    )!;
    expect(a.level).toBe("info");
  });

  it("maps a briefing, escalating disposition=alert to warning", () => {
    expect(
      classifyAlert(
        ev("briefing.sent", { title: "CI broke", disposition: "alert" }),
      )!.level,
    ).toBe("warning");
    expect(
      classifyAlert(
        ev("briefing.sent", { title: "fyi", disposition: "digest" }),
      )!.level,
    ).toBe("info");
  });

  it("maps run failures with their reason", () => {
    const a = classifyAlert(ev("task.failed", { reason: "max_iters" }))!;
    expect(a.level).toBe("warning");
    expect(a.detail).toBe("max_iters");
  });

  it("maps failed doctor runs without surfacing queued or successful repair noise", () => {
    const a = classifyAlert({
      kind: "info",
      subject: "doctor.auto_repair",
      payload: {
        agent: "builder",
        mode: "degraded",
        phase: "failed",
        error: "provider timeout",
      },
    } as AgentEvent)!;
    expect(a.level).toBe("warning");
    expect(a.title).toBe("doctor run failed");
    expect(a.detail).toBe("builder — provider timeout");
    expect(
      classifyAlert({
        kind: "info",
        subject: "doctor.auto_repair",
        payload: { agent: "builder", mode: "degraded", phase: "completed" },
      } as AgentEvent),
    ).toBeNull();
  });

  it("maps delegated and resolution follow-up failures as doctor alerts", () => {
    expect(
      classifyAlert({
        kind: "info",
        subject: "doctor.auto_repair",
        payload: {
          agent: "builder",
          phase: "delegation_failed",
          reason: "target agent infra-lead is paused",
          root_agent: "builder",
          chain_depth: 1,
          delegate_to: "infra-lead",
        },
      } as AgentEvent),
    ).toMatchObject({
      title: "delegated wake failed",
      detail:
        "builder — target agent infra-lead is paused · root builder · hop 1 · next owner infra-lead",
    });
    expect(
      classifyAlert({
        kind: "info",
        subject: "doctor.auto_repair",
        payload: {
          agent: "builder",
          phase: "resolution_failed",
          reason: "permission denied",
        },
      } as AgentEvent),
    ).toMatchObject({
      title: "resolution follow-up failed",
      detail: "builder — permission denied",
    });
  });

  it("maps forced-chain exhaustion as a doctor warning before another failed hop exists", () => {
    expect(
      classifyAlert({
        kind: "info",
        subject: "doctor.auto_repair",
        payload: {
          agent: "builder",
          mode: "routing_forced_exhausted",
          phase: "routing_force_exhausted_detected",
          reason:
            "owner-forced chain stayed under pressure after repeated generations",
          root_agent: "builder",
          chain_depth: 2,
          target_agent: "lead",
        },
      } as AgentEvent),
    ).toMatchObject({
      level: "warning",
      title: "forced chain exhausted",
      detail:
        "builder — owner-forced chain stayed under pressure after repeated generations · root builder · hop 2 · next owner lead",
    });
  });

  it("maps egress blocks, budget, rate, halt, capability", () => {
    expect(
      classifyAlert(
        ev("netguard.blocked", { ip: "169.254.169.254", reason: "metadata" }),
      )!.level,
    ).toBe("warning");
    expect(classifyAlert(ev("budget.exceeded"))!.level).toBe("critical");
    expect(
      classifyAlert(ev("budget.near_limit", { scope: "agent", agent: "ada", spent_microcents: 1.6e9, ceiling_microcents: 2e9 })),
    ).toMatchObject({ level: "warning", detail: "ada — $1.60 of $2.00 today" });
    expect(
      classifyAlert(ev("rate.limited", { provider: "deepseek" }))!.level,
    ).toBe("warning");
    expect(classifyAlert(ev("halt", { reason: "operator" }))!.level).toBe(
      "critical",
    );
    expect(
      classifyAlert(ev("capability.rejected", { capability: "shell" }))!.level,
    ).toBe("info");
  });

  it("returns null for ordinary stream events", () => {
    expect(classifyAlert(ev("llm.token"))).toBeNull();
    expect(classifyAlert(ev("tool.invoked"))).toBeNull();
    expect(classifyAlert(ev("task.completed"))).toBeNull();
    expect(isAlert(ev("llm.request"))).toBe(false);
    expect(isAlert(ev("task.failed"))).toBe(true);
  });

  it("ranks severity", () => {
    expect(LEVEL_ORDER.critical).toBeGreaterThan(LEVEL_ORDER.warning);
    expect(LEVEL_ORDER.warning).toBeGreaterThan(LEVEL_ORDER.info);
  });
});

describe("attentionAlertCount (M779)", () => {
  it("counts warning/critical alerts and ignores info-level and non-alert events", () => {
    const events: AgentEvent[] = [
      ev("task.failed", { reason: "boom" }), // warning
      ev("budget.exceeded", {}), // critical
      ev("capability.rejected", { capability: "shell" }), // info → not counted
      ev("tool.result", {}), // not an alert
      ev("netguard.blocked", { ip: "1.2.3.4" }), // warning
    ];
    expect(attentionAlertCount(events)).toBe(3);
    expect(attentionAlertCount([])).toBe(0);
  });
});

describe("recentAttentionAlerts (M780)", () => {
  it("returns warning/critical alerts newest-first, deduped, capped, with title+detail", () => {
    const mk = (id: string, kind: string, ts: number, payload: any = {}) => ({
      ...ev(kind, payload),
      id,
      ts_unix_ms: ts,
    });
    const events = [
      {
        ...ev("task.failed", { reason: "boom" }),
        id: "a",
        ts_unix_ms: 30,
        correlation_id: "c-a",
      },
      mk("b", "budget.exceeded", 40),
      mk("a", "task.failed", 30, { reason: "boom" }), // dup id → ignored
      mk("c", "capability.rejected", 50, { capability: "shell" }), // info → excluded
      mk("d", "tool.result", 60), // not an alert
      mk("e", "netguard.blocked", 20, { ip: "1.2.3.4" }),
    ];
    const out = recentAttentionAlerts(events, 5);
    expect(out.map((r) => r.id)).toEqual(["b", "a", "e"]); // ts 40,30,20; info+dup+non-alert dropped
    expect(out[0].title).toBe("budget ceiling exceeded");
    expect(out[1].detail).toBe("boom");
    expect(out[1].correlationId).toBe("c-a"); // correlation threaded for M781
  });

  it("respects the limit", () => {
    const mk = (id: string, ts: number) => ({
      ...ev("task.failed", {}),
      id,
      ts_unix_ms: ts,
    });
    const out = recentAttentionAlerts([mk("a", 1), mk("b", 2), mk("c", 3)], 2);
    expect(out.map((r) => r.id)).toEqual(["c", "b"]);
  });
});

describe("daemonHalted (M913)", () => {
  const at = (kind: string, ts: number) => ({ ...ev(kind), ts_unix_ms: ts });
  it("is true only when the latest halt/resume transition is a halt", () => {
    expect(daemonHalted([])).toBe(false);
    expect(daemonHalted([at("halt", 10)])).toBe(true);
    expect(daemonHalted([at("halt", 10), at("resume", 20)])).toBe(false); // resumed after
    expect(daemonHalted([at("resume", 5), at("halt", 30)])).toBe(true); // halted again
  });
});

describe("attention de-staling (M913)", () => {
  const at = (id: string, kind: string, ts: number, p: any = {}) => ({
    ...ev(kind, p),
    id,
    ts_unix_ms: ts,
  });

  it("drops a halt alert once a later resume cleared it", () => {
    const events = [
      at("h", "halt", 10, { reason: "manual" }),
      at("r", "resume", 20),
    ];
    expect(recentAttentionAlerts(events).map((a) => a.id)).not.toContain("h");
    expect(attentionAlertCount(events)).toBe(0);
  });

  it("keeps a halt that is still in effect (no resume after it)", () => {
    const events = [
      at("h", "halt", 30, { reason: "manual" }),
      at("r", "resume", 10),
    ];
    expect(recentAttentionAlerts(events).map((a) => a.id)).toContain("h");
    expect(attentionAlertCount(events)).toBe(1);
  });

  it("live halted=false overrides an event-derived halt (daemon restarted)", () => {
    // A journal-backfilled halt with no later resume event: a daemon restart
    // clears the kernel flag without journaling a resume, so the live status
    // flag must win over event archaeology.
    const events = [at("h", "halt", 30, { reason: "manual" })];
    expect(recentAttentionAlerts(events, { halted: false }).map((a) => a.id)).not.toContain("h");
    expect(attentionAlertCount(events, { halted: false })).toBe(0);
    // And an explicit true keeps it, matching the derived behavior.
    expect(attentionAlertCount(events, { halted: true })).toBe(1);
  });

  it("ages out alerts older than the recency window when nowMs is given", () => {
    const now = 1_000_000_000_000;
    const fresh = at("fresh", "task.failed", now - 60_000); // 1 min ago
    const stale = at("stale", "task.failed", now - 3 * 24 * 60 * 60 * 1000); // 3 days ago
    const out = recentAttentionAlerts([fresh, stale], { nowMs: now });
    expect(out.map((a) => a.id)).toEqual(["fresh"]);
    expect(attentionAlertCount([fresh, stale], { nowMs: now })).toBe(1);
    // Without nowMs the window is off — both still count (legacy behavior).
    expect(attentionAlertCount([fresh, stale])).toBe(2);
  });
});

// Regression for the id-fallback dedup key. The old
// `const id = e.id || `${e.kind}-${e.seq ?? ""}`` collapsed EVERY id-less,
// seq-less event of a kind onto the single constant `"task.failed-"`, so the
// second distinct row looked like a duplicate of the first and was silently
// dropped — the cockpit strip and the badge both undercounted real, separate
// run failures. Id-less/seq-less events are contract-legal: AgentEvent declares
// id?, seq? and kind? all optional and the SSE handler parses frames verbatim.
describe("attention dedup key — events carrying neither an id nor a seq", () => {
  const runA: AgentEvent = {
    kind: "task.failed",
    subject: "agent:alpha",
    correlation_id: "corr-AAA",
    ts_unix_ms: 100,
    payload: { reason: "provider 500" },
  };
  const runB: AgentEvent = {
    kind: "task.failed",
    subject: "agent:bravo",
    correlation_id: "corr-BBB",
    ts_unix_ms: 200,
    payload: { reason: "tool timeout" },
  };

  it("recentAttentionAlerts keeps both distinct failures", () => {
    const out = recentAttentionAlerts([runA, runB], 10);
    expect(out.map((a) => a.correlationId)).toEqual(["corr-BBB", "corr-AAA"]);
    // RankedAlert.id is a React key (Dashboard/IncidentPage), so two surviving
    // unidentifiable rows must not be handed the same id either.
    expect(new Set(out.map((a) => a.id)).size).toBe(2);
  });

  it("attentionAlertCount counts both distinct failures", () => {
    expect(attentionAlertCount([runA, runB])).toBe(2);
  });

  it("still dedups a genuine repeat and still treats seq 0 as a present identity", () => {
    // The counter-direction pin: a fix that keyed off truthiness (`if (e.id ||
    // e.seq)`) would read seq 0 — the first journaled event — as "no identity"
    // and start re-emitting the same event twice.
    const live: AgentEvent = {
      kind: "task.failed",
      seq: 0,
      correlation_id: "c1",
      ts_unix_ms: 10,
      payload: { reason: "boom" },
    };
    expect(attentionAlertCount([live, { ...live }])).toBe(1);
    expect(recentAttentionAlerts([live, { ...live }], 5)).toHaveLength(1);
  });
});
