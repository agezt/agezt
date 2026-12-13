import { Waypoints } from "lucide-react";
import { cn } from "@/app/utils";
import { type WorkflowToolAccessSummary } from "@/lib/agentdetailcapability";

// The effective tool permissions, the wake-access summary and the CSV/list/
// override text helpers moved to `lib/agentdetailcapability.ts` in V2-3e-7a
// (R2). What is left here is the one card that draws with them.
export function WorkflowToolAccessCard({ summary }: { summary: WorkflowToolAccessSummary }) {
  const tone =
    summary.tone === "good"
      ? "border-good/30 bg-good/5 text-good"
      : summary.tone === "warn"
        ? "border-warn/30 bg-warn/5 text-warn"
        : summary.tone === "bad"
          ? "border-bad/30 bg-bad/5 text-bad"
          : "border-border bg-card/55 text-muted";
  return (
    <div className={cn("mb-2 flex min-w-0 items-start gap-2 rounded-md border px-2 py-1.5 text-[11px]", tone)}>
      <Waypoints className="mt-0.5 size-3 shrink-0" />
      <div className="min-w-0">
        <div className="font-medium text-foreground/85">{summary.label}</div>
        <div className="truncate text-muted" title={summary.detail}>{summary.detail}</div>
      </div>
    </div>
  );
}
