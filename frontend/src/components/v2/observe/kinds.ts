// V2 Observe taxonomy — what an event MEANS, not what it is called.
//
// WHY THIS EXISTS
//
// The console has two event readers today and they disagree about what an
// event is for.
//
//   - The LIVE STREAM (`components/EventFeed.tsx`) is a diagnostic. It shows
//     EVERY event, unfiltered by meaning, because when you are chasing a bug
//     you need the firehose: the raw kind, the raw payload, the raw correlation.
//     It categorises by KIND PREFIX — `task.` is task, `llm.` is llm — which is
//     a question about the event's NAME.
//
//   - The MISSION CONTROL attention queue is an answer. It folds approvals and
//     pulse asks into "things that want your eyes".
//
// Neither of them answers the question an operator actually asks when a run
// goes sideways: **"what happened, in what order, and who decided what?"** A
// run's story is a sequence — a wake, a plan, some acting, a gate, an outcome
// — and reading that story off a flat list of 300 rows is work the console
// should be doing.
//
// So this module is the vocabulary the TIMELINE is written in. It folds a
// journal event into three things:
//
//   1. a LANE — where the event sits in a run's arc (wake, plan, act, guard,
//      outcome, system);
//   2. a TONE — whether it is ordinary, interesting, or a problem;
//   3. a SUMMARY — one line an operator can read without opening the payload.
//
// It is PURE (no React, no clock, no network), so it is unit-tested directly
// and the surfaces that use it cannot drift apart.
//
// THE LANES
//
// The six lanes are the phases of a run, in the order they happen:
//
//   wake    why the run started (a schedule, a standing order, an operator)
//   plan    what the run decided to do (intent, plan, nodes)
//   act     what the run actually did (tools, models, subagents)
//   guard   what stopped, challenged or asked (policy, approval, budget)
//   outcome how the run ended (completed, failed, denied, timed out)
//   other   everything the console has no phase for — including the daemon's
//           own life (pulses, providers, memory writes, webhooks)
//
// A lane is a READING, not a filter on the kind's namespace: `approval.granted`
// is an OUTCOME (the decision landed) while `approval.requested` is a GUARD
// (a human is in the loop right now). The legacy prefix categorisation cannot
// tell those two apart, because they share a prefix.
//
// A kind the console has no lane for lands in `other`. The Timeline still
// shows it inside the run it belongs to — the LANE is a reading, the GROUPING
// is by run — so an unnamed event is never hidden, only unlabelled.
//
// The lane names are the console's own words, in English, because they are
// printed in the UI.
import type { AgentEvent } from "@/app/events";

/** The six lanes of a run's arc. */
export type Lane = "wake" | "plan" | "act" | "guard" | "outcome" | "other";

export interface LaneDef {
  id: Lane;
  /** The word printed in the UI. */
  label: string;
  /** One line explaining what belongs in the lane — shown as the chip's title. */
  hint: string;
}

/**
 * The lanes, in the order a run passes through them.
 *
 * The order is the POINT: the lanes are not a set of tags, they are a
 * sequence. `system` is last because it is not part of a run's arc.
 */
export const LANES: LaneDef[] = [
  { id: "wake", label: "Wake", hint: "why the run started — a schedule, a standing order, an operator" },
  { id: "plan", label: "Plan", hint: "what the run decided to do — intent, plan, nodes" },
  { id: "act", label: "Act", hint: "what the run actually did — tools, models, subagents" },
  { id: "guard", label: "Guard", hint: "what challenged or asked — policy, approval, budget" },
  { id: "outcome", label: "Outcome", hint: "how the run ended — completed, failed, denied" },
  { id: "other", label: "Other", hint: "everything else — including the daemon's own life" },
];

/** How alarming an event is. */
export type Tone = "muted" | "accent" | "good" | "warn" | "bad";

/** The kinds that start a run, or say why it started. */
const WAKE_KINDS = new Set([
  "task.received",
  "schedule.fired",
  "standing.fired",
  "agent.retry",
]);

