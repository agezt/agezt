import { agentIdentityKind, type AgentProfile } from "@/lib/agentshared";
import { agentNeedsRepair } from "@/lib/fleet";
import { agentSchedulePressurePassport, systemGuardianSafetySummary } from "@/lib/rosterguardians";

/**
 * How many roster rows a surface draws at once. `/api/agents` has no cursor, so
 * the whole roster arrives in one read — the window keeps a big fleet from
 * ballooning the DOM, and a footer grows it client-side. Cross-agent rollups
 * (the census counts, mailbox and schedule pressure) always use the FULL list,
 * never the window.
 *
 * One constant, both shells: a window that only one surface reads is a window
 * that can drift away from the other one's.
 */
export const ROSTER_ROW_WINDOW = 60;

/**
 * The buckets the roster filters by, in the order it draws them, with the word
 * each one wears. An empty bucket is not a choice, so only "All" is always
 * offered — the count decides whether the chip exists at all.
 */
const ROSTER_FILTER_LABELS: [RosterFilter, string][] = [
  ["all", "All"],
  ["attention", "Needs a look"],
  ["direct", "Yours"],
  ["subagents", "Helpers"],
  ["system", "Built-in"],
  ["repair", "Needs repair"],
  ["mailbox", "Has messages"],
  ["paused", "Paused"],
  ["graveyard", "Retired"],
];

/**
 * Every bucket the roster offers, with the number of identities it would show.
 *
 * The count is `filterAgentRoster`'s own answer rather than a second rule that
 * tries to agree with it: the legacy page counted "paused" as `!p.enabled`,
 * which is true for a profile whose `enabled` is simply absent, while the
 * filter asks `enabled === false` — so a chip could promise a row the bucket
 * did not contain. One rule answers both questions here.
 */
export function rosterFilterBuckets(
  profiles: AgentProfile[],
  mailboxCounts: Record<string, number> = {},
  schedulePressure: Record<string, ReturnType<typeof agentSchedulePressurePassport>> = {},
): { id: RosterFilter; label: string; count: number }[] {
  return ROSTER_FILTER_LABELS.filter(([id]) => id === "all" || filterAgentRoster(profiles, id, mailboxCounts, schedulePressure).length > 0).map(
    ([id, label]) => ({ id, label, count: filterAgentRoster(profiles, id, mailboxCounts, schedulePressure).length }),
  );
}

export function sortAgentRoster(profiles: AgentProfile[]): AgentProfile[] {
  return [...profiles].sort((a, b) => {
    const ar = agentRosterRank(a);
    const br = agentRosterRank(b);
    for (let i = 0; i < ar.length; i++) {
      if (ar[i] !== br[i]) return ar[i] < br[i] ? -1 : 1;
    }
    return a.slug.localeCompare(b.slug);
  });
}

export type RosterFilter = "all" | "attention" | "direct" | "subagents" | "system" | "repair" | "mailbox" | "graveyard" | "paused";

function agentNeedsAttention(
  profile: AgentProfile,
  mailboxCounts: Record<string, number> = {},
  schedulePressure: Record<string, ReturnType<typeof agentSchedulePressurePassport>> = {},
): boolean {
  if (profile.retired) return false;
  const mailbox = mailboxCounts[profile.slug.toLowerCase()] || mailboxCounts[profile.slug] || 0;
  const pressure = schedulePressure[profile.slug];
  return (
    agentNeedsRepair(profile) ||
    mailbox > 0 ||
    systemGuardianSafetySummary(profile).startsWith("review:") ||
    !!pressure?.frequent
  );
}

export function filterAgentRoster(
  profiles: AgentProfile[],
  filter: RosterFilter,
  mailboxCounts: Record<string, number> = {},
  schedulePressure: Record<string, ReturnType<typeof agentSchedulePressurePassport>> = {},
): AgentProfile[] {
  if (filter === "all") return profiles;
  return profiles.filter((p) => {
    if (filter === "attention") return agentNeedsAttention(p, mailboxCounts, schedulePressure);
    if (filter === "direct") return !p.retired && agentIdentityKind(p) === "custom";
    if (filter === "subagents") return !p.retired && agentIdentityKind(p) === "subagent";
    if (filter === "system") return !p.retired && agentIdentityKind(p) === "system";
    if (filter === "repair") return !p.retired && agentNeedsRepair(p);
    if (filter === "mailbox") return !p.retired && (mailboxCounts[p.slug.toLowerCase()] || mailboxCounts[p.slug] || 0) > 0;
    if (filter === "graveyard") return !!p.retired;
    if (filter === "paused") return p.enabled === false && !p.retired;
    return true;
  });
}

function agentRosterRank(p: AgentProfile): [number, number, number] {
  const lifecycle = p.retired ? 4 : p.enabled === false ? 3 : 0;
  const identity = agentIdentityKind(p);
  const kind = identity === "system" ? 0 : identity === "subagent" ? 2 : 1;
  return [lifecycle, kind, p.slug ? 0 : 1];
}
