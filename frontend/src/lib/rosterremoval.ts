import type { AgentImpactResponse } from "@/app/api/types.generated";

export interface AgentRemovalPlanInput {
  standing: string[];
  schedules: string[];
  memories: string[];
  authoredMemories: string[];
  skills: string[];
  configs: string[];
  workspaces?: string[];
  workflowRefs?: string[];
  mailboxMessages?: string[];
  subagents: string[];
  subagentStanding: string[];
  subagentSchedules: string[];
  subagentMemories: string[];
  subagentAuthoredMemories: string[];
  subagentSkills: string[];
  subagentConfigs: string[];
  subagentWorkspaces?: string[];
  subagentWorkflowRefs?: string[];
  subagentMailboxMessages?: string[];
  cascade: { standing: boolean; schedules: boolean; memory: boolean; authored_memory: boolean; skills: boolean; config: boolean; workspace?: boolean; subagents: boolean };
}

export function agentRemovalCascadePreset(mode: "clean_all" | "keep_all"): AgentRemovalPlanInput["cascade"] {
  const enabled = mode === "clean_all";
  return {
    standing: enabled,
    schedules: enabled,
    memory: enabled,
    authored_memory: enabled,
    skills: enabled,
    config: enabled,
    workspace: enabled,
    subagents: enabled,
  };
}

export interface AgentRemovalPlan {
  cleanupPlan: string[];
  keepPlan: string[];
  blockedBySubagents: boolean;
}

export function agentRemovalPlan(input: AgentRemovalPlanInput): AgentRemovalPlan {
  const c = { workspace: false, ...input.cascade };
  const workspaces = input.workspaces || [];
  const workflowRefs = input.workflowRefs || [];
  const mailboxMessages = input.mailboxMessages || [];
  const subagentWorkspaces = input.subagentWorkspaces || [];
  const subagentWorkflowRefs = input.subagentWorkflowRefs || [];
  const subagentMailboxMessages = input.subagentMailboxMessages || [];
  const cleanupPlan = [
    c.standing && input.standing.length > 0 ? `${input.standing.length} standing` : "",
    c.schedules && input.schedules.length > 0 ? `${input.schedules.length} schedule` : "",
    c.memory && input.memories.length > 0 ? `${input.memories.length} private memory` : "",
    c.authored_memory && input.authoredMemories.length > 0 ? `${input.authoredMemories.length} authored shared memory` : "",
    c.skills && input.skills.length > 0 ? `${input.skills.length} skill` : "",
    c.config && input.configs.length > 0 ? `${input.configs.length} config` : "",
    c.config ? "shared config access refs" : "",
    c.workspace && workspaces.length > 0 ? `${workspaces.length} workspace` : "",
    c.subagents && input.subagents.length > 0 ? `${input.subagents.length} sub-agent` : "",
    c.subagents && c.standing && input.subagentStanding.length > 0 ? `${input.subagentStanding.length} sub-agent standing` : "",
    c.subagents && c.schedules && input.subagentSchedules.length > 0 ? `${input.subagentSchedules.length} sub-agent schedule` : "",
    c.subagents && c.memory && input.subagentMemories.length > 0 ? `${input.subagentMemories.length} sub-agent private memory` : "",
    c.subagents && c.authored_memory && input.subagentAuthoredMemories.length > 0 ? `${input.subagentAuthoredMemories.length} sub-agent authored shared memory` : "",
    c.subagents && c.skills && input.subagentSkills.length > 0 ? `${input.subagentSkills.length} sub-agent skill` : "",
    c.subagents && c.config && input.subagentConfigs.length > 0 ? `${input.subagentConfigs.length} sub-agent config` : "",
    c.subagents && c.workspace && subagentWorkspaces.length > 0 ? `${subagentWorkspaces.length} sub-agent workspace` : "",
  ].filter(Boolean);
  const keepPlan = [
    !c.standing && input.standing.length > 0 ? `${input.standing.length} standing` : "",
    !c.schedules && input.schedules.length > 0 ? `${input.schedules.length} schedule` : "",
    !c.memory && input.memories.length > 0 ? `${input.memories.length} private memory` : "",
    !c.authored_memory && input.authoredMemories.length > 0 ? `${input.authoredMemories.length} authored shared memory` : "",
    !c.skills && input.skills.length > 0 ? `${input.skills.length} skill` : "",
    !c.config && input.configs.length > 0 ? `${input.configs.length} config` : "",
    !c.config && (input.configs.length > 0 || input.subagentConfigs.length > 0) ? "shared config access refs" : "",
    !c.workspace && workspaces.length > 0 ? `${workspaces.length} workspace` : "",
    workflowRefs.length > 0 ? `${workflowRefs.length} workflow reference` : "",
    mailboxMessages.length > 0 ? `${mailboxMessages.length} mailbox/audit messages` : "",
    (!c.subagents || !c.standing) && input.subagentStanding.length > 0 ? `${input.subagentStanding.length} sub-agent standing` : "",
    (!c.subagents || !c.schedules) && input.subagentSchedules.length > 0 ? `${input.subagentSchedules.length} sub-agent schedule` : "",
    (!c.subagents || !c.memory) && input.subagentMemories.length > 0 ? `${input.subagentMemories.length} sub-agent private memory` : "",
    (!c.subagents || !c.authored_memory) && input.subagentAuthoredMemories.length > 0 ? `${input.subagentAuthoredMemories.length} sub-agent authored shared memory` : "",
    (!c.subagents || !c.skills) && input.subagentSkills.length > 0 ? `${input.subagentSkills.length} sub-agent skill` : "",
    (!c.subagents || !c.config) && input.subagentConfigs.length > 0 ? `${input.subagentConfigs.length} sub-agent config` : "",
    (!c.subagents || !c.workspace) && subagentWorkspaces.length > 0 ? `${subagentWorkspaces.length} sub-agent workspace` : "",
    subagentWorkflowRefs.length > 0 ? `${subagentWorkflowRefs.length} sub-agent workflow reference` : "",
    subagentMailboxMessages.length > 0 ? `${subagentMailboxMessages.length} sub-agent mailbox/audit messages` : "",
  ].filter(Boolean);
  return { cleanupPlan, keepPlan, blockedBySubagents: input.subagents.length > 0 && !c.subagents };
}

