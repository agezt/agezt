import type { AgentEvent } from "@/app/events";
import { incidentMetaFromEvent } from "@/lib/incidents";
import { eventDedupKey } from "@/lib/rundetail";
import { repairStep } from "@/lib/repair";

// Alerts: the daemon's PROACTIVE signals — what it flagged on its own, distinct
// from the raw event firehose. Pulse observer deltas (e.g. the self-health
// monitor), the briefings pulse decided to send, run failures, blocked egress,
// budget/rate trips, and halts. Pure + unit-tested; the view owns the rolling
// list and the live subscription.

export type AlertLevel = "critical" | "warning" | "info";

export interface Alert {
  level: AlertLevel;
  title: string;
  detail: string;
  source: string; // short origin label (e.g. "self:health", "pulse", "egress")
}

// LEVEL_ORDER ranks severity for sorting/filtering (higher = more severe).
export const LEVEL_ORDER: Record<AlertLevel, number> = {
  info: 0,
  warning: 1,
  critical: 2,
};

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

// budgetBits says whose limit it is and how much of it is spent.
function budgetBits(p: any, name: (slug: string) => string): string {
  const spent = Number(p.spent_microcents);
  const ceiling = Number(p.ceiling_microcents);
  if (!(ceiling > 0) || !(spent >= 0)) return "";
  const usd = (mc: number) => `$${(mc / 1e9).toFixed(2)}`;
  return [p.agent ? name(str(p.agent)) : str(p.task_type), `${usd(spent)} of ${usd(ceiling)} today`]
    .filter(Boolean)
    .join(" — ");
}

// classifyAlert maps an event to an Alert, or null when the event is not a
// proactive signal worth surfacing. Kept deliberately narrow: the Alerts view is
// "what should I look at", not the whole stream.
export function classifyAlert(e: AgentEvent, name: (slug: string) => string = (slug) => slug): Alert | null {
  const k = (e.kind || "").toLowerCase();
  const p: any = e.payload || {};
  if ((e.subject || "").toLowerCase() === "doctor.auto_repair") {
    const phase = String(p.phase || "").toLowerCase();
    const gaveUp = phase === "routing_force_exhausted_detected";
    if (!gaveUp && !phase.endsWith("failed")) return null;
    return {
      level: "warning",
      title: repairStep({ ...p, seq: 0, title: "a repair failed", subject: "doctor.auto_repair" }, name),
      detail:
        str(p.error) || str(p.reason) || str(p.resolution_summary) || (gaveUp ? "Somebody has to choose other models." : "No reason was given."),
      source: "doctor",
    };
  }

  switch (k) {
    case "observer.delta": {
      // A pulse observer detected a meaningful change (self-health, disk, CI…).
      const sev = String(p.hints?.severity || "").toLowerCase();
      const level: AlertLevel =
        sev === "critical" ? "critical" : sev === "high" ? "warning" : "info";
      return {
        level,
        title: str(p.summary) || str(p.kind) || "observed change",
        detail: "",
        source: str(p.source) || "pulse",
      };
    }
    case "briefing.sent": {
      // Pulse decided this was worth telling the operator.
      const disp = String(p.disposition || "").toLowerCase();
      const level: AlertLevel = disp === "alert" ? "warning" : "info";
      return {
        level,
        title: str(p.title) || "briefing",
        // Channels says which one, and why.
        detail: [str(p.body), p.undelivered === true ? "not delivered to every channel" : ""]
          .filter(Boolean)
          .join(" — "),
        source: str(p.source) || "pulse",
      };
    }
    case "system.anomaly":
      if (e.subject !== "run.resume.quarantined") return null;
      return {
        level: "warning",
        title: "a run was cut off and does not go on",
        detail: `AGEZT ended while it worked: ${str(p.reason)}`,
        source: "run",
      };
    case "task.failed":
      // Somebody stopped it, or AGEZT ended: then it goes on by itself, or the one above says so.
      if (p.reason === "canceled") return null;
      return {
        level: "warning",
        title: "a run failed",
        // The reason is a word such as "error"; the error says what happened.
        detail: str(p.error) || str(p.reason),
        source: "run",
      };
    case "workflow.failed":
      // Whoever starts one by hand sees how it ends; a stale one is from long before.
      if (p.runner === "manual" || p.stale) return null;
      return {
        level: "warning",
        title: p.name ? `the workflow ${str(p.name)} failed` : "a workflow failed",
        detail: str(p.error),
        source: "workflow",
      };
    case "netguard.blocked":
      return {
        level: "warning",
        title: "a connection was blocked",
        detail: [str(p.ip), str(p.reason)].filter(Boolean).join(" — "),
        source: str(p.tool) || "egress",
      };
    case "budget.exceeded":
      return {
        level: "critical",
        title: "a spending limit is reached",
        detail: budgetBits(p, name),
        source: "budget",
      };
    case "budget.near_limit":
      return {
        level: "warning",
        title: "a daily budget is almost used up",
        detail: budgetBits(p, name),
        source: "budget",
      };
    case "rate.limited":
      return {
        level: "warning",
        title: "a provider asks for fewer requests",
        detail: str(p.provider),
        source: "provider",
      };
    case "provider.breaker_open":
      return {
        level: "warning",
        title: "a provider keeps failing",
        detail: [str(p.provider), str(p.reason)].filter(Boolean).join(" — "),
        source: "provider",
      };
    case "channel.error":
      return {
        level: "warning",
        title: "a channel has a problem",
        detail: [str(p.channel), str(p.error)].filter(Boolean).join(" — "),
        source: "channel",
      };
    case "journal.recovered":
      return {
        level: "warning",
        title: "a damaged part of the history was set aside",
        detail: "What it holds is missing from the journal. `agt doctor` names the file.",
        source: "journal",
      };
    case "halt":
      if (p.shutdown === true) return null; // how every orderly stop ends
      return {
        level: "critical",
        title: "everything is stopped",
        detail: str(p.reason),
        source: "kernel",
      };
    case "capability.rejected":
      return {
        level: "info",
        title: "an agent was refused something",
        detail: str(p.capability),
        source: "policy",
      };
    default:
      return null;
  }
}

