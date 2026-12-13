// The AgentDetail surface's shared vocabulary — the daemon-row mirrors the six
// tabs read, the tab model, and the two rules the whole surface writes with.
//
// WHY THIS EXISTS
//
// V2-3e-7a moves the AgentDetail surface's RULES up out of
// `features/agents/components/agentdetail/`. `src/boundaries.test.ts` holds R2 —
// `components/` and `lib/` may not import a feature — so a V2 AgentDetail could
// not reach the row shapes, the tab model or the `/api/agents/edit` payload that
// still sat under `features/agents`. The same copy now serves both shells.
//
// WHAT MOVED HERE
//
// The fifteen row mirrors, `EMPTY_BOARD_MESSAGES`, `DetailTab` + `PRIMARY_TABS`,
// `editableAgentProfile` and `tabCount`. Every row mirror is still spelled as an
// access into the generated catalog, so a field the daemon renames is a compile
// error in the browser, the way it already is in the daemon.
//
// WHAT DID NOT MOVE
//
// The eleven components and the `TABS` label/icon table stay in
// `features/agents/components/agentdetail/shared.tsx`: a table of icon
// components is presentation, not a rule.

import { type AgentProfile } from "@/lib/agentshared";
import { type ApiOrder, type ApiSchedule } from "@/lib/fleet";
import { type MemoryRecord, type SkillLite } from "@/lib/agentdetail";
import type {
  AgentCapabilitiesResponseConfigEntriesItem,
  AgentCapabilitiesResponseGovernance,
  AgentCapabilitiesResponsePermissionsItem,
  AgentCapabilitiesResponseWakeAccess,
  AgentPermissionsResponse,
  AgentRepairResponse,
  ApprovalsLogResponseApprovalsItem,
  BoardReadResponseMessagesItem,
  EdictLogResponseDecisionsItem,
  EdictStatsResponse,
  RoutingGetResponse,
  ToolListResponseToolsItem,
  ToolLogResponseInvocationsItem,
} from "@/app/api/types.generated";

// Diagnostics row shapes (mirrors of /api/policy_log + /api/tool_log rows).
export type PolicyDecision = {
  ts_unix_ms?: EdictLogResponseDecisionsItem["ts_unix_ms"];
  actor?: EdictLogResponseDecisionsItem["actor"];
  correlation_id?: EdictLogResponseDecisionsItem["correlation_id"];
  tool?: EdictLogResponseDecisionsItem["tool"];
  capability?: EdictLogResponseDecisionsItem["capability"];
  allow?: EdictLogResponseDecisionsItem["allow"];
  reason?: EdictLogResponseDecisionsItem["reason"];
  hard_denied?: EdictLogResponseDecisionsItem["hard_denied"];};
export type ToolInvocation = {
  ts_unix_ms?: ToolLogResponseInvocationsItem["ts_unix_ms"];
  actor?: ToolLogResponseInvocationsItem["actor"];
  correlation_id?: ToolLogResponseInvocationsItem["correlation_id"];
  tool?: ToolLogResponseInvocationsItem["tool"];
  error?: ToolLogResponseInvocationsItem["error"];
  output?: ToolLogResponseInvocationsItem["output"];
  duration_ms?: ToolLogResponseInvocationsItem["duration_ms"];};
export type ApprovalDecision = {
  ts_unix_ms?: ApprovalsLogResponseApprovalsItem["ts_unix_ms"];
  approval_id?: ApprovalsLogResponseApprovalsItem["approval_id"];
  actor?: ApprovalsLogResponseApprovalsItem["actor"];
  correlation_id?: ApprovalsLogResponseApprovalsItem["correlation_id"];
  capability?: ApprovalsLogResponseApprovalsItem["capability"];
  tool?: ApprovalsLogResponseApprovalsItem["tool"];
  reason?: ApprovalsLogResponseApprovalsItem["reason"];
  status?: ApprovalsLogResponseApprovalsItem["status"];
  resolved_by?: ApprovalsLogResponseApprovalsItem["resolved_by"];};
export interface PolicyStats {
  // The daemon's own counters, spelled as accesses into the generated
  // catalog — so a renamed counter is a compile error in the browser, the way
  // it already is in the daemon.
  denial_rate?: EdictStatsResponse["denial_rate"];
  denied?: EdictStatsResponse["denied"];
  hard_denied?: EdictStatsResponse["hard_denied"];
  // allow_rate is the browser's own: the daemon counts denials, and the
  // browser derives the allowance rate from the same row.
  allow_rate?: number;
  allowed?: EdictStatsResponse["allowed"];
  total?: EdictStatsResponse["total"];
}
export type ToolCatalogRow = {
  name: ToolListResponseToolsItem["name"];
  description?: ToolListResponseToolsItem["description"];
  capability?: ToolListResponseToolsItem["capability"];};
