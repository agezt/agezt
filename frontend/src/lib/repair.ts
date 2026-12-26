// A repair in words. The daemon journals each step of one as a phase and a mode; these say
// what happened, to whom, and how the repair stands, the same way on every page.
import type { AgentProfile } from "@/lib/agentshared";
import type { AutonomyItem } from "@/lib/autonomy";

type Step = Pick<
  AutonomyItem,
  | "seq"
  | "ts_unix_ms"
  | "subject"
  | "phase"
  | "mode"
  | "title"
  | "agent"
  | "root_agent"
  | "target_agent"
  | "delegate_to"
  | "delegated_by"
  | "resolution"
>;

const str = (v: unknown) => (v == null ? "" : String(v).trim());

/** Which of two steps came later: positive when `a` did. */
export function laterStep(a: Pick<Step, "seq" | "ts_unix_ms">, b: Pick<Step, "seq" | "ts_unix_ms">): number {
  return (a.ts_unix_ms || 0) - (b.ts_unix_ms || 0) || (a.seq || 0) - (b.seq || 0);
}

/** One step of a repair as a sentence, without the full stop. */
export function repairStep(step: Step, name: (slug: string) => string): string {
  // A wake is about the one that was woken, which need not be the one being repaired.
  const woken = str(step.subject) === "agent.wake" ? str(step.delegate_to) || str(step.target_agent) : "";
  const slug = str(step.agent) || woken || str(step.root_agent);
  const who = slug ? name(slug) : "An agent";
  const whom = slug ? name(slug) : "an agent";
  const nextSlug = str(step.delegate_to) || str(step.target_agent);
  const next = nextSlug ? name(nextSlug) : "";
  const by = str(step.delegated_by);
  // The manager answers and decides; who it hands the repair to is another one.
  const manager = str(step.target_agent) ? name(str(step.target_agent)) : "Its manager";
  const mode = str(step.mode);
  const byMode = (degraded: string, routing: string, settings: string) =>
    mode === "degraded" ? degraded : mode === "routing" ? routing : settings;

  switch (`${str(step.subject)} ${str(step.phase)}`) {
    case "agent.repair requested":
      return `You asked for a repair of ${whom}`;
    case "agent.repair completed":
      return `The repair of ${whom} that you asked for is done`;
    case "agent.repair failed":
      return `The repair of ${whom} that you asked for failed`;
    case "agent.wake requested":
      return `You woke ${whom}`;
    case "agent.wake completed":
      return `${who} is done with what you woke it for`;
    case "agent.wake failed":
      return `${who} could not finish what you woke it for`;
    case "agent.resolve requested":
      return `You decided about ${whom}`;
    case "agent.resolve completed":
      return decided(step, whom, next) ?? `Your decision about ${whom} was carried out`;
    case "agent.resolve failed":
      return `Your decision about ${whom} could not be carried out`;
    case "doctor.auto_repair routing_force_exhausted_detected":
      return `The models chosen for ${whom} failed again and again`;
    case "doctor.auto_repair routing_forced_failed_detected":
      return `The models chosen for ${whom} failed`;
    case "doctor.auto_repair routing_unstable_detected":
      return `${who} keeps falling back to other models`;
    case "doctor.auto_repair attempts_exhausted":
      return `${who} has no attempts left to repair itself`;
    case "doctor.auto_repair queued":
      return byMode(`A doctor was called for ${whom}`, `Other models are being set for ${whom}`, `A repair of the settings of ${whom} started`);
    case "doctor.auto_repair completed":
      return byMode(`A doctor is done with ${whom}`, `${who} has other models now`, `The settings of ${whom} were repaired`);
    case "doctor.auto_repair failed":
      return byMode(`A doctor could not repair ${whom}`, `Other models could not be set for ${whom}`, `The settings of ${whom} could not be repaired`);
    case "doctor.auto_repair routing_rollback_queued":
      return `The former models of ${whom} are being put back`;
    case "doctor.auto_repair routing_rollback_completed":
      return `${who} has its former models back`;
    case "doctor.auto_repair routing_rollback_failed":
      return `The former models of ${whom} could not be put back`;
    case "doctor.auto_repair escalation_woke":
      return `${manager} was called to help ${whom}`;
    case "doctor.auto_repair escalation_answered":
      return managerDecided(step, manager, whom, name) ?? `${manager} answered about ${whom}`;
    case "doctor.auto_repair escalation_skipped":
      return `${manager} was not called to help ${whom}`;
    case "doctor.auto_repair escalation_failed":
      return `${manager} could not be called to help ${whom}`;
    case "doctor.auto_repair resolution_applied":
      return managerDecided(step, manager, whom, name) ?? `What ${str(step.target_agent) ? manager : "its manager"} decided about ${whom} was carried out`;
    case "doctor.auto_repair resolution_failed":
      return `What ${str(step.target_agent) ? manager : "its manager"} decided about ${whom} could not be carried out`;
    case "doctor.auto_repair delegation_queued":
      return `${by ? name(by) : "Its manager"} hands the repair of ${whom} to ${next || "another agent"}`;
    case "doctor.auto_repair delegation_woke":
      return `${next || "Another agent"} was called to take over the repair of ${whom}`;
    case "doctor.auto_repair delegation_failed":
      return `${next || "Another agent"} could not be called to take over the repair of ${whom}`;
  }
  const title = str(step.title) || "Something was done";
  return title.charAt(0).toUpperCase() + title.slice(1);
}