// isAlert is the boolean form used to filter a stream.
export function isAlert(e: AgentEvent): boolean {
  return classifyAlert(e) !== null;
}

export interface RankedAlert extends Alert {
  id: string;
  tsMs?: number;
  correlationId?: string; // the run this alert belongs to, when there is one (M781)
  incidentId?: string;
  rootIncidentId?: string;
  subject?: string;
  payload?: any;
}

// DEFAULT_ATTENTION_WINDOW_MS bounds how long an alert counts as "needs
// attention" (M913). The event buffer backfills history from the journal, so an
// old halt or a run that failed days ago would otherwise sit in "Needs
// attention" forever — the operator asked why these never clear. A day is long
// enough to not miss something actionable, short enough that stale signals age
// out on their own.
const DEFAULT_ATTENTION_WINDOW_MS = 24 * 60 * 60 * 1000;

// daemonHalted reports whether the kernel is CURRENTLY halted, by the most
// recent halt/resume transition in the stream — so an "everything is stopped" alert that
// a later resume already cleared no longer demands attention (M913). Pure.
export function daemonHalted(events: AgentEvent[]): boolean {
  const halt = latestTransition(events, "halt");
  const resume = latestTransition(events, "resume");
  return !!halt && (!resume || later(halt, resume));
}

function later(a: AgentEvent, b: AgentEvent): boolean {
  const delta = (a.ts_unix_ms ?? 0) - (b.ts_unix_ms ?? 0);
  return delta !== 0 ? delta > 0 : (a.seq ?? -1) > (b.seq ?? -1);
}

function latestTransition(events: AgentEvent[], kind: string): AgentEvent | undefined {
  let last: AgentEvent | undefined;
  for (const event of events) {
    if (event.kind?.toLowerCase() === kind && (!last || later(event, last))) last = event;
  }
  return last;
}

// AttentionOpts tunes the "needs attention" filtering (M913). nowMs enables the
// recency window (omit to keep every alert regardless of age); windowMs defaults
// to a day. The 2nd arg may also be a bare number for the legacy `limit`.
// `halted` is the daemon's LIVE halt state (from /api/status) — when provided it
// overrides the event-derived guess: a journal-backfilled halt with no later
// resume event otherwise reads as "halted" forever, because a daemon restart
// clears the kernel flag without journaling a resume.
export interface AttentionOpts {
  /** The name of an agent, for a slug. */
  name?: (slug: string) => string;
  limit?: number;
  nowMs?: number;
  windowMs?: number;
  halted?: boolean;
}

// attentionFilter drops an alert that no longer needs attention: a "daemon
// halted" already cleared by a later resume, or one older than the recency
// window.
function attentionFilter(
  e: AgentEvent,
  halted: boolean,
  nowMs?: number,
  windowMs = DEFAULT_ATTENTION_WINDOW_MS,
): boolean {
  if ((e.kind || "").toLowerCase() === "halt" && !halted) return false; // resolved by a resume
  const ts = e.ts_unix_ms;
  if (nowMs != null && ts != null && nowMs - ts > windowMs) return false; // aged out
  return true;
}

// recentAttentionAlerts classifies a stream and returns the warning/critical alerts only,
// deduped by id and newest-first, capped at `limit` (M780). Used by the cockpit to show
// "what needs attention" inline, reusing the exact rules of the Alerts view. Resolved
// halts and (when nowMs is given) alerts past the recency window are dropped (M913).
export function recentAttentionAlerts(
  events: AgentEvent[],
  limitOrOpts: number | AttentionOpts = {},
): RankedAlert[] {
  const opts =
    typeof limitOrOpts === "number" ? { limit: limitOrOpts } : limitOrOpts;
  const { limit = 5, nowMs, windowMs } = opts;
  const halted = opts.halted ?? daemonHalted(events);
  // History explicitly asks for all halts. Attention only shows unresolved ones.
  const resume = opts.halted === undefined ? latestTransition(events, "resume") : undefined;
  const seen = new Set<string>();
  const out: RankedAlert[] = [];
  let anon = 0;
  for (const e of events) {
    const a = classifyAlert(e, opts.name);
    if (!a || a.level === "info") continue;
    if (!attentionFilter(e, halted, nowMs, windowMs)) continue;
    if (resume && e.kind?.toLowerCase() === "halt" && !later(e, resume)) continue;
    // Dedup on the event's own identity only. Deriving a key from `kind` when
    // id/seq are absent collapses every unidentifiable `task.failed` onto one
    // constant, silently dropping all but the first distinct row.
    const key = eventDedupKey(e);
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    // `id` is public (a React key in the cockpit list): keep the raw event id,
    // or `kind-seq` for a seq-bearing row, exactly as before. An event with
    // neither gets a distinct ordinal instead of the colliding `${kind}-`.
    const id =
      e.id || (e.seq != null ? `${e.kind}-${e.seq}` : `${e.kind}-anon-${++anon}`);
    const meta = incidentMetaFromEvent(e);
    out.push({
      ...a,
      id,
      tsMs: e.ts_unix_ms,
      correlationId: e.correlation_id,
      incidentId: meta.incidentId,
      rootIncidentId: meta.rootIncidentId,
      subject: e.subject,
      payload: e.payload,
    });
  }
  out.sort((x, y) => (y.tsMs ?? 0) - (x.tsMs ?? 0));
  return out.slice(0, limit);
}
