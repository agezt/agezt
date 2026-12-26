// What a workflow is started with, for the ones that read it.
import * as React from "react";
import { Button } from "@/components/ui/v2/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Field } from "@/components/ui/v2/field";
import { parseWorkflowInput, type WorkflowInput } from "@/lib/workflowcanvas";

export function WorkflowInputDialog({
  open,
  onOpenChange,
  initial,
  onRun,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the field shows when the dialog opens. */
  initial: string;
  onRun: (text: string, payload: WorkflowInput) => void;
}) {
  const [text, setText] = React.useState(initial);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (!open) return;
    setText(initial);
    setError("");
  }, [open, initial]);

  function run() {
    const input = parseWorkflowInput(text);
    if (input.error) setError(input.error);
    else onRun(text, input.payload);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div>
            <DialogTitle>What does it start with?</DialogTitle>
            <DialogDescription>A step of this workflow reads what it was started with. Give it something to try.</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <Field id="wf-input" label="Input" description="Plain text, or JSON." error={error || undefined}>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={6}
              spellCheck={false}
              className="w-full rounded-control border border-line-control bg-surface-raised px-row-gap py-field-gap font-mono text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={run}>
            Run
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