/** The kinds that decide WHAT the run will do. */
const PLAN_KINDS = new Set([
  "intent.interpreted",
  "intent.confirmation_required",
  "plan.started",
  "plan.completed",
  "plan.failed",
  "node.started",
  "node.completed",
  "node.failed",
  "workflow.started",
  "workflow.completed",
  "workflow.failed",
  "workflow.node",
  "workflow.drafted",
  "council.convened",
  "council.consensus",
  "conductor.started",
  "conductor.done",
  "task.continued",
]);

/** The kinds that are the run ACTING. */
const ACT_KINDS = new Set([
  "tool.invoked",
  "tool.result",
  "llm.request",
  "llm.response",
  "llm.reasoning",
  "llm.token",
  "llm.restarted",
  "subagent.spawned",
  "subagent.completed",
  "code.executed",
  "channel.outbound",
  "webhook.delivered",
  "artifact.collected",
]);

/** The kinds that GUARD the run — a gate, a budget, a human. */
const GUARD_KINDS = new Set([
  "approval.requested",
  "policy.decision",
  "policy.changed",
  "policy.auto_approved",
  "policy.compacted",
  "prompt_injection.warned",
  "capability.rejected",
  "capability.rerouted",
  "capability.degraded",
  "netguard.blocked",
  "mesh.loop_refused",
  "budget.consumed",
  "budget.exceeded",
  "budget.cap_inert",
  "budget.unpriced",
  "budget.ceiling_set",
  "rate.limited",
  "warden.executed",
  "warden.profile_downgraded",
  "warden.limit_exceeded",
  "context.compacted",
  "context.selection",
]);

/** The kinds that say how the run ENDED. */
const OUTCOME_KINDS = new Set([
  "task.completed",
  "task.failed",
  "task.abandoned",
  "approval.granted",
  "approval.denied",
  "approval.timeout",
  "run.paused",
  "run.resumed",
  "run.stepped",
  "run.steered",
  "run.intervention",
  "halt",
  "resume",
]);

/**
 * The lane an event belongs to.
 *
 * The order of the tests matters: OUTCOME is checked before GUARD so
 * `approval.granted` lands in outcome while `approval.requested` lands in
 * guard, and OUTCOME before ACT so `tool.result` (which ends a tool call)
 * stays in act while `task.completed` (which ends a run) moves to outcome.
 *
 * A subject-only event (no kind) is read through the subject: `agent.wake` is
 * a wake, `doctor.auto_repair` is an outcome of a repair.
 */
export function laneOf(e: { kind?: string; subject?: string }): Lane {
  const kind = (e.kind || "").toLowerCase();
  const subject = (e.subject || "").toLowerCase();

  if (kind) {
    if (OUTCOME_KINDS.has(kind)) return "outcome";
    if (GUARD_KINDS.has(kind)) return "guard";
    if (ACT_KINDS.has(kind)) return "act";
    if (PLAN_KINDS.has(kind)) return "plan";
    if (WAKE_KINDS.has(kind)) return "wake";
  }

  if (subject) {
    if (subject === "agent.wake" || subject.startsWith("agent.wake")) return "wake";
    if (subject.startsWith("doctor.") || subject.startsWith("agent.repair") || subject.startsWith("agent.resolve")) {
      return "outcome";
    }
  }

  // A kind with no lane of its own is the console's "everything else" lane.
  // The event is never hidden for it: the Timeline groups by run, so an
  // unnamed event still shows up in the story of the run it belongs to.
  return "other";
}

/**
 * The tone of an event.
 *
 * The rule the console already had (`lib/eventmeta.ts`) — a failure, a denial
 * or an exceeded budget is a PROBLEM — is kept, and the interesting-but-not-
 * broken cases (a retry, a fallback, a pause, an ask) get a "warn" tone so
 * they stand out from the ordinary traffic without crying wolf.
 */
