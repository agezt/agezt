// Who an agent is, by name. The daemon's rows carry slugs; a person knows names.
import * as React from "react";
import { getJSON } from "@/app/api";
import { useConsoleName } from "@/lib/brand";
import { usePolled } from "./poll";

export interface Agents {
  /** The agent's name. An empty slug is the house agent. One that is not on the roster
   *  (removed, or the roster could not be read) keeps its slug. */
  name: (slug?: string) => string;
  /** The slug its face is drawn from: its own if it is an agent, else the house agent's. */
  face: (slug?: string) => string;
}

export function useAgents(): Agents {
  const { name: house } = useConsoleName();
  const agents = usePolled("agents", () => getJSON("/api/agents", {}), 60_000);
  return React.useMemo(() => {
    const names = new Map((agents.data?.profiles ?? []).map((a) => [a.slug, a.name || a.slug]));
    return {
      name: (slug = "") => (slug ? names.get(slug) ?? slug : house),
      face: (slug = "") => (names.has(slug) ? slug : "agezt"),
    };
  }, [agents.data, house]);
}

/** A clock that moves the words for time along. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
