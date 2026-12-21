// ACP (Agent Client Protocol) agent discovery — types + helpers for the ACP
// Agents view. The backend (kernel/acpcatalog) detects which ACP coding agents
// are installed on the host; the shapes below are its own rows, narrowed to the
// fields the view reads.
import type { AcpAgentsResponse, AcpAgentsResponseAgentsItem } from "@/app/api/types.generated";

export type ACPAgentStatus = {
  slug: AcpAgentsResponseAgentsItem["slug"];
  name: AcpAgentsResponseAgentsItem["name"];
  bin: AcpAgentsResponseAgentsItem["bin"];
  command: AcpAgentsResponseAgentsItem["command"];
  description: AcpAgentsResponseAgentsItem["description"];
  install?: AcpAgentsResponseAgentsItem["install"];
  docs?: AcpAgentsResponseAgentsItem["docs"];
  installed: AcpAgentsResponseAgentsItem["installed"];
  version?: AcpAgentsResponseAgentsItem["version"];
  path?: AcpAgentsResponseAgentsItem["path"];
  active: AcpAgentsResponseAgentsItem["active"];
};

export type ACPInventory = {
  os: AcpAgentsResponse["os"];
  active_command?: AcpAgentsResponse["active_command"];
  agents: AcpAgentsResponseAgentsItem[];
  installed_count: AcpAgentsResponse["installed_count"];
  missing_count: AcpAgentsResponse["missing_count"];
};

export interface ACPCensus {
  total: number;
  installed: number;
  missing: number;
}

export function acpCensus(inv: ACPInventory | null): ACPCensus {
  const agents = inv?.agents ?? [];
  const installed = agents.filter((a) => a.installed).length;
  return { total: agents.length, installed, missing: agents.length - installed };
}

// acpUsageHint returns the one-line "how do I use this" string for an agent:
// installed agents show how a run/tool delegates to them; missing ones show how
// to install. Pure + tested.
export function acpUsageHint(a: ACPAgentStatus): string {
  if (!a.installed) {
    return a.install ? `Install: ${a.install}` : "Not installed on this host.";
  }
  if (a.active) {
    return "Default ACP agent — the acp_agent tool uses it automatically.";
  }
  return `Use it: acp_agent with agent="${a.slug}".`;
}

// ── the copy and the display rules (V2-3g-4) ───────────────────────────────
//
// The ACP Agents view carried its sentences inline; the V2 surface
// (`components/v2/connect/acp.tsx`) and the legacy page
// (`features/agents/components/ACPAgents.tsx`) both read them here, so the two
// shells cannot drift apart.

export const ACP_TITLE = "ACP Agents";
export const ACP_DESCRIPTION =
  "External coding agents that speak the Agent Client Protocol. Delegate work to any installed one via the acp_agent tool.";
export const ACP_REFRESH_TITLE = "Re-scan host";
export const ACP_EMPTY_TITLE = "No ACP agents in the catalog";
export const ACP_EMPTY_HINT = "The catalog is empty.";
export const ACP_DEFAULT_TITLE = "Configured default ACP agent";
export const ACP_INSTALLED_LABEL = "installed";
export const ACP_MISSING_LABEL = "missing";
export const ACP_COPY_COMMAND_TITLE = "Copy launch command";
export const ACP_COPY_INSTALL_TITLE = "Copy install command";
export const ACP_DOCS_LABEL = "docs";
export const ACP_DOCS_TITLE = "Open docs";
export const ACP_STAT_CATALOG = "catalog";
export const ACP_STAT_INSTALLED = "installed";
export const ACP_STAT_MISSING = "missing";
export const ACP_HOST_TITLE = "Host & usage";
export const ACP_HOST_NO_DEFAULT_SUFFIX = " · no default agent configured";
export const ACP_HOST_DEFAULT_PREFIX = "default: ";
export const ACP_HOST_NO_DEFAULT_HINT =
  "no default configured (set AGEZT_ACP_AGENT_CMD, or pick an installed agent per call)";
export const ACP_HOST_HINT =
  'Any ACP-speaking binary works even if it\'s not in this catalog — set AGEZT_ACP_AGENT_CMD to its launch command. Installed catalog agents can be selected per call with acp_agent agent="<slug>".';

/** The toast after a copy button — "command copied" / "install command copied". */
export function acpCopiedToast(what: string): string {
  return `${what} copied`;
}

/**
 * The host disclosure's summary: "Host & usage", with the one suffix that
 * matters — a host with no default agent configured says so on the line.
 */
export function acpHostSummary(inv: ACPInventory | null): string {
  return ACP_HOST_TITLE + (inv && !inv.active_command ? ACP_HOST_NO_DEFAULT_SUFFIX : "");
}

/** The installed stat turns good only once something is installed. */
export function acpInstalledTone(installed: number): "good" | "muted" {
  return installed > 0 ? "good" : "muted";
}

/** The missing stat turns bad only once something is missing. */
export function acpMissingTone(missing: number): "bad" | "muted" {
  return missing > 0 ? "bad" : "muted";
}
