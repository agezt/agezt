// The AgentDetail surface's comms rules — the mailbox subjects an agent answers,
// the two wake-arm refusals, and the board-message selectors the Comms tab
// draws with.
//
// WHY THIS EXISTS
//
// V2-3e-7a moves the AgentDetail surface's RULES up out of
// `features/agents/components/agentdetail/`, because R2 forbids `components/`
// and `lib/` from importing a feature. Every rule here is pure; the Comms tab
// draws with them and a V2 tab will draw with the same ones.
//
// WHAT DID NOT MOVE
//
// `CommsTab` and `CommsCausalityLineage` stay in
// `features/agents/components/agentdetail/comms.tsx` — a tab is presentation.

import { type AgentProfile } from "@/lib/agentshared";
import { type ApiOrder } from "@/lib/fleet";
import { type AgentWakeAccess, type BoardMessage } from "@/lib/agentdetailshared";
import { agentManagedSubagent } from "@/lib/agentdetailcapability";

export function agentMailboxSubjects(slug: string): {
  kind: "dm" | "help" | "broadcast";
  label: string;
  subject: string;
}[] {
  const s = slug.trim();
  if (!s) return [];
  return [
    { kind: "dm", label: "DM", subject: `board.dm.${s}` },
    { kind: "help", label: "Help", subject: `board.help.${s}` },
    { kind: "broadcast", label: "Broadcast", subject: "board.broadcast" },
  ];
}

export function mailboxSubjectBinding(
  orders: ApiOrder[],
  subject: string,
): ApiOrder | undefined {
  return orders.find((o) =>
    (o.triggers || []).some((t) => t.type === "event" && t.subject === subject),
  );
}


export function mailboxWakeArmIssue(
  profile: Pick<AgentProfile, "enabled" | "retired" | "kind" | "managed" | "direct_callable" | "parent_agent" | "owner_agent">,
  access?: Pick<AgentWakeAccess, "channel_allowed" | "manager" | "reason">,
): string {
  if (profile.retired) return "revive this agent before arming mailbox wake";
  if (profile.enabled === false) return "resume this agent before arming mailbox wake";
  if (access && access.channel_allowed === false) {
    const owner = access.manager || profile.parent_agent || profile.owner_agent;
    return owner
      ? `channel wake blocked; arm mailbox wake on ${owner}`
      : access.reason || "channel wake is blocked for this agent";
  }
  if (agentManagedSubagent(profile)) {
    const owner = profile.parent_agent || profile.owner_agent;
    return owner
      ? `managed sub-agent; arm mailbox wake on ${owner}`
      : "managed sub-agent; only its parent/owner can wake it";
  }
  return "";
}

export function operatorWakeIssue(
  profile: Pick<AgentProfile, "enabled" | "retired" | "kind" | "managed" | "direct_callable" | "parent_agent" | "owner_agent">,
): string {
  if (profile.retired) return "revive this agent before waking it";
  if (profile.enabled === false) return "resume this agent before waking it";
  if (agentManagedSubagent(profile)) {
    const owner = profile.parent_agent || profile.owner_agent;
    return owner
      ? `managed sub-agent; wake ${owner} instead`
      : "managed sub-agent; only its parent/owner can wake it";
  }
  return "";
}


// agentBoardMessages is the agent's mailbox: the board messages it sent, was
// addressed, or received as a broadcast/ack — its communication trail with the
// rest of the fleet.
export function agentBoardMessages(
  messages: BoardMessage[],
  slug: string,
): BoardMessage[] {
  const s = slug.trim().toLowerCase();
  return messages
    .filter((m) => {
      const from = (m.from || "").trim().toLowerCase();
      const to = (m.to || "").trim().toLowerCase();
      const acked = (m.acked_by || []).some(
        (a) => a.trim().toLowerCase() === s,
      );
      return from === s || to === s || m.to === "*" || acked;
    })
    .sort((a, b) => (b.ts_unix_ms || 0) - (a.ts_unix_ms || 0));
}

export function messageAckedBy(m: BoardMessage, slug: string): boolean {
  const s = slug.trim().toLowerCase();
  return (m.acked_by || []).some((a) => a.trim().toLowerCase() === s);
}

export function messageAckedByLabel(m: Pick<BoardMessage, "acked_by">): string {
  return (m.acked_by || []).map((a) => a.trim()).filter(Boolean).join(", ");
}

export function waitingForAgent(
  messages: BoardMessage[],
  slug: string,
): BoardMessage[] {
  const s = slug.trim().toLowerCase();
  const answered = new Set(
    messages.filter((m) => m.reply_to).map((m) => m.reply_to as string),
  );
  return messages.filter((m) => {
    if (!m.id || m.reply_to || answered.has(m.id) || messageAckedBy(m, slug))
      return false;
    const from = (m.from || "").trim().toLowerCase();
    const to = (m.to || "").trim().toLowerCase();
    return to === s || (m.to === "*" && from !== s);
  });
}

export interface AgentInboxPrioritySummary {
  direct: number;
  broadcast: number;
  help: number;
  replied: number;
  stale: number;
  waiting: number;
  label: string;
  detail: string;
  tone: "good" | "warn" | "muted";
}

export function agentInboxPrioritySummary(
  messages: BoardMessage[],
  slug: string,
  nowMs = Date.now(),
): AgentInboxPrioritySummary {
  const s = slug.trim().toLowerCase();
  const waiting = waitingForAgent(messages, slug);
  const direct = waiting.filter((m) => (m.to || "").trim().toLowerCase() === s).length;
  const broadcast = waiting.filter((m) => m.to === "*").length;
  const help = waiting.filter((m) => m.help).length;
  const replied = messages.filter((m) => {
    if (!m.reply_to) return false;
    const from = (m.from || "").trim().toLowerCase();
    const to = (m.to || "").trim().toLowerCase();
    return from === s || to === s;
  }).length;
  const staleCutoff = nowMs - 24 * 60 * 60 * 1000;
  const stale = waiting.filter((m) => (m.ts_unix_ms || nowMs) < staleCutoff).length;
  const parts = [
    direct ? `${direct} direct` : "",
    broadcast ? `${broadcast} broadcast` : "",
    help ? `${help} help` : "",
    replied ? `${replied} replied` : "",
    stale ? `${stale} stale` : "",
  ].filter(Boolean);
  return {
    direct,
    broadcast,
    help,
    replied,
    stale,
    waiting: waiting.length,
    label: waiting.length > 0 ? `${waiting.length} waiting` : "inbox clear",
    detail: parts.length > 0 ? parts.join(" · ") : "no waiting direct, broadcast, help, replied, or stale messages",
    tone: stale > 0 || help > 0 ? "warn" : waiting.length > 0 ? "warn" : replied > 0 ? "muted" : "good",
  };
}
