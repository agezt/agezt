// The form for a new workflow: its name and what to start from.
import * as React from "react";
import { cn } from "@/app/utils";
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
import { Input } from "@/components/ui/v2/input";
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
              The name stays: schedules, agents and the command line call it by that.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="grid gap-block">
            <Field
              id="wf-create-name"
              label="Name"
              description="Lowercase letters, digits, dots and dashes."
              error={attempted ? problem || undefined : undefined}
            >
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => setAttempted(true)}
                placeholder="daily-triage"
                aria-label="Workflow name"
              />
            </Field>
            <div className="flex flex-col gap-field-gap">
              <span className="text-xs font-medium text-ink-primary">Start from</span>
              <TemplatePicker templates={templates} value={template} onChange={setTemplate} />
            </div>
          </div>
          {chosen && (
            <div className="mt-block text-sm text-ink-muted">
              {chosen.description}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} aria-label="Create workflow">
            Open the canvas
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
    <div className="grid gap-field-gap sm:grid-cols-2" role="group" aria-label="Start from template">
      <button
        type="button"
        aria-pressed={value === ""}
        onClick={() => onChange("")}
        className={cn(
          "flex w-full items-center gap-row-gap rounded-control border px-inline py-row-gap text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring",
          value === ""
            ? "border-accent bg-accent/10 text-ink-primary"
            : "border-line-default bg-surface-raised text-ink-muted hover:border-accent/40 hover:text-ink-primary",
        )}
      >
                <span className="min-w-0">
          <span className="block font-semibold">Empty canvas</span>
          <span className="block truncate text-xs text-ink-muted">
            Only the step that starts it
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
            aria-pressed={selected}
            onClick={() => onChange(t.name)}
            className={cn(
              "flex w-full items-start gap-row-gap rounded-control border px-inline py-row-gap text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring",
              selected
                ? "border-accent bg-accent/10 text-ink-primary"
                : "border-line-default bg-surface-raised text-ink-muted hover:border-accent/40 hover:text-ink-primary",
            )}
          >
                        <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-row-gap font-semibold">
                <span>{t.title}</span>
                <span className="text-xs font-normal text-ink-muted">{nodeCount} steps</span>
              </span>
              <span className="mt-0.5 line-clamp-2 text-xs text-ink-muted">
                {t.description}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