function decided(step: Step, whom: string, next: string): string | undefined {
  switch (str(step.resolution)) {
    case "paused":
      return `You paused ${whom}`;
    case "retired":
      return `You retired ${whom}`;
    case "delegated":
      return `You gave the repair of ${whom} to ${next || "another agent"}`;
    case "force_chain":
      return `You chose other models for ${whom}`;
  }
  return undefined;
}

function managerDecided(step: Step, manager: string, whom: string, name: (slug: string) => string): string | undefined {
  const to = str(step.delegate_to);
  switch (str(step.resolution)) {
    case "paused":
      return `${manager} paused ${whom}`;
    case "retired":
      return `${manager} retired ${whom}`;
    case "delegated":
      return `${manager} gave the repair of ${whom} to ${to ? name(to) : "another agent"}`;
    case "force_chain":
      return `${manager} chose other models for ${whom}`;
    case "blocked":
      return `${manager} could not help ${whom}`;
  }
  return undefined;
}

/** Models in the order they are tried: "a, then b". */
export const inOrder = (models: string[]) => models.join(", then ");

type Policy = Partial<Pick<AgentProfile, "retry_policy" | "health_policy" | "self_repair">>;

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

function wait(sec: number): string {
  if (sec % 3600 === 0) return `${sec / 3600} h`;
  return sec % 60 === 0 ? `${sec / 60} min` : `${sec} s`;
}

/** What happens when one run fails: "Tries up to 3 times after an error or a timeout, 30 s apart". */
export function retryWords(profile: Pick<Policy, "retry_policy">): string {
  const policy = profile.retry_policy;
  const max = Math.min(policy?.max_attempts || 0, 10);
  if (max <= 1) return "Does not try again by itself";
  const on = (policy?.retry_on || []).map((x) => x.trim()).filter(Boolean);
  const why = (on.length ? on : ["error", "timeout"]).map((x) => (x === "error" ? "an error" : x === "timeout" ? "a timeout" : x));
  const base = policy?.base_delay_sec || 0;
  const cap = policy?.max_delay_sec || 0;
  const grows = !!policy?.backoff && policy.backoff !== "none" && policy.backoff !== "fixed";
  const pause = base > 0 ? `, ${wait(base)} apart${grows ? ` and longer each time${cap > base ? `, at most ${wait(cap)}` : ""}` : ""}` : "";
  return `Tries up to ${times(max)} after ${why.join(" or ")}${pause}`;
}

/** Everything an agent does about its own failures, in sentences. */
export function recoveryWords(profile: Policy, name: (slug: string) => string): string {
  const { health_policy: health, self_repair: self } = profile;
  return [
    retryWords(profile),
    health?.doctor_agent ? `${name(health.doctor_agent)} is its doctor` : "It has no doctor",
    self?.enabled ? `It repairs itself${self.max_attempts ? `, at most ${times(self.max_attempts)}` : ""}` : "It does not repair itself",
    self?.escalate_to && `It asks ${name(self.escalate_to)} for help`,
  ]
    .filter(Boolean)
    .join(". ");
}