// AgentPermissionRow is a capability row as the Diagnostics tab reads it.
export type AgentPermissionRow = {
  name: AgentCapabilitiesResponsePermissionsItem["name"];
  description?: AgentCapabilitiesResponsePermissionsItem["description"];
  capability?: AgentCapabilitiesResponsePermissionsItem["capability"];
  allowed?: AgentCapabilitiesResponsePermissionsItem["allowed"];
  ask?: AgentCapabilitiesResponsePermissionsItem["ask"];
  status?: AgentCapabilitiesResponsePermissionsItem["status"];
  source?: AgentCapabilitiesResponsePermissionsItem["source"];
  reason?: AgentCapabilitiesResponsePermissionsItem["reason"];
  level?: AgentCapabilitiesResponsePermissionsItem["level"];
};

export type AgentPermissionsSnapshot = {
  permissions?: AgentPermissionsResponse["permissions"];
  config_entries?: AgentPermissionsResponse["config_entries"];
  wake_access?: AgentPermissionsResponse["wake_access"];
  governance?: AgentPermissionsResponse["governance"];
  allowed_count?: AgentPermissionsResponse["allowed_count"];
  count?: AgentPermissionsResponse["count"];};

// AgentGovernanceSnapshot is the governance block as the Diagnostics tab reads it.
type AgentGovernanceSnapshot = {
  summary?: AgentCapabilitiesResponseGovernance["summary"];
  risk?: AgentCapabilitiesResponseGovernance["risk"];
  system_enforced?: AgentCapabilitiesResponseGovernance["system_enforced"];
  authority_boundary?: AgentCapabilitiesResponseGovernance["authority_boundary"];
  execution_boundary?: AgentCapabilitiesResponseGovernance["execution_boundary"];
  permission_passport?: AgentCapabilitiesResponseGovernance["permission_passport"];
  tool_policy?: AgentCapabilitiesResponseGovernance["tool_policy"];
  memory_policy?: AgentCapabilitiesResponseGovernance["memory_policy"];
  memory_writes?: AgentCapabilitiesResponseGovernance["memory_writes"];
  trust_ceiling?: AgentCapabilitiesResponseGovernance["trust_ceiling"];
  tool_count?: AgentCapabilitiesResponseGovernance["tool_count"];
  allowed_count?: AgentCapabilitiesResponseGovernance["allowed_count"];
  ask_count?: AgentCapabilitiesResponseGovernance["ask_count"];
  blocked_count?: AgentCapabilitiesResponseGovernance["blocked_count"];
  direct_tools?: AgentCapabilitiesResponseGovernance["direct_tools"];
  ask_tools?: AgentCapabilitiesResponseGovernance["ask_tools"];
  blocked_tools?: AgentCapabilitiesResponseGovernance["blocked_tools"];
  tool_allow_count?: AgentCapabilitiesResponseGovernance["tool_allow_count"];
  tool_deny_count?: AgentCapabilitiesResponseGovernance["tool_deny_count"];
  config_count?: AgentCapabilitiesResponseGovernance["config_count"];
  config_visible_count?: AgentCapabilitiesResponseGovernance["config_visible_count"];
  config_owned_count?: AgentCapabilitiesResponseGovernance["config_owned_count"];
  config_hidden_count?: AgentCapabilitiesResponseGovernance["config_hidden_count"];
  visible_configs?: AgentCapabilitiesResponseGovernance["visible_configs"];
  hidden_configs?: AgentCapabilitiesResponseGovernance["hidden_configs"];
  memory_scope?: AgentCapabilitiesResponseGovernance["memory_scope"];
  max_cost_mc?: AgentCapabilitiesResponseGovernance["max_cost_mc"];
  max_daily_mc?: AgentCapabilitiesResponseGovernance["max_daily_mc"];
  noise_silent_on_success?: AgentCapabilitiesResponseGovernance["noise_silent_on_success"];
  noise_disable_memory_writes?: AgentCapabilitiesResponseGovernance["noise_disable_memory_writes"];
  noise_min_notify_severity?: AgentCapabilitiesResponseGovernance["noise_min_notify_severity"];
  noise_min_notify_interval_sec?: AgentCapabilitiesResponseGovernance["noise_min_notify_interval_sec"];
};

// AgentWakeAccess is the wake-permission block as the Diagnostics tab reads it.
export type AgentWakeAccess = {
  status?: AgentCapabilitiesResponseWakeAccess["status"];
  reason?: AgentCapabilitiesResponseWakeAccess["reason"];
  direct_callable?: AgentCapabilitiesResponseWakeAccess["direct_callable"];
  direct_allowed?: AgentCapabilitiesResponseWakeAccess["direct_allowed"];
  schedule_allowed?: AgentCapabilitiesResponseWakeAccess["schedule_allowed"];
  channel_allowed?: AgentCapabilitiesResponseWakeAccess["channel_allowed"];
  operator_allowed?: AgentCapabilitiesResponseWakeAccess["operator_allowed"];
  delegation_allowed?: AgentCapabilitiesResponseWakeAccess["delegation_allowed"];
  delegation_scope?: AgentCapabilitiesResponseWakeAccess["delegation_scope"];
  delegation_sources?: AgentCapabilitiesResponseWakeAccess["delegation_sources"];
  manager?: AgentCapabilitiesResponseWakeAccess["manager"];
  owner_agent?: AgentCapabilitiesResponseWakeAccess["owner_agent"];
  parent_agent?: AgentCapabilitiesResponseWakeAccess["parent_agent"];
};

