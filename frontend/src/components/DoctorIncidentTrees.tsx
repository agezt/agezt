// The repairs, one line each: who, how it stands, and the last thing that happened.
import { Badge, Button } from "@/components/ui/v2/button";
import { Face } from "@/components/Face";
import type { Agents } from "@/components/v2/observe/people";
import { moment, plural } from "@/components/v2/observe/words";
import { doctorIncidentSteps, type DoctorIncidentTree } from "@/lib/autonomy";
import { laterStep, repairState, repairStep } from "@/lib/repair";

export function DoctorIncidentTrees({
  trees,
  agents,
  now,
  onOpenIncident,
}: {
  trees: DoctorIncidentTree[];
  agents: Agents;
  now: number;
  onOpenIncident: (incidentId: string) => void;
}) {
  return (
    <ul aria-label="Repairs" className="divide-y divide-line-subtle">
      {trees.map((tree) => {
        const steps = doctorIncidentSteps(tree).sort((a, b) => laterStep(b, a));
        const state = repairState(steps);
        const who = agents.name(tree.rootAgent);
        return (
          <li key={tree.id} className="flex items-start gap-inline py-row-gap">
            <Face slug={agents.face(tree.rootAgent)} size={32} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1 text-sm font-medium text-ink-primary">
                <span className="min-w-0 break-words">{who}</span>
                <Badge tone={state.tone}>{state.label}</Badge>
              </p>
              <p className="break-words text-sm text-ink-muted">{steps[0] && repairStep(steps[0], agents.name)}</p>
              <p className="text-xs text-ink-muted">
                {[moment(tree.latestTs, now), plural(steps.length, "step")].filter(Boolean).join(", ")}
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onOpenIncident(tree.id)} aria-label={`Open the repair of ${who}`}>
              Open
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
