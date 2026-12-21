// The Config Center dialogs — ONE implementation, both shells (V2-3h).
//
// WHY THIS EXISTS
//
// Config Center opened two hand-rolled `ConfigModal`s: the quick-config card
// (a list of one action's setting rows inside a fixed overlay with a manual
// Escape listener) and the agent runtime key form (seven inputs, a rating
// picker and Save). The V2 Config Center needs the same two dialogs, and a
// second copy would be a second place where a setting is posted, a rating is
// picked and a runtime key is validated.
//
// So both are Radix Dialogs on the V2 skin, written ONCE, and BOTH shells
// open them: the V2 surface (`components/v2/admin/configcenter.tsx`) and the
// legacy page (`components/configcenter/page.tsx`), which the console still
// serves while the V2 flag is off. The legacy modal is gone (its
// `role="dialog"` debt is paid).
//
// WHAT IS A RULE AND WHAT IS A PANEL
//
// Every sentence, payload and check comes from `lib/configcenter.ts`; this
// file is presentation and the one request the two shells share.
import * as React from "react";
import { RefreshCw, Save } from "lucide-react";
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
import {
  AGENT_CONFIG_RATINGS,
  CONFIG_AGENT_DIALOG_TITLE,
  CONFIG_AGENT_SAVED_TOAST,
  agentConfigFormBody,
  agentConfigSaveReady,
  type AgentConfigRating,
  type QuickConfigAction,
  type ValueEntry,
} from "@/lib/configcenter";
import { FieldRow, type ConfigToastFn } from "./configcenter-field";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

export interface QuickConfigDialogProps {
  action: QuickConfigAction;
  values: Record<string, ValueEntry>;
  onSaved: () => Promise<void>;
  toast: ConfigToastFn;
  onClose: () => void;
}

/**
 * One quick-action card's settings — the same field rows the sections render,
 * inside the shared Radix dialog.
 */
export function QuickConfigDialog({
  action,
  values,
  onSaved,
  toast,
  onClose,
}: QuickConfigDialogProps) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{action.title}</DialogTitle>
            <DialogDescription>{action.detail}</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-row-gap">
            {action.fields.map((field) => (
              <FieldRow
                key={field.env}
                field={field}
                entry={values[field.env]}
                onSaved={onSaved}
                toast={toast}
              />
            ))}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface AgentRuntimeKeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
  toast: ConfigToastFn;
}

/**
 * The agent runtime key form: key, value, rating, allow/deny lists and an
 * optional description. The rating starts at "internal" and survives a save
 * (the next key usually shares the last rating); everything else resets.
 */
export function AgentRuntimeKeyDialog({
  open,
  onOpenChange,
  onSaved,
  toast,
}: AgentRuntimeKeyDialogProps) {
  const [key, setKey] = React.useState("");
  const [value, setValue] = React.useState("");
  const [rating, setRating] = React.useState<AgentConfigRating>("internal");
  const [description, setDescription] = React.useState("");
  const [allow, setAllow] = React.useState("");
  const [deny, setDeny] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function save() {
    if (!agentConfigSaveReady(key, value)) return;
    setBusy(true);
    try {
      await postJSON(
        "/api/configcenter/set",
        agentConfigFormBody(key, value, rating, description, allow, deny),
      );
      setKey("");
      setValue("");
      setDescription("");
      setAllow("");
      setDeny("");
      onOpenChange(false);
      await onSaved();
      toast(CONFIG_AGENT_SAVED_TOAST, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{CONFIG_AGENT_DIALOG_TITLE}</DialogTitle>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-block">
            <Field id="agent-config-key" label="Agent config key">
              <input
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="agent/ops/runtime"
                className={cn(INPUT_CLASS, "font-mono text-xs")}
              />
            </Field>
            <Field id="agent-config-value" label="Agent config value">
              <input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="value"
                className={INPUT_CLASS}
              />
            </Field>
            <div className="grid gap-field-gap">
              <span className="text-xs font-medium text-ink-primary">Rating</span>
              <div
                className="flex flex-wrap gap-field-gap"
                role="group"
                aria-label="Agent config rating"
              >
                {AGENT_CONFIG_RATINGS.map((r) => (
                  <Button
                    key={r}
                    size="sm"
                    variant={rating === r ? "primary" : "secondary"}
                    disabled={busy}
                    aria-pressed={rating === r}
                    onClick={() => setRating(r)}
                  >
                    {r}
                  </Button>
                ))}
              </div>
            </div>
            <Field id="agent-config-allow" label="Allowed agents">
              <input
                value={allow}
                onChange={(e) => setAllow(e.target.value)}
                placeholder="allow: ops,planner"
                className={cn(INPUT_CLASS, "font-mono text-xs")}
              />
            </Field>
            <Field id="agent-config-deny" label="Denied agents">
              <input
                value={deny}
                onChange={(e) => setDeny(e.target.value)}
                placeholder="deny: blocked"
                className={cn(INPUT_CLASS, "font-mono text-xs")}
              />
            </Field>
            <Field id="agent-config-description" label="Agent config description">
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional description"
                className={INPUT_CLASS}
              />
            </Field>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void save()}
            disabled={busy || !agentConfigSaveReady(key, value)}
            aria-label="Save agent config"
          >
            {busy ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}{" "}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