// AgentConfigPermissionRow is a config-visibility row as the Diagnostics tab reads it.
export type AgentConfigPermissionRow = {
  key: AgentCapabilitiesResponseConfigEntriesItem["key"];
  rating?: AgentCapabilitiesResponseConfigEntriesItem["rating"];
  visible?: AgentCapabilitiesResponseConfigEntriesItem["visible"];
  owned?: AgentCapabilitiesResponseConfigEntriesItem["owned"];
  source?: AgentCapabilitiesResponseConfigEntriesItem["source"];
  reason?: AgentCapabilitiesResponseConfigEntriesItem["reason"];
  allowed_agents?: AgentCapabilitiesResponseConfigEntriesItem["allowed_agents"];
  excluded_agents?: AgentCapabilitiesResponseConfigEntriesItem["excluded_agents"];
  description?: AgentCapabilitiesResponseConfigEntriesItem["description"];
};

export type AgentWakeResult = {
  accepted?: AgentRepairResponse["accepted"];
  agent?: AgentRepairResponse["agent"];
  correlation_id?: AgentRepairResponse["correlation_id"];};

// Board message (mirror of /api/board rows) for the Comms tab. The read view
// emits ts_unix_ms (not ts_ms) and omits from/to when empty.
export type BoardMessage = {
  id?: BoardReadResponseMessagesItem["id"];
  topic?: BoardReadResponseMessagesItem["topic"];
  from?: BoardReadResponseMessagesItem["from"];
  to?: BoardReadResponseMessagesItem["to"];
  reply_to?: BoardReadResponseMessagesItem["reply_to"];
  text?: BoardReadResponseMessagesItem["text"];
  ts_unix_ms?: BoardReadResponseMessagesItem["ts_unix_ms"];
  help?: BoardReadResponseMessagesItem["help"];
  acked_by?: BoardReadResponseMessagesItem["acked_by"];};
export const EMPTY_BOARD_MESSAGES: BoardMessage[] = [];
// Routing snapshot (mirror of /api/routing) for the Model tab.
export type RoutingInfo = {
  chains?: RoutingGetResponse["chains"];
};
// Six grouped tabs (declutter law): Wiring absorbs triggers+comms, Mind absorbs
// soul+memory+skills+files, Diagnostics absorbs diag+repair.
export type DetailTab =
  | "overview"
  | "activity"
  | "wiring"
  | "mind"
  | "model"
  | "diag";

export const PRIMARY_TABS: DetailTab[] = ["overview", "activity", "wiring", "mind", "model", "diag"];

// editableAgentProfile is the whole `/api/agents/edit` payload: every field the
// daemon's row carries that this surface may write, with the browser's own
// blanks filled, plus whatever the caller patches on top. A second copy of this
// mapping would be a second payload, so the surface writes through this one.
export function editableAgentProfile(profile: AgentProfile, patch: Partial<AgentProfile> = {}) {
  return {
    name: profile.name || "",
    soul: profile.soul || "",
    instructions: profile.instructions || [],
    model: profile.model || "",
    fallbacks: profile.fallbacks || [],
    task_type: profile.task_type || "",
    max_cost_mc: profile.max_cost_mc || 0,
    max_daily_mc: profile.max_daily_mc || 0,
    memory_scope: profile.memory_scope || "",
    workdir: profile.workdir || "",
    owner_agent: profile.owner_agent || "",
    parent_agent: profile.parent_agent || "",
    direct_callable: profile.direct_callable,
    retry_policy: profile.retry_policy,
    health_policy: profile.health_policy,
    self_repair: profile.self_repair,
    noise_policy: profile.noise_policy,
    tool_allow: profile.tool_allow || [],
    tool_deny: profile.tool_deny || [],
    trust_ceiling: profile.trust_ceiling || "",
    execution_profile: profile.execution_profile || "",
    config_overrides: profile.config_overrides || {},
    lifecycle: profile.lifecycle || {},
    tasklist: profile.tasklist || [],
    description: profile.description || "",
    ...patch,
  };
}

// tabCount returns the badge number for a tab (undefined = no badge).
export function tabCount(
  id: DetailTab,
  data: {
    memory: MemoryRecord[] | null;
    skills: SkillLite[] | null;
    orders: ApiOrder[];
    schedules: ApiSchedule[];
    comms: BoardMessage[] | null;
    denials: PolicyDecision[] | null;
    toolErrors: ToolInvocation[] | null;
  },
): number | undefined {
  switch (id) {
    case "wiring":
      return data.orders.length + data.schedules.length + (data.comms?.length || 0);
    case "diag":
      return (data.denials?.length || 0) + (data.toolErrors?.length || 0);
    default:
      return undefined;
  }
}
