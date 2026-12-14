// V2 detail rows — a label and the value beside it.
//
// WHY THIS EXISTS
//
// The AgentDetail surface printed its facts with one hand-written row (`Row`
// in `features/agents/components/agentdetail/shared.tsx`): a fixed label
// column, the value beside it, and NOTHING at all when the value is empty.
// Six panels move up one per slice (V2-3e-7c … 7h) and every one of them
// prints facts that way, so a copy per panel would be six copies of the same
// rule about when a fact is worth printing.
//
// The original left the feature in V2-3e-7e: the Mind tab was its last caller,
// and the file it lived in now holds only what `DiagTab` still imports.
//
// THE RULE THE ROW CARRIES
//
// An empty value is not printed: `null`, `undefined` and `""` all mean "the
// daemon did not say", and a row that says nothing is a row the operator has
// to read past. A zero is NOT empty — `0` is an answer, and a row that
// swallowed it would report a fact as missing.
import * as React from "react";
import { cn } from "@/app/utils";

/**
 * One labelled fact.
 *
 * Renders nothing when the value is absent, so a caller can print a fact it
 * may not have without branching on it.
 */
export function DetailRow({
  label,
  value,
  className,
}: {
  label: string;
  value: React.ReactNode;
  className?: string;
}) {
  if (value == null || value === "") return null;
  return (
    <div className={cn("flex gap-row-gap text-xs", className)}>
      <span className="w-28 shrink-0 text-ink-muted">{label}</span>
      <span className="min-w-0 flex-1 break-words text-ink-primary">{value}</span>
    </div>
  );
}
