// The form that stores a key for an AI service. It does not send it: `onSubmit` does, and
// answers true when the key is stored. Only then the form closes and forgets the key.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/v2/button";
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
import { modelsAddKeyPayload, modelsAddKeyTitle, type ModelsAddKeyPayload } from "@/lib/models";

export interface AddKeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The name of the service, for the title. */
  provider: string;
  /** The variable the key is stored under. */
  env: string;
  /** No key is stored yet: this one gets a name of its own and is used at once. */
  first?: boolean;
  busy?: boolean;
  onSubmit: (payload: ModelsAddKeyPayload) => void | Promise<boolean>;
}

export function AddKeyDialog({ open, onOpenChange, provider, env, first = false, busy = false, onSubmit }: AddKeyDialogProps) {
  const [label, setLabel] = React.useState("");
  const [value, setValue] = React.useState("");
  const [active, setActive] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setLabel(first ? "default" : "");
    setActive(first);
    // Only the opening fills them in: a list that arrives later must not undo what is typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function close() {
    setLabel("");
    setValue("");
    setActive(false);
    onOpenChange(false);
  }

  async function commit() {
    const payload = modelsAddKeyPayload(label, value, active);
    if (!payload) return;
    if (await onSubmit(payload)) close();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent size="sm">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{modelsAddKeyTitle(provider)}</DialogTitle>
            <DialogDescription>
              Once it is saved, the console shows only its last characters. Stored as{" "}
              <span className="break-all font-mono text-xs">{env}</span>.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <form
            id="models-add-key"
            className="flex flex-col gap-block"
            onSubmit={(e) => {
              e.preventDefault();
              void commit();
            }}
          >
            <Field id="models-add-key-value" label="Key">
              <SecretInput value={value} onChange={(e) => setValue(e.target.value)} disabled={busy} placeholder="Paste the key" />
            </Field>
            <Field id="models-add-key-label" label="Name" description="To tell it from other keys of the same service.">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} disabled={busy} placeholder="work" />
            </Field>
            <div className="flex items-center gap-field-gap">
              <Checkbox
                id="models-add-key-active"
                checked={active}
                onCheckedChange={(next) => setActive(next === true)}
                disabled={busy}
              />
              <Label htmlFor="models-add-key-active">Use this key from now on</Label>
            </div>
          </form>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="models-add-key" disabled={busy || !label.trim() || !value.trim()}>
            {busy && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Save key
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
