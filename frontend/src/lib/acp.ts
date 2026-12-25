// The rules of the ACP Agents page. ACP (Agent Client Protocol) is how an agent here hands
// a piece of work to a coding program that is installed on this computer.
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

/** The programs in two groups: installed (the default one first), and the rest. */
export function acpGroups(inv: ACPInventory | null): { installed: ACPAgentStatus[]; others: ACPAgentStatus[] } {
  const agents = inv?.agents ?? [];
  return {
    installed: agents.filter((a) => a.installed).sort((a, b) => Number(b.active) - Number(a.active)),
    others: agents.filter((a) => !a.installed),
  };
}

export const ACP_TITLE = "ACP Agents";
export const ACP_DESCRIPTION = "Coding programs on this computer that your agents can hand work to.";
export const ACP_NO_DEFAULT_HINT =
  "There is no default, so an agent has to say which one it wants. Set AGEZT_ACP_AGENT_CMD to its command in the environment of AGEZT to choose one.";