export function toneOf(kind?: string): Tone {
  const k = (kind || "").toLowerCase();
  if (!k) return "muted";
  if (
    k === "task.failed" ||
    k === "task.abandoned" ||
    k === "budget.exceeded" ||
    k === "rate.limited" ||
    k === "netguard.blocked" ||
    k === "capability.rejected" ||
    k === "prompt_injection.warned" ||
    k === "mesh.loop_refused" ||
    k === "approval.denied" ||
    k === "approval.timeout" ||
    k === "plan.failed" ||
    k === "node.failed" ||
    k === "workflow.failed" ||
    k === "workflow.panic" ||
    k.endsWith(".denied") ||
    k.endsWith(".failed") ||
    k.includes("error")
  ) {
    return "bad";
  }
  if (
    k === "approval.requested" ||
    k === "intent.confirmation_required" ||
    k === "agent.retry" ||
    k === "provider.fallback" ||
    k === "provider.retry" ||
    k === "provider.breaker_open" ||
    k === "run.paused" ||
    k === "run.intervention" ||
    k === "run.steered" ||
    k === "warden.limit_exceeded" ||
    k === "system.anomaly"
  ) {
    return "warn";
  }
  if (
    k === "task.completed" ||
    k === "plan.completed" ||
    k === "node.completed" ||
    k === "workflow.completed" ||
    k === "approval.granted" ||
    k === "provider.breaker_closed"
  ) {
    return "good";
  }
  if (k.startsWith("tool.") || k.startsWith("llm.") || k.startsWith("subagent.")) return "accent";
  return "muted";
}

