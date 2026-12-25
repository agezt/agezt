// The two forms that make an AI provider ready: the key of a provider from the list, and a
// service that is not in the list. Callers mount a form for one start.
import * as React from "react";
import { ChevronDown, RefreshCw } from "lucide-react";
import { useUI } from "@/components/feedback";
import { postJSON } from "@/app/api";
import { Button } from "@/components/ui/v2/button";
import { Combobox } from "@/components/ui/v2/combobox";
import { Checkbox, Label } from "@/components/ui/v2/controls";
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
import { SecretInput } from "./secret-input";
import {
  connectionAttachPayload,
  connectionAttachProblem,
  connectionConnectedToast,
  connectionCustomConnectPayload,
  connectionCustomEnv,
  connectionCustomId,
  connectionCustomKeyPayload,
  connectionCustomProblem,
  connectionCustomSeed,
  connectionDefaultForm,
  connectionDefaultModelBody,
  connectionDefaultProviderBody,
  connectionErrorToast,
  connectionKeyedToast,
  type ConnectionCustomState,
  type ConnectionProvider,
} from "@/lib/connections";

interface FormProps {
  onClose: () => void;
  onSaved: () => void;
}

async function setAsDefault(provider: string, model: string) {
  await postJSON("/api/config/set", connectionDefaultProviderBody(provider));
  await postJSON("/api/config/set", connectionDefaultModelBody(model));
  await postJSON("/api/provider/reload", {});
}

