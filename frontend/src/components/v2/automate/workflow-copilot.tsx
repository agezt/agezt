// Describe a workflow in words and get it drawn. What comes back is not saved: it is put
// on the canvas to be looked at.
import * as React from "react";
import { Sparkles } from "lucide-react";
import { cn } from "@/app/utils";
import { postJSON } from "@/app/api";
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
import type { Wf } from "@/lib/workflows";

/**
 * The copilot form.
 *
 * It is the BODY of the dialog, and it is exported on its own so it can be
 * rendered inside the canvas (and so the behaviour can be tested without a
 * portal).
 */
export function WorkflowCopilotForm({
  name,
  graph,
  onDraft,
  onError,
}: {
  name: string;
  /** the current canvas graph; when it has more than the trigger, Refine is offered */
  graph?: Wf;
  onDraft: (wf: Wf) => void;
  onError: (msg: string) => void;
}) {
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const canRefine = (graph?.nodes?.length ?? 0) > 1;

  async function send(mode: "draft" | "refine") {
    const description = text.trim();
    if (!description) {
      onError(mode === "refine" ? "Say first what should change" : "Say first what it should do");
      return;
    }
    setBusy(true);
    try {
      const res =
        mode === "refine"
          ? await postJSON("/api/workflows/refine", {
              workflow: graph,
              instruction: description,
            })
          : await postJSON("/api/workflows/draft", { description, name });
      if (!res.workflow) throw new Error("the copilot returned no workflow");
      onDraft(res.workflow);
      setText("");
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-row-gap">
      <Field
        id="wf-copilot-description"
        label={
          canRefine
            ? "What should change? Or describe a whole new workflow to replace this one."
            : "What should it do? The draft replaces what is on the canvas."
        }
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            canRefine
              ? "Ask me before the message is sent, and start it every day at 07:30"
              : "Every morning at 09:00 fetch https://example.com/status, and if it doesn't contain OK, ask me for approval and then notify the team"
          }
          aria-label="Copilot description"
          rows={4}
          className="w-full rounded-control border border-line-control bg-surface-raised px-row-gap py-field-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        />
      </Field>
      <div className="flex flex-wrap gap-field-gap">
      {canRefine && (
        <Button
          size="sm"
          variant="primary"
          onClick={() => send("refine")}
          disabled={busy}
          aria-label="Refine with copilot"
        >
          <Sparkles className={cn("size-4", busy && "animate-pulse")} />
          {busy ? "Working…" : "Change this one"}
        </Button>
      )}
      <Button
        size="sm"
        variant={canRefine ? "secondary" : "primary"}
        onClick={() => send("draft")}
        disabled={busy}
        aria-label="Draft with copilot"
      >
        {!canRefine && <Sparkles className={cn("size-4", busy && "animate-pulse")} />}
        {busy ? "Working…" : canRefine ? "Draw a new one" : "Draw it"}
      </Button>
      </div>
    </div>
  );
}

/**
 * The copilot, in a dialog.
 *
 * The dialog is what replaced the hand-rolled modal: the overlay, the focus
 * trap, the Escape key and the focus restore are Radix's now.
 */
export function WorkflowCopilotDialog({
  open,
  onOpenChange,
  name,
  graph,
  onDraft,
  onError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  graph?: Wf;
  onDraft: (wf: Wf) => void;
  onError: (msg: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div>
            <DialogTitle>Describe the workflow</DialogTitle>
            <DialogDescription>
              Say what it should do, and it is drawn on the canvas. Nothing is saved until you save it.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <WorkflowCopilotForm
            name={name}
            graph={graph}
            onDraft={(wf) => {
              onDraft(wf);
              onOpenChange(false);
            }}
            onError={onError}
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
