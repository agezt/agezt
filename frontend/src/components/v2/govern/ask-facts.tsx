// What a yes would allow, as short as it can be said and never shorter: the input, what
// it changes, what it touches, who asks. Home and the bell both draw it, and
// `approvableAtAGlance` lets them offer a yes only when nothing here is cut.
import { APPROVAL_GLANCE, approvalToolLine, type PendingApproval } from "@/lib/approvals";
import { cn } from "@/app/utils";

export function AskFacts({ ask, className }: { ask: PendingApproval; className?: string }) {
  const tool = approvalToolLine(ask);
  const input = ask.input ?? "";
  return (
    <div className={cn("mt-1 flex flex-col gap-1 break-words text-xs", className)}>
      {input && (
        <pre className="whitespace-pre-wrap break-all rounded-md bg-surface-inset px-2.5 py-2 font-mono text-xs text-ink-primary">
          {input.length > APPROVAL_GLANCE ? `${input.slice(0, APPROVAL_GLANCE)}…` : input}
        </pre>
      )}
      {!!ask.predicted_effects?.length && <p>It will: {ask.predicted_effects.join("; ")}</p>}
      {!!ask.affected_resources?.length && <p>It touches: {ask.affected_resources.join("; ")}</p>}
      {(ask.actor || tool) && (
        <p>{[ask.actor && `Asked by ${ask.actor}`, tool && `${ask.actor ? "with" : "With"} the tool ${tool}`].filter(Boolean).join(" ")}</p>
      )}
    </div>
  );
}
