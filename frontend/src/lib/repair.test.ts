import { describe, expect, it } from "vitest";
import { repairState, repairStep } from "@/lib/repair";

const name = (slug: string) => slug[0].toUpperCase() + slug.slice(1);
const step = (seq: number, phase: string, over: Record<string, unknown> = {}) =>
  ({ seq, ts_unix_ms: seq, title: "a doctor action ran", subject: "doctor.auto_repair", phase, agent: "builder", ...over }) as Parameters<typeof repairStep>[0];
const label = (...steps: ReturnType<typeof step>[]) => repairState(steps).label;

describe("repairStep", () => {
  // Every phase the daemon writes (kernel/app/autonomy/meta.go).
  const DOCTOR = [
    "routing_forced_failed_detected", "routing_force_exhausted_detected", "routing_unstable_detected", "attempts_exhausted",
    "queued", "completed", "failed", "routing_rollback_queued", "routing_rollback_completed", "routing_rollback_failed",
    "escalation_woke", "escalation_answered", "escalation_skipped", "escalation_failed", "resolution_applied",
    "resolution_failed", "delegation_queued", "delegation_woke", "delegation_failed",
  ];

  it("has its own sentence for every phase, naming the agent", () => {
    const said = DOCTOR.map((phase) => repairStep(step(1, phase), name));
    for (const subject of ["agent.repair", "agent.wake", "agent.resolve"])
      for (const phase of ["requested", "completed", "failed"]) said.push(repairStep(step(1, phase, { subject }), name));
    for (const s of said) expect(s).toContain("Builder");
    expect(new Set(said).size).toBe(said.length);
  });

  it("tells a run of a doctor, other models and settings apart", () => {
    const of = (mode: string) => repairStep(step(1, "completed", { mode }), name);
    expect(new Set([of("degraded"), of("routing"), of("misconfigured")]).size).toBe(3);
  });

  it("names both ends when a repair is handed on, and the one that was woken", () => {
    expect(repairStep(step(1, "delegation_queued", { delegated_by: "lead", delegate_to: "helper" }), name)).toBe(
      "Lead hands the repair of Builder to Helper",
    );
    expect(repairStep(step(1, "requested", { subject: "agent.wake", agent: "", root_agent: "builder", delegate_to: "helper" }), name)).toBe("You woke Helper");
  });

  it("reads the daemon's own rows: the agent is the one being repaired, also when it was handed on", () => {
    // kernel/modules/agents/selfrepair/selfrepair_wake.go and selfrepair_apply.go
    expect(repairStep(step(1, "escalation_woke", { root_agent: "builder", chain_depth: 0, target_agent: "lead" }), name)).toBe(
      "Lead was called to help Builder",
    );
    expect(
      repairStep(step(2, "delegation_woke", { root_agent: "builder", chain_depth: 1, target_agent: "helper", delegated_by: "lead", delegate_to: "helper" }), name),
    ).toBe("Helper was called to take over the repair of Builder");
  });

  it("falls back to the title for a phase it does not know", () => {
    expect(repairStep(step(1, "something_new"), name)).toBe("A doctor action ran");
  });
});

describe("repairState", () => {
  it("needs you from when nobody goes on by itself until it is settled", () => {
    expect(label(step(1, "attempts_exhausted"))).toBe("Needs you");
    expect(label(step(1, "attempts_exhausted"), step(2, "requested", { subject: "agent.wake" }))).toBe("Needs you");
    expect(label(step(1, "attempts_exhausted"), step(2, "completed"))).toBe("Finished");
    expect(label(step(1, "attempts_exhausted"), step(2, "completed", { subject: "agent.resolve" }))).toBe("Decided");
    expect(label(step(3, "attempts_exhausted"), step(2, "completed"))).toBe("Needs you");
  });

  it("is with the manager while that one has been called, and needs you when nothing came of it", () => {
    expect(label(step(1, "attempts_exhausted"), step(2, "escalation_woke", { target_agent: "lead" }))).toBe("With its manager");
    for (const phase of ["escalation_answered", "escalation_skipped", "escalation_failed", "resolution_failed"])
      expect(label(step(1, "attempts_exhausted"), step(2, phase, { target_agent: "lead" }))).toBe("Needs you");
  });

  it("is being repaired again after a failure, not failed for ever", () => {
    expect(label(step(1, "failed"))).toBe("Not repaired");
    expect(label(step(1, "failed"), step(2, "queued"))).toBe("Being repaired");
  });

  it("puts steps of the same moment in the order they were written", () => {
    expect(repairState([step(2, "completed", { ts_unix_ms: 5 }), step(1, "queued", { ts_unix_ms: 5 })]).label).toBe("Finished");
  });
});
