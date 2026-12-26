// Who took a step of a repair, and how the step ended.
import { Badge, type BadgeTone } from "@/components/ui/v2/button";
import {
  doctorIncidentPhase,
  doctorIncidentSourceLabel,
  type AutonomyItem,
  type DoctorIncidentPhaseTone,
} from "@/lib/autonomy";

const TONE: Record<DoctorIncidentPhaseTone, BadgeTone> = {
  accent: "accent",
  warn: "warn",
  good: "good",
  bad: "bad",
  muted: "neutral",
};

export function IncidentBadges({
  item,
}: {
  item: Pick<AutonomyItem, "subject" | "phase" | "mode"> | null | undefined;
}) {
  const phase = doctorIncidentPhase(item);
  return (
    <>
      <Badge>{doctorIncidentSourceLabel(item)}</Badge>
      {phase && <Badge tone={TONE[phase.tone]}>{phase.label}</Badge>}
    </>
  );
}
