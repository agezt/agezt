// The two forms of the Config Center: the settings that belong to one common task, and a
// new value for the agents to read.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { postJSON } from "@/app/api";
import { Button } from "@/components/ui/v2/button";
import { Label, RadioGroup, RadioGroupItem } from "@/components/ui/v2/controls";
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
import {
  AGENT_CONFIG_RATINGS,
  agentConfigFormBody,
  agentConfigSaveReady,
  type AgentConfigRating,
  type QuickConfigAction,
  type ValueEntry,
} from "@/lib/configcenter";
import { FieldRow, type ConfigToastFn } from "./configcenter-field";
import { TunnelState } from "./tunnel-state";

// The shared item draws its ring only when it is chosen, so the empty ring is drawn here.
const RADIO = "mt-0.5 size-4 shrink-0 justify-center rounded-full border border-line-control [&>span]:border-0";

export interface QuickConfigDialogProps {
  action: QuickConfigAction;
  values: Record<string, ValueEntry>;
  onSaved: () => Promise<void>;
  toast: ConfigToastFn;
  onClose: () => void;
}

export function QuickConfigDialog({ action, values, onSaved, toast, onClose }: QuickConfigDialogProps) {
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{action.title}</DialogTitle>
            <DialogDescription>{action.about}.</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          {action.id === "external" && <TunnelState toast={toast} />}
          <ul aria-label={action.title} className="divide-y divide-line-subtle">
            {action.fields.map((field) => (
              <FieldRow key={field.env} field={field} entry={values[field.env]} onSaved={onSaved} toast={toast} />
            ))}
          </ul>
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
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

export function AgentRuntimeKeyDialog({ open, onOpenChange, onSaved, toast }: AgentRuntimeKeyDialogProps) {
  const [key, setKey] = React.useState("");
  const [value, setValue] = React.useState("");
  const [rating, setRating] = React.useState<AgentConfigRating>("internal");
  const [description, setDescription] = React.useState("");
  const [allow, setAllow] = React.useState("");
  const [deny, setDeny] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const ready = agentConfigSaveReady(key, value);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try {
      await postJSON("/api/configcenter/set", agentConfigFormBody(key, value, rating, description, allow, deny));
      setKey("");
      setValue("");
      setDescription("");
      setAllow("");
      setDeny("");
      onOpenChange(false);
      await onSaved();
      toast(`${key.trim()} saved`, "success");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>Add a value for agents</DialogTitle>
            <DialogDescription>A name that exists already gets the new value.</DialogDescription>
          </div>
        </DialogHeader>
        <form onSubmit={(e) => void save(e)} className="contents">
          <DialogBody>
            <div className="flex flex-col gap-block">
              <Field id="agent-config-key" label="Name" description="Agents ask for it by this name.">
                <Input value={key} onChange={(e) => setKey(e.target.value)} placeholder="crm/address" autoComplete="off" />
              </Field>
              <Field id="agent-config-value" label="Value">
                <Input value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" />
              </Field>
              <fieldset className="grid gap-row-gap">
                <legend className="mb-field-gap text-sm font-medium text-ink-primary">When an agent asks for it</legend>
                <RadioGroup value={rating} onValueChange={(v) => setRating(v as AgentConfigRating)} aria-label="When an agent asks for it" disabled={busy}>
                  {AGENT_CONFIG_RATINGS.map((r) => (
                    <div key={r.id} className="flex items-start gap-row-gap">
                      <RadioGroupItem className={RADIO} id={`agent-config-${r.id}`} value={r.id} aria-describedby={`agent-config-${r.id}-meaning`} />
                      <div className="grid gap-0.5">
                        <Label htmlFor={`agent-config-${r.id}`}>{r.label}</Label>
                        <p id={`agent-config-${r.id}-meaning`} className="text-xs text-ink-muted">
                          {r.meaning}
                        </p>
                      </div>
                    </div>
                  ))}
                </RadioGroup>
              </fieldset>
              <div className="grid items-start gap-block sm:grid-cols-2">
                <Field id="agent-config-allow" label="Only these agents" description="Empty means all. Commas between them.">
                  <Input value={allow} onChange={(e) => setAllow(e.target.value)} placeholder="ops, planner" autoComplete="off" />
                </Field>
                <Field id="agent-config-deny" label="Never these agents">
                  <Input value={deny} onChange={(e) => setDeny(e.target.value)} placeholder="guest" autoComplete="off" />
                </Field>
              </div>
              <Field id="agent-config-description" label="What it is for">
                <Input value={description} onChange={(e) => setDescription(e.target.value)} autoComplete="off" />
              </Field>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !ready}>
              {busy && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
