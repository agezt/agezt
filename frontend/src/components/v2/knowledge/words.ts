// The journal's kinds and authors in plain words. Pure.
import type { JournalEvent } from "@/lib/knowledge";

/** What happened, for the kinds people meet most. The rest are read off their own name. */
const KIND_WORDS: Record<string, string> = {
  "agent.retry": "Trying again",
  "approval.denied": "You said no",
  "approval.granted": "You said yes",
  "approval.requested": "Asked for your approval",
  "approval.timeout": "Nobody answered in time",
  "budget.ceiling_set": "Changed the spending limit",
  "budget.consumed": "Spent money",
  "budget.exceeded": "Reached a spending limit",
  "budget.near_limit": "Close to a spending limit",
  "budget.unpriced": "Used a model without a known price",
  "assure.verdict": "Checked an answer",
  "briefing.sent": "Wrote to you",
  "channel.answered": "Answered a message",
  "channel.error": "A channel had a problem",
  "channel.inbound": "Got a message",
  "channel.outbound": "Sent a message",
  "code.executed": "Ran code",
  "context.compacted": "Shortened a long conversation",
  "context.selection": "Chose what to read first",
  halt: "Everything was stopped",
  "intent.interpreted": "Read what was asked",
  "llm.reasoning": "The model thought it over",
  "llm.request": "Asked a model",
  "llm.response": "A model answered",
  "llm.token": "A model is writing",
  "market.pack.installed": "Installed a pack",
  "market.pack.uninstalled": "Removed a pack",
  "market.source.added": "Added a marketplace",
  "market.source.removed": "Removed a marketplace",
  "market.synced": "Read a marketplace",
  "memory.cleaned": "Cleared out weak notes",
  "memory.consolidated": "Merged similar notes",
  "memory.forgotten": "Forgot a note",
  "memory.profiled": "Updated what it knows about you",
  "memory.promoted": "Shared a note",
  "memory.pruned": "Deleted old notes for good",
  "memory.retrieved": "Looked up its notes",
  "memory.superseded": "Replaced a note",
  "memory.written": "Wrote a note",
  "netguard.blocked": "Blocked a network address",
  "op.completed": "Carried out a command",
  "op.failed": "A command failed",
  "op.invoked": "Got a command",
  "policy.changed": "Changed a rule",
  "policy.decision": "Checked a rule",
  "prompt_injection.warned": "Spotted a suspicious instruction",
  "provider.fallback": "Switched to a backup model",
  "provider.retry": "Asked the model again",
  "pulse.tick": "The heartbeat looked around",
  "rate.limited": "A provider asked to slow down",
  "reflection.completed": "Finished a reflection",
  resume: "Work was started again",
  "roster.created": "Added an agent",
  "roster.removed": "Removed an agent",
  "roster.updated": "Changed an agent",
  "routing.decision": "Chose a model",
  "run.steered": "Somebody added a word",
  "schedule.fired": "A schedule started work",
  "skill.activated": "Read a skill",
  "skill.created": "Learned a skill",
  "skill.promoted": "Took a skill into use",
  "skill.quarantined": "Switched a skill off",
  "standing.created": "Added a standing order",
  "standing.fired": "A standing order started work",
  "subagent.completed": "A helper finished",
  "subagent.spawned": "Started a helper",
  "system.anomaly": "Something looked wrong",
  "task.abandoned": "Work was given up",
  "task.completed": "Finished work",
  "task.failed": "Work failed",
  "task.received": "Took on work",
  "tool.invoked": "Used a tool",
  "tool.result": "A tool answered",
  "warden.executed": "Ran a program",
  "warden.limit_exceeded": "Stopped a program that used too much",
  "warden.profile_downgraded": "Ran a program with less protection",
  "workflow.completed": "A workflow finished",
  "workflow.failed": "A workflow failed",
  "workflow.node": "A workflow did a step",
  "workflow.started": "A workflow started",
  "worldmodel.entity.upserted": "Learned about something",
  "worldmodel.forgotten": "Forgot a person, thing or link",
  "worldmodel.relation.upserted": "Learned how things connect",
  "worldmodel.retrieved": "Looked up people and things",
};

/** The first letter in capitals, unless the text starts with a name spelled its own way. */
export function capital(text: string): string {
  if (/^\S*[_./]\S/.test(text)) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function kindWords(kind?: string): string {
  if (!kind) return "Something happened";
  return KIND_WORDS[kind] ?? capital(kind.replace(/[._]+/g, " "));
}

/**
 * One entry as a sentence. The daemon's summary leads; a kind it has no summary for says
 * what kind it is and what it was about.
 */
export function eventSentence(e: JournalEvent): string {
  if (e.kind === "halt" && e.data?.shutdown) return "AGEZT was closed";
  if (e.kind === "task.failed" && e.data?.reason === "canceled") return "Stopped before it was done";
  if (e.kind === "info") {
    if (e.subject === "run.suspending") return "Put the work aside to end";
    if (e.subject === "run.resumed") return "Went on with work from before the restart";
    return "Made a note";
  }
  // `summarize` falls back to the bare kind, which is no sentence.
  if (!e.note || e.note === e.kind) {
    // A subject with a dot is an address inside AGEZT, such as "governor.budget".
    return e.subject && e.subject !== e.kind && !/[.:]/.test(e.subject) ? `${kindWords(e.kind)}: ${e.subject}` : kindWords(e.kind);
  }
  // What a person asked for is shown as they wrote it.
  if (e.kind === "task.received") return capital(e.note);
  return capital(e.note.replace(" — ", ": "));
}

/** "Today", "Yesterday", "Tuesday 23 December". */
export function dayTitle(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  if (d.toDateString() === new Date(now).toDateString()) return "Today";
  if (d.toDateString() === new Date(now - 86_400_000).toDateString()) return "Yesterday";
  return d.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" });
}

/** The daemon signs with "slug" or "slug:run id"; the run is not part of the name. */
export function actorSlug(actor?: string): string {
  const raw = (actor ?? "").trim();
  // Work for no agent in particular signs with the ID of its run.
  if (raw.startsWith("agent-run-") || raw === "kernel") return "agezt";
  const cut = raw.indexOf(":");
  return cut > 0 ? raw.slice(0, cut) : raw;
}

/** "3 notes", "1 note". */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
