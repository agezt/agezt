// V2 workflow create — name the workflow, pick its starting point.
//
// WHY THIS EXISTS
//
// The create flow was a hand-rolled modal (`WorkflowModal`) with a name input
// and a template gallery inside it. The modal implemented its own overlay,
// Escape handling and focus behaviour, and announced nothing to a screen
// reader; the name field was a bare `<input>` with an `aria-label` and no
// error wiring, so the one thing the daemon refuses most often — an illegal
// name — could only be reported as a toast in the corner.
//
// So the create flow moves to the V2 layer:
//
//   - the panel is a Radix Dialog (focus trap, Escape, scroll lock, focus
//     restore, `aria-modal`, the portal);
//   - the name is a `Field`, and the name rule's refusal is shown BESIDE the
//     field — which is the whole point of the field contract
//     (docs/CONSOLE-V2-PLAN.md §3.3);
//   - the template gallery is a group of choices, and the chosen one says so.
//
// THE NAME RULE IS THE DAEMON'S
//
// The rule itself lives in `lib/workflows.ts` (`workflowNameError`), the same
// function the V2 list and the CLI's own check read. This dialog does not
// decide what a legal name is; it shows the answer.
import * as React from "react";
import { Plus, Workflow as WorkflowIcon } from "lucide-react";
import { cn } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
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
import { workflowNameError, type WfTemplate } from "@/lib/workflows";

/**
 * The create flow.
 *
 * It asks for a name and a starting point, and hands both to the caller. The
 * canvas is the caller's business — this form does not open one.
 */
export function WorkflowCreateDialog({
  open,
  onOpenChange,
  templates,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The gallery the daemon offers. */
  templates: WfTemplate[];
  /** Called with the chosen name and the chosen template ("" for a blank canvas). */
  onCreate: (name: string, templateName: string) => void;
}) {
  const [name, setName] = React.useState("");
  const [template, setTemplate] = React.useState("");
  const [attempted, setAttempted] = React.useState(false);

  // A fresh form each time the dialog opens: the previous name must not
  // greet the next workflow.
  React.useEffect(() => {
    if (!open) return;
    setName("");
    setTemplate("");
    setAttempted(false);
  }, [open]);

  const problem = workflowNameError(name);

  function submit() {
    if (problem) {
      setAttempted(true);
      return;
    }
    onCreate(name.trim(), template);
  }

  const chosen = templates.find((t) => t.name === template);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div>
            <DialogTitle>New workflow</DialogTitle>
            <DialogDescription>
              A workflow's name is its permanent handle — the CLI, the schedules and the
              daemon's own routes all address it by name.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="grid gap-block sm:grid-cols-[1fr_220px]">
            <Field
              id="wf-create-name"
              label="Name — permanent handle (lowercase)"
              description="Lowercase letters, digits, dots and dashes."
              error={attempted ? problem || undefined : undefined}
            >
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => setAttempted(true)}
                placeholder="e.g. daily-triage"
                aria-label="Workflow name"
                className="w-full rounded-control border border-line-control bg-surface-sunken px-row-gap py-field-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </Field>
            <div className="flex flex-col gap-field-gap">
              <span className="text-xs font-medium text-ink-primary">Start from</span>
              <TemplatePicker templates={templates} value={template} onChange={setTemplate} />
            </div>
          </div>
          {chosen && (
            <div className="mt-block rounded-control border border-line-default bg-surface-raised p-block text-xs text-ink-muted">
              {chosen.description}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} aria-label="Create workflow">
            <Plus />
            Open canvas
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The template gallery.
 *
 * A blank canvas is a choice too — the first entry, so the operator can say
 * "no template" by clicking rather than by leaving the field alone.
 */
function TemplatePicker({
  templates,
  value,
  onChange,
}: {
  templates: WfTemplate[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-field-gap" role="group" aria-label="Start from template">
      <button
        type="button"
        onClick={() => onChange("")}
        className={cn(
          "flex w-full items-center gap-row-gap rounded-control border px-block py-field-gap text-left text-xs transition-colors",
          value === ""
            ? "border-accent bg-accent/10 text-ink-primary"
            : "border-line-default bg-surface-raised text-ink-muted hover:border-accent/40 hover:text-ink-primary",
        )}
      >
        <Plus className="size-3.5 shrink-0" />
        <span className="min-w-0">
          <span className="block font-semibold">Blank canvas</span>
          <span className="block truncate text-[11px] text-ink-muted">
            Start with one trigger node
          </span>
        </span>
      </button>
      {templates.map((t) => {
        const selected = value === t.name;
        const nodeCount = t.node_count ?? t.workflow?.nodes?.length ?? "?";
        return (
          <button
            key={t.name}
            type="button"
            onClick={() => onChange(t.name)}
            className={cn(
              "flex w-full items-start gap-row-gap rounded-control border px-block py-field-gap text-left text-xs transition-colors",
              selected
                ? "border-accent bg-accent/10 text-ink-primary"
                : "border-line-default bg-surface-raised text-ink-muted hover:border-accent/40 hover:text-ink-primary",
            )}
          >
            <WorkflowIcon className="mt-0.5 size-3.5 shrink-0 text-accent" />
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-row-gap font-semibold">
                <span>{t.title}</span>
                <Badge>{nodeCount} nodes</Badge>
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-ink-muted">
                {t.description}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