export function agentRemovalImpactSummary(plan: AgentRemovalPlan): string {
  const cleaned = plan.cleanupPlan.length;
  const kept = plan.keepPlan.length;
  const parts = [
    cleaned > 0 ? `${cleaned} cleanup group${cleaned === 1 ? "" : "s"}` : "no cleanup selected",
    kept > 0 ? `${kept} retained group${kept === 1 ? "" : "s"}` : "",
    plan.blockedBySubagents ? "blocked by dependent sub-agent tree" : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

export interface AgentRemovalDecisionSummary {
  label: string;
  detail: string;
  tone: "good" | "warn" | "bad" | "muted";
}

export function agentRemovalDecisionSummary(plan: AgentRemovalPlan): AgentRemovalDecisionSummary {
  if (plan.blockedBySubagents) {
    return {
      label: "removal blocked",
      detail: "dependent sub-agent tree would be orphaned; include it so every descendant retires before this identity is deleted",
      tone: "bad",
    };
  }
  if (plan.keepPlan.length > 0) {
    return {
      label: "remove with retained resources",
      detail: `delete identity · clean ${plan.cleanupPlan.length || 0} group${plan.cleanupPlan.length === 1 ? "" : "s"} · keep ${plan.keepPlan.join(", ")}`,
      tone: "warn",
    };
  }
  if (plan.cleanupPlan.length > 0) {
    return {
      label: "remove and clean owned resources",
      detail: `delete identity · clean ${plan.cleanupPlan.join(", ")}`,
      tone: "good",
    };
  }
  return {
    label: "identity-only removal",
    detail: "delete identity profile only; no dependent cleanup selected",
    tone: "muted",
  };
}

/**
 * The daemon's impact read, in the shape the plan and both dialogs speak.
 *
 * Every field the daemon may omit becomes an empty list rather than a hole: a
 * missing `subagent_skills` is "this identity owns none", which is what the
 * read means, and a plan built from `undefined` would throw on the first
 * `.length`. The legacy page wrote this mapping TWICE — once for retirement,
 * once for removal — and the two copies were the same twenty lines.
 */
export function agentImpactInput(impact: Partial<AgentImpactResponse>): Omit<AgentRemovalPlanInput, "cascade"> {
  return {
    standing: impact.standing_orders || [],
    schedules: impact.schedules || [],
    memories: impact.memories || [],
    authoredMemories: impact.authored_shared_memories || [],
    skills: impact.skills || [],
    configs: impact.configs || [],
    workspaces: impact.workspaces || [],
    workflowRefs: impact.workflow_refs || [],
    mailboxMessages: impact.mailbox_messages || [],
    subagents: impact.subagents || [],
    subagentStanding: impact.subagent_standing_orders || [],
    subagentSchedules: impact.subagent_schedules || [],
    subagentMemories: impact.subagent_memories || [],
    subagentAuthoredMemories: impact.subagent_authored_shared_memories || [],
    subagentSkills: impact.subagent_skills || [],
    subagentConfigs: impact.subagent_configs || [],
    subagentWorkspaces: impact.subagent_workspaces || [],
    subagentWorkflowRefs: impact.subagent_workflow_refs || [],
    subagentMailboxMessages: impact.subagent_mailbox_messages || [],
  };
}

/**
 * What the removal dialog starts with: clean the groups this identity actually
 * owns, leave authored shared memory alone, and follow the sub-agent tree only
 * when there is one.
 *
 * Authored shared memory is the deliberate exception — a record in the shared
 * brain outlives the identity that wrote it, so deleting one is never the
 * default.
 */
export function agentRemovalDefaultCascade(
  input: Omit<AgentRemovalPlanInput, "cascade">,
): AgentRemovalPlanInput["cascade"] {
  const hasSubagents = input.subagents.length > 0;
  const workspaces = input.workspaces || [];
  const subagentWorkspaces = input.subagentWorkspaces || [];
  return {
    standing: input.standing.length > 0,
    schedules: input.schedules.length > 0,
    memory: input.memories.length > 0 || (hasSubagents && input.subagentMemories.length > 0),
    authored_memory: false,
    skills: input.skills.length > 0 || (hasSubagents && input.subagentSkills.length > 0),
    config: input.configs.length > 0 || (hasSubagents && input.subagentConfigs.length > 0),
    workspace: workspaces.length > 0 || (hasSubagents && subagentWorkspaces.length > 0),
    subagents: hasSubagents,
  };
}

/**
 * The items each cleanup toggle stands for, once the sub-agent tree is counted.
 *
 * A toggle that says "3 standing" must mean what it says: with the tree
 * included, the standing orders it would clean are this identity's AND its
 * descendants', so the number and the list both grow together.
 */
export function agentRemovalToggleItems(
  input: Omit<AgentRemovalPlanInput, "cascade">,
  includesSubagents: boolean,
): {
  standing: string[];
  schedules: string[];
  memory: string[];
  authoredMemory: string[];
  skills: string[];
  configs: string[];
  workspaces: string[];
} {
  const withTree = (own: string[], tree: string[] | undefined) =>
    includesSubagents ? [...own, ...(tree || [])] : own;
  return {
    standing: withTree(input.standing, input.subagentStanding),
    schedules: withTree(input.schedules, input.subagentSchedules),
    memory: withTree(input.memories, input.subagentMemories),
    authoredMemory: withTree(input.authoredMemories, input.subagentAuthoredMemories),
    skills: withTree(input.skills, input.subagentSkills),
    configs: withTree(input.configs, input.subagentConfigs),
    workspaces: withTree(input.workspaces || [], input.subagentWorkspaces),
  };
}

