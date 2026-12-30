// A run as a story: which of its events a person wants to hear about, in their words.
import type { AgentEvent } from "@/app/events";
import type { BadgeTone } from "@/components/ui/v2/button";
import { callPaths } from "@/lib/callpaths";
import { num } from "@/lib/rundetail";
import { summarize, toneOf } from "./kinds";
import { sentence, took } from "./words";

export interface Step {
  key: string;
  ts?: number;
  text: string;
  /** What it was about: a task, an error, the tool's input. */
  detail?: string;
  bad?: boolean;
}

const text = (p: Record<string, unknown>, ...keys: string[]): string => {
  for (const k of keys) {
    const v = p[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (v && typeof v === "object") return JSON.stringify(v);
  }
  return "";
};

/** What a tool was asked for: the member that says it, else the whole input as it was sent. */
function gist(input: unknown): string {
  let v = input;
  if (typeof v === "string" && v.trim().startsWith("{")) {
    try {
      v = JSON.parse(v);
    } catch {
      return String(input);
    }
  }
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const said = callPaths(v) || text(v as Record<string, unknown>, "command", "cmd", "query", "url", "path", "op");
    if (said) return said;
  }
  return typeof input === "string" ? input : input ? JSON.stringify(input) : "";
}

/** Why a run began, from its first event. */
function began(p: Record<string, unknown>): string {
  const standing = text(p, "standing_name", "standing_id");
  if (standing) return `Started by the standing order “${standing}”`;
  if (text(p, "schedule_id")) return "Started by a schedule";
  if (text(p, "parent_correlation")) return "Started by another run";
  if (text(p, "wake_source") === "doctor") return "Started by a repair";
  return "Started";
}

/** What one event says in the story, or null for the machinery in between: model calls,
 *  allowed policy checks, costs. Those stay in the technical details. */
export function tell(e: AgentEvent): Pick<Step, "text" | "detail"> | null {
  const p = (e.payload || {}) as Record<string, unknown>;
  const tool = text(p, "tool", "name") || "a tool";
  const wanted = text(p, "capability", "tool_name", "tool") || "something";
  switch (e.kind) {
    case "task.received":
      // One word ("event", "cron") is the kind of the wake, which the line says already.
      return { text: began(p), detail: text(p, "wake_reason").includes(" ") ? text(p, "wake_reason") : "" };
    case "schedule.fired":
      return { text: "Its schedule was due" };
    case "standing.fired":
      return { text: "Its standing order was triggered" };
    case "tool.invoked":
      return { text: `Used ${tool}`, detail: gist(p.input) };
    case "tool.result":
      return p.error ? { text: `${sentence(tool)} failed`, detail: typeof p.error === "string" ? p.error : text(p, "output") } : null;
    case "policy.decision":
      return p.allow === false ? { text: `Was not allowed to use ${wanted}`, detail: text(p, "reason") } : null;
    case "approval.requested":
      return { text: `Asked for a yes to use ${wanted}`, detail: text(p, "reason") };
    case "approval.granted":
      return { text: `Got a yes for ${wanted}` };
    case "approval.denied":
      return { text: `Got a no for ${wanted}` };
    case "approval.timeout":
      return { text: `Nobody answered about ${wanted}, so it was denied` };
    case "agent.retry":
    case "provider.retry": {
      const [next, max, wait] = [num(p.next_attempt), num(p.max_attempts), num(p.delay_ms)];
      const which = next && max ? `, attempt ${next} of ${max}` : "";
      return { text: `Tried again${which}${wait ? ` after ${took(wait)}` : ""}`, detail: text(p, "reason", "error") };
    }
    case "provider.fallback":
      return { text: "Switched to another model", detail: text(p, "reason", "error") };
    case "run.paused":
      return { text: "Paused" };
    case "run.stepped":
      return { text: "Did one step and paused" };
    case "run.resumed":
      return { text: "Went on" };
    case "run.steered":
      return { text: "Was given a new instruction", detail: text(p, "directive") };
    case "subagent.spawned":
      return { text: `Asked ${text(p, "agent") || "a helper"} to help`, detail: text(p, "task") };
    case "subagent.completed": {
      const who = sentence(text(p, "agent") || "the helper");
      return p.ok === false ? { text: `${who} failed`, detail: text(p, "error") } : { text: `${who} finished` };
    }
    case "task.completed":
      return { text: "Finished" };
    case "task.failed":
      return { text: "Failed", detail: text(p, "error", "reason") };
    case "task.abandoned":
      return { text: "Broken off", detail: text(p, "reason") };
  }
  // A problem is always told, also one this has no words for.
  return toneOf(e.kind) === "bad" ? plainly(e) : null;
}

/** Any event in words. One without a summary of its own is called by its kind, and its
 *  subject says what it was about. */
export function plainly(e: AgentEvent): { text: string; detail?: string } {
  const said = summarize(e);
  if (!e.kind || (said !== e.kind && said !== e.subject)) return { text: sentence(said) };
  return { text: sentence(e.kind.replace(/[._]/g, " ")), detail: said === e.kind ? undefined : said };
}

const failed = (e: AgentEvent) =>
  toneOf(e.kind) === "bad" ||
  (e.kind === "tool.result" && !!e.payload?.error) ||
  (e.kind === "policy.decision" && e.payload?.allow === false) ||
  (e.kind === "subagent.completed" && e.payload?.ok === false);

export function stepOf(e: AgentEvent, i: number, said: Pick<Step, "text" | "detail">): Step {
  return { key: e.seq != null ? `s${e.seq}` : e.id || `r${i}`, ts: e.ts_unix_ms, ...said, bad: failed(e) };
}

export const inOrder = (events: AgentEvent[]) => [...events].sort((a, b) => num(a.seq) - num(b.seq));

export function storyOf(arc: AgentEvent[]): Step[] {
  return inOrder(arc).flatMap((e, i) => {
    const said = tell(e);
    return said ? [stepOf(e, i, said)] : [];
  });
}

const ENDS = new Set(["task.completed", "task.failed", "task.abandoned"]);

export function runIsLive(arc: AgentEvent[]): boolean {
  return arc.length > 0 && !arc.some((e) => ENDS.has(e.kind ?? ""));
}

/** Read from the run's own events, so a pause from a terminal shows here too. */
export function runPaused(arc: AgentEvent[]): boolean {
  let paused = false;
  for (const e of inOrder(arc)) {
    if (e.kind === "run.paused" || e.kind === "run.stepped") paused = true;
    else if (e.kind === "run.resumed") paused = false;
  }
  return paused;
}

/** The word for a run that is not simply done. A finished run needs none. */
export function runBadge(status = ""): { word: string; tone: BadgeTone } | null {
  switch (status.toLowerCase()) {
    case "":
    case "completed":
      return null;
    case "running":
      return { word: "Running", tone: "accent" };
    case "paused":
      return { word: "Paused", tone: "warn" };
    case "failed":
    case "error":
      return { word: "Failed", tone: "bad" };
    case "abandoned":
      return { word: "Broken off", tone: "bad" };
    case "cancelled":
    case "canceled":
    case "halted":
      return { word: "Stopped", tone: "neutral" };
    default:
      return { word: sentence(status.replace(/_/g, " ")), tone: "neutral" };
  }
}
