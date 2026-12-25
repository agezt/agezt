// What the conversation calls its agents.
import { useAgents } from "@/components/v2/observe/people";

/** The face of the console's own assistant, which has no agent record. */
export const HOUSE_FACE = "agezt";

/** The name behind a slug: "" is the console's own assistant, under the console's name.
 *  Until the agents are read, or if they cannot be, a slug stands for itself. */
export function useAgentNames(): (slug?: string) => string {
  return useAgents().name;
}