/** Stores the key of a provider from the list. */
export function ProviderKeyDialog({ provider, onClose, onSaved }: FormProps & { provider: ConnectionProvider }) {
  const { toast } = useUI();
  const [form, setForm] = React.useState(() => connectionDefaultForm(provider));
  const [picking, setPicking] = React.useState<"env" | "model" | null>(null);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const name = provider.name || provider.id;
  const envs = provider.env || [];
  const models = provider.models || [];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (form.saving) return;
    const problem = connectionAttachProblem(provider, form);
    if (problem) {
      toast(problem.message, problem.kind);
      return;
    }
    const asDefault = form.makeDefault && !!form.model;
    set({ saving: true });
    try {
      await postJSON("/api/provider/keys/add", connectionAttachPayload(provider, form.env, form.key));
      if (asDefault) await setAsDefault(provider.id, form.model);
      toast(connectionKeyedToast(name, asDefault), "success");
      onSaved();
      onClose();
    } catch (err) {
      toast(connectionErrorToast(name, (err as Error).message), "error");
      set({ saving: false });
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{provider.credentialed ? `Replace the key of ${name}` : `Add a key for ${name}`}</DialogTitle>
            <DialogDescription>
              Stored as <span className="break-all font-mono text-xs">{form.env}</span>.
            </DialogDescription>
          </div>
        </DialogHeader>
        <form onSubmit={(e) => void save(e)} className="contents">
          <DialogBody>
            <div className="flex flex-col gap-block">
              {envs.length > 1 && (
                <Field id="provider-env" label="Which key">
                  <PickButton label="Which key" onClick={() => setPicking("env")}>
                    {form.env}
                  </PickButton>
                </Field>
              )}
              <Field id="provider-key" label="Key">
                <SecretInput value={form.key} onChange={(e) => set({ key: e.target.value })} placeholder="Paste the key" />
              </Field>
              <div className="flex items-center gap-field-gap">
                <Checkbox
                  id="provider-default"
                  checked={form.makeDefault}
                  onCheckedChange={(checked) => set({ makeDefault: checked === true })}
                />
                <Label htmlFor="provider-default">Use {name} for all agents by default</Label>
              </div>
              {form.makeDefault && (
                <Field id="provider-model" label="Model" description={form.model ? undefined : "Without a model the default stays as it is."}>
                  {models.length > 0 ? (
                    <PickButton label="Model" onClick={() => setPicking("model")}>
                      {form.model}
                    </PickButton>
                  ) : (
                    <Input value={form.model} onChange={(e) => set({ model: e.target.value })} placeholder="The ID of a model" autoComplete="off" />
                  )}
                </Field>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose} disabled={form.saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={form.saving}>
              {form.saving && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Save key
            </Button>
          </DialogFooter>
        </form>
        <Combobox
          open={picking === "env"}
          onOpenChange={(next) => setPicking(next ? "env" : null)}
          title="Which key"
          options={envs.map((e) => ({ id: e, label: e }))}
          value={form.env}
          onChange={(env) => set({ env })}
        />
        <Combobox
          open={picking === "model"}
          onOpenChange={(next) => setPicking(next ? "model" : null)}
          title="Model"
          options={models.map((m) => ({ id: m.id, label: m.id }))}
          value={form.model}
          onChange={(model) => set({ model })}
        />
      </DialogContent>
    </Dialog>
  );
}

const PickButton = React.forwardRef<
  HTMLButtonElement,
  { label: string; onClick: () => void; children: string } & React.ButtonHTMLAttributes<HTMLButtonElement>
>(function PickButton({ label, children, ...props }, ref) {
  return (
    <Button ref={ref} {...props} className="w-full justify-between" aria-label={`${label}: ${children}`}>
      <span className="truncate font-mono text-xs">{children}</span>
      <ChevronDown className="size-4 text-ink-muted" aria-hidden />
    </Button>
  );
});

/** Connects a service that is not in the list, by its address. */
export function CustomProviderDialog({ onClose, onSaved }: FormProps) {
  const { toast } = useUI();
  const [state, setState] = React.useState<ConnectionCustomState>(connectionCustomSeed);
  const [busy, setBusy] = React.useState(false);
  const set = (patch: Partial<ConnectionCustomState>) => setState((cur) => ({ ...cur, ...patch }));
  const id = connectionCustomId(state.name);

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const problem = connectionCustomProblem(state);
    if (problem) {
      toast(problem, "error");
      return;
    }
    setBusy(true);
    try {
      await postJSON("/api/provider/connect", connectionCustomConnectPayload(state));
      await postJSON("/api/provider/keys/add", connectionCustomKeyPayload(state));
      if (state.makeDefault) await setAsDefault(id, state.model.trim());
      toast(connectionConnectedToast(state.name.trim(), state.makeDefault), "success");
      onSaved();
      onClose();
    } catch (err) {
      toast(connectionErrorToast(state.name.trim(), (err as Error).message), "error");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>Add a service that is not listed</DialogTitle>
            <DialogDescription>It has to speak the way OpenAI or Anthropic does. Most do.</DialogDescription>
          </div>
        </DialogHeader>
        <form onSubmit={(e) => void connect(e)} className="contents">
          <DialogBody>
            <div className="flex flex-col gap-block">
              <Field
                id="custom-name"
                label="Name"
                description={
                  state.name.trim() ? (
                    <>
                      In settings it is called <span className="font-mono">{id}</span>.
                    </>
                  ) : undefined
                }
              >
                <Input value={state.name} onChange={(e) => set({ name: e.target.value })} placeholder="My service" autoComplete="off" />
              </Field>
              <div role="group" aria-label="It speaks like" className="flex flex-wrap items-center gap-field-gap">
                <span className="text-sm text-ink-secondary">It speaks like</span>
                {(["openai-compatible", "anthropic"] as const).map((f) => (
                  <Button
                    key={f}
                    size="sm"
                    variant={state.family === f ? "secondary" : "ghost"}
                    aria-pressed={state.family === f}
                    onClick={() => set({ family: f })}
                  >
                    {f === "anthropic" ? "Anthropic" : "OpenAI"}
                  </Button>
                ))}
              </div>
              <Field id="custom-url" label="Address">
                <Input value={state.api} onChange={(e) => set({ api: e.target.value })} placeholder="https://api.example.com/v1" autoComplete="off" />
              </Field>
              <Field id="custom-model" label="Model" description="The ID the service gives it.">
                <Input value={state.model} onChange={(e) => set({ model: e.target.value })} placeholder="my-model" autoComplete="off" />
              </Field>
              <Field id="custom-key" label="Key">
                <SecretInput value={state.key} onChange={(e) => set({ key: e.target.value })} placeholder="Paste the key" />
              </Field>
              <Field id="custom-env" label="Name the key is stored under" description="Leave it empty to use the one that is shown.">
                <Input
                  value={state.env}
                  onChange={(e) => set({ env: e.target.value })}
                  placeholder={connectionCustomEnv(id, "")}
                  autoComplete="off"
                  className="font-mono text-xs"
                />
              </Field>
              <div className="flex items-center gap-field-gap">
                <Checkbox id="custom-default" checked={state.makeDefault} onCheckedChange={(checked) => set({ makeDefault: checked === true })} />
                <Label htmlFor="custom-default">Use it for all agents by default</Label>
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Connect
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
