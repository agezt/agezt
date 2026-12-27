// Who wrote something: an agent by its face and name, you, or a part of the system by
// its plain name.
import * as React from "react";
import { getJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Face } from "@/components/Face";
import { actorSlug } from "./words";

const NOT_AGENTS: Record<string, string> = {
  operator: "you",
  user: "you",
  controlplane: "a command",
  distill: "an automatic summary",
  forge: "the skills",
  governor: "the choice of models",
  "agent-retry": "a new try",
  market: "the marketplace",
  pulse: "the heartbeat",
  resume: "a restart",
  roster: "the list of agents",
  schedule: "the schedules",
  scheduler: "the schedules",
  standing: "the standing orders",
  toolforge: "the tools agents made",
  warden: "the sandbox",
  workboard: "the board",
  workflow: "the workflows",
};

export type AgentNames = ReadonlyMap<string, string>;

/** The agents' names by slug. When they cannot be read, the slug stands in for the name. */
export function useAgentNames(): AgentNames {
  const [names, setNames] = React.useState<AgentNames>(() => new Map());
  React.useEffect(() => {
    let live = true;
    Promise.resolve(getJSON("/api/agents", { limit: "200" })).then(
      (d) => {
        if (live) setNames(new Map((d?.profiles ?? []).map((a) => [a.slug, a.name || a.slug])));
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return names;
}

export function whoName(actor: string | undefined, names: AgentNames): string {
  const slug = actorSlug(actor);
  return names.get(slug) ?? NOT_AGENTS[slug] ?? slug.replace(/^channel-/, "").replace(/^tool\./, "the tool ");
}

export function Who({ actor, names, className }: { actor?: string; names: AgentNames; className?: string }) {
  const slug = actorSlug(actor);
  if (!slug) return null;
  return (
    <span className={cn("inline-flex min-w-0 max-w-full items-center gap-1.5 align-bottom", className)} title={actor !== slug ? actor : undefined}>
      {names.has(slug) && <Face slug={slug} size={18} />}
      <span className="truncate">{whoName(actor, names)}</span>
    </span>
  );
}