/** What comes next for an agent's repair, from the action the daemon names. */
export function nextRepairStep(
  next: { action?: string; label?: string; detail?: string; delegate_to?: string } | null | undefined,
  name: (slug: string) => string,
): string {
  switch (str(next?.action)) {
    case "revive_required":
      return "Bring it back first. A retired agent is not repaired.";
    case "resume_required":
      return "Resume it first. A paused agent is not repaired.";
    case "wait_inflight":
      return "Wait. A repair is on its way.";
    case "cooldown":
      return "It waits a while before it tries again.";
    case "escalate_owner":
      return `${next?.delegate_to ? name(next.delegate_to) : "Its manager"} should take over, because the repair failed.`;
    case "operator_resolution":
      return "It is up to you. The repair failed, and no other agent is set to take over.";
    case "run_self_repair":
      return "Nothing to do. It repairs itself when it fails next.";
    case "doctor_monitor":
      return "Nothing to do. Its doctor steps in when it fails too often.";
    case "manual_repair":
      return "Nothing happens by itself. Repair it here when it needs it.";
  }
  const said = [str(next?.label) || str(next?.action), str(next?.detail)].filter(Boolean).join(": ").replaceAll(" · ", ", ");
  return said ? said.charAt(0).toUpperCase() + said.slice(1) : "";
}

/** What the feed adds to a step, without the agent's slug that it starts with. */
export function repairDetail(step: Pick<AutonomyItem, "agent" | "detail">): string {
  const all = str(step.detail);
  const start = `${str(step.agent)} · `;
  const text = (all.startsWith(start) ? all.slice(start.length) : all).replaceAll(" · ", ", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A step that ends what came before it: a repair ran to its end, or somebody decided. */
export function settlesRepair(step: Pick<Step, "subject" | "phase">): boolean {
  switch (str(step.subject)) {
    case "agent.repair":
    case "agent.resolve":
      return str(step.phase) === "completed";
    case "doctor.auto_repair":
      return ["completed", "routing_rollback_completed", "resolution_applied"].includes(str(step.phase));
  }
  return false;
}

/** A step after which nobody goes on by itself. */
function givesUp(step: Pick<Step, "phase">): boolean {
  return ["routing_force_exhausted_detected", "attempts_exhausted"].includes(str(step.phase));
}

export type RepairState = { label: string; tone: "neutral" | "accent" | "good" | "warn" | "bad" };

/** How a repair stands, from all of its steps. */
export function repairState(steps: Step[]): RepairState {
  const newest = [...steps].sort((a, b) => laterStep(b, a));
  const latest = newest[0];
  if (!latest) return { label: "Not known", tone: "neutral" };
  // What came last of the two decides: a doctor that gave up, or an end to it.
  const turn = newest.find((s) => givesUp(s) || settlesRepair(s));
  if (turn && givesUp(turn)) {
    // The manager is called next when there is one, and may still decide.
    return ["escalation_woke", "delegation_queued", "delegation_woke"].includes(str(latest.phase))
      ? { label: "With its manager", tone: "accent" }
      : { label: "Needs you", tone: "bad" };
  }
  if (settlesRepair(latest)) {
    const byDecision = str(latest.subject) === "agent.resolve" || str(latest.phase) === "resolution_applied";
    return { label: byDecision ? "Decided" : "Finished", tone: "good" };
  }
  const phase = str(latest.phase);
  if (phase.endsWith("failed") || phase === "routing_forced_failed_detected" || phase === "routing_unstable_detected")
    return { label: "Not repaired", tone: "bad" };
  if (phase === "escalation_skipped") return { label: "Waiting", tone: "warn" };
  if (phase === "escalation_answered" || (str(latest.subject) === "agent.wake" && phase === "completed"))
    return { label: "Answered", tone: "accent" };
  return { label: "Being repaired", tone: "accent" };
}