/** A payload field as a trimmed string ("" when it is missing or not a string). */
function str(p: Record<string, unknown> | undefined, key: string): string {
  const v = p?.[key];
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

/** A payload field as a finite number (0 when it is missing). */
function num(p: Record<string, unknown> | undefined, key: string): number {
  const v = Number(p?.[key]);
  return Number.isFinite(v) ? v : 0;
}

/** Microcents to a dollar string with four decimals — the console's own unit. */
export function microcentsToUsd(mc: number): string {
  return `$${(mc / 1_000_000).toFixed(4)}`;
}

/**
 * One line an operator can read without opening the payload.
 *
 * The summary is the DIFFERENCE between the Timeline and the Live Stream: the
 * Live Stream prints the kind and makes you open the payload to learn what
 * happened; the Timeline prints what happened. It never invents a fact — every
 * summary is assembled from payload fields the event actually carries, and it
 * falls back to the subject when the payload says nothing.
 */
export function summarize(e: AgentEvent): string {
  const p = (e.payload || {}) as Record<string, unknown>;
  const kind = (e.kind || "").toLowerCase();

  switch (kind) {
    case "task.received": {
      const intent = str(p, "intent");
      if (intent) return intent;
      const why = str(p, "wake_reason") || str(p, "wake_source");
      if (why) return `run started — ${why}`;
      const standing = str(p, "standing_name") || str(p, "standing_id");
      if (standing) return `run started — standing order “${standing}”`;
      const schedule = str(p, "schedule_id");
      if (schedule) return `run started — schedule ${schedule}`;
      return "run started";
    }
    case "task.completed": {
      const answer = str(p, "answer");
      return answer ? `completed — ${answer}` : "completed";
    }
    case "task.failed": {
      const err = str(p, "error");
      return err ? `failed — ${err}` : "failed";
    }
    case "task.abandoned":
      return "abandoned";
    case "tool.invoked": {
      const tool = str(p, "tool");
      return tool ? `called ${tool}` : "called a tool";
    }
    case "tool.result": {
      const tool = str(p, "tool");
      const err = str(p, "error");
      if (err) return `${tool || "tool"} failed — ${err}`;
      return `${tool || "tool"} returned`;
    }
    case "llm.request": {
      const model = str(p, "model");
      return model ? `asked ${model}` : "asked a model";
    }
    case "llm.response": {
      const model = str(p, "model");
      return model ? `${model} answered` : "the model answered";
    }
    case "policy.decision": {
      const what = str(p, "capability") || str(p, "tool");
      const allowed = p.allow === true;
      if (!what) return allowed ? "allowed" : "denied";
      return allowed ? `allowed ${what}` : `denied ${what}`;
    }
    case "approval.requested": {
      const what = str(p, "capability") || str(p, "tool_name");
      const reason = str(p, "reason");
      if (what && reason) return `${what} needs approval — ${reason}`;
      if (what) return `${what} needs approval`;
      return "an approval was requested";
    }
    case "approval.granted": {
      const what = str(p, "capability") || str(p, "tool_name");
      return what ? `approved ${what}` : "approved";
    }
    case "approval.denied": {
      const what = str(p, "capability") || str(p, "tool_name");
      return what ? `denied ${what}` : "denied";
    }
    case "approval.timeout":
      return "the approval timed out";
    case "budget.consumed": {
      const cost = num(p, "cost_microcents");
      if (cost > 0) return `spent ${microcentsToUsd(cost)}`;
      return "budget consumed";
    }
    case "budget.exceeded":
      return "the budget ceiling was exceeded";
    case "rate.limited":
      return "rate limited";
    case "schedule.fired": {
      const id = str(p, "schedule_id") || str(p, "id");
      return id ? `schedule ${id} fired` : "a schedule fired";
    }
    case "standing.fired": {
      const name = str(p, "standing_name") || str(p, "standing_id");
      return name ? `standing order “${name}” fired` : "a standing order fired";
    }
    case "intent.interpreted": {
      const intent = str(p, "intent");
      return intent ? `understood: ${intent}` : "understood the request";
    }
    case "intent.confirmation_required":
      return "waiting for a confirmation";
    case "subagent.spawned": {
      const agent = str(p, "agent");
      const task = str(p, "task");
      if (agent && task) return `${agent} spawned for “${task}”`;
      return agent ? `${agent} spawned` : "a subagent spawned";
    }
    case "subagent.completed": {
      const agent = str(p, "agent");
      const err = str(p, "error");
      if (err) return `${agent || "a subagent"} failed — ${err}`;
      return `${agent || "a subagent"} finished`;
    }
    case "run.paused":
      return "the run was paused";
    case "run.resumed":
      return "the run resumed";
    case "run.stepped":
      return "the run was stepped";
    case "run.steered":
      return "the run was steered";
    case "run.intervention":
      return "an operator intervened";
    case "agent.retry": {
      const reason = str(p, "reason") || str(p, "error");
      return reason ? `retrying — ${reason}` : "retrying";
    }
    case "provider.fallback":
      return "fell back to another provider";
    case "provider.retry":
      return "the provider was retried";
    case "provider.breaker_open":
      return "the provider's breaker opened";
    case "system.anomaly":
      return "the daemon noticed an anomaly";
    default:
      break;
  }

  const subject = (e.subject || "").trim();
  if (subject) return subject;
  return e.kind || "event";
}

/**
 * The lane counts of a set of events — the number each chip shows.
 *
 * The counts are over the WHOLE set, not the filtered one: a chip that
 * counted only what survived its own filter would always read zero when it
 * was on.
 */
export function laneCounts(events: AgentEvent[]): Record<Lane, number> {
  const counts: Record<Lane, number> = { wake: 0, plan: 0, act: 0, guard: 0, outcome: 0, other: 0 };
  for (const e of events) counts[laneOf(e)] += 1;
  return counts;
}

/**
 * A run's id, or "" for an event that belongs to no run.
 *
 * The correlation id IS the run id in this console: `task.received` and
 * `task.completed` share one, the Runs list keys on it, the approvals carry
 * it, and the escalation links carry it. So the Timeline groups on it.
 */
export function runIdOf(e: AgentEvent): string {
  return (e.correlation_id || "").trim();
}

/** A short, human-scannable form of a run id — the last six characters. */
export function shortRunId(runId: string): string {
  return runId.length <= 6 ? runId : runId.slice(-6);
}
