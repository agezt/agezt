// V2 workflow copilot — describe the graph, get a graph back.
//
// WHY THIS EXISTS
//
// The copilot was a form inside a hand-rolled modal: `WorkflowModal` was a
// `fixed inset-0` overlay with a panel on top of it, and it implemented the
// overlay, the Escape key, the focus trap and the focus restore by hand —
// none of which it announced (`role="dialog"` was never set, so a screen
// reader said nothing at all about the panel that had just taken over the
// screen).
//
// So the copilot moves to the V2 layer, on a Radix Dialog: the focus trap,
// the Escape handling, the scroll lock, the focus restore, the `aria-modal`
// and the portal are Radix's, and the panel is the console's own glass.
//
// WHAT DID NOT CHANGE
//
// The daemon's two endpoints and their arguments (`/api/workflows/draft` and
// `/api/workflows/refine`), the refusal of an empty description, and the
// promise the copilot makes: the result comes back UNSAVED — the canvas shows
// it for review, Save persists it.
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
      onError(mode === "refine" ? "describe the change first" : "describe the workflow first");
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
    <div className="flex items-end gap-row-gap rounded-control border border-accent/30 bg-surface-raised p-field-gap">
      <Field
        id="wf-copilot-description"
        className="flex-1"
        label={
          canRefine
            ? "Copilot — describe a change to refine the current canvas, or a whole new workflow to replace it (unsaved until you Save)"
            : "Copilot — describe what this workflow should do; the draft replaces the canvas (unsaved until you Save)"
        }
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            canRefine
              ? "e.g. add an approval step before the notify, and make the cron daily at 07:30"
              : "e.g. every morning at 09:00 fetch https://example.com/status, and if it doesn't contain OK, ask me for approval and then notify the team"
          }
          aria-label="Copilot description"
          rows={2}
          className="w-full rounded-control border border-line-control bg-surface-sunken px-row-gap py-field-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        />
      </Field>
      {canRefine && (
        <Button
          size="sm"
          variant="primary"
          onClick={() => send("refine")}
          disabled={busy}
          aria-label="Refine with copilot"
        >
          <Sparkles className={cn(busy && "animate-pulse")} />
          {busy ? "Working…" : "Refine canvas"}
        </Button>
      )}
      <Button
        size="sm"
        variant={canRefine ? "ghost" : "primary"}
        onClick={() => send("draft")}
        disabled={busy}
        aria-label="Draft with copilot"
      >
        {!canRefine && <Sparkles className={cn(busy && "animate-pulse")} />}
        {busy ? "Working…" : canRefine ? "Draft fresh" : "Draft onto canvas"}
      </Button>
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
            <DialogTitle>Workflow copilot</DialogTitle>
            <DialogDescription>
              Describe what the workflow should do. The daemon's copilot designs a validated
              graph — what it returns is UNSAVED, so the canvas shows it for review and Save
              persists it.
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
