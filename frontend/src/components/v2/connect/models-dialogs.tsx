// The Add-key dialog — ONE implementation, both shells (V2-3g-1).
//
// WHY THIS EXISTS
//
// Adding a key to one provider env var sat inside a hand-rolled `ModelsModal`
// on the legacy Models & Keys page: a fixed overlay with no `role="dialog"`,
// no focus trap and no Escape handler, wrapping a label input, the shared
// `ApiKeyField` (which drew its own Save button inside the form), a native
// checkbox and a footer. The V2 row needs the same form, and a second copy of
// it would be a second place where a key is trimmed, submitted and closed.
//
// So the form is a Radix Dialog on the V2 skin, written ONCE, and BOTH shells
// open it: the V2 row (`components/v2/connect/models.tsx`) and the legacy page
// (`features/models/components/page.tsx`), which the console still serves
// while the V2 flag is off. The legacy modal is gone.
//
// THE SUBMIT IS THE CALLER'S
//
// The dialog owns the fields (label, key value, make-active) and the reveal
// toggle; it does NOT post. The caller hands in `onSubmit`, which is the
// shared `useApiKeySubmit().add` in both shells — so the toast sentences and
// the reload after a save stay one implementation. `true` means the key was
// saved: the dialog closes and clears. A `false` (a failed save) leaves the
// dialog open with the fields intact so the operator can fix and retry.
//
// The rules — the heading and the trimmed payload builder — come from
// `lib/models.ts`; this file is presentation and the submit callback.
import * as React from "react";
import { Eye, EyeOff, KeyRound, Plus, RefreshCw } from "lucide-react";
import { cn } from "@/app/utils";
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
import {
  modelsAddKeyPayload,
  modelsAddKeyTitle,
  type ModelsAddKeyPayload,
} from "@/lib/models";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

export interface AddKeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The provider env var the key is stored under. */
  env: string;
  /** Disables the fields and the Add button while a key is being saved. */
  busy?: boolean;
  /** Saves the trimmed key; `true` closes the dialog. */
  onSubmit: (payload: ModelsAddKeyPayload) => void | Promise<boolean>;
}

/**
 * The shared add-key dialog: a label, a write-only key value with a reveal
 * toggle, and the make-active checkbox. Values are never echoed back — the
 * keyring only ever returns a last-4 fingerprint.
 */
export function AddKeyDialog({
  open,
  onOpenChange,
  env,
  busy = false,
  onSubmit,
}: AddKeyDialogProps) {
  const [label, setLabel] = React.useState("");
  const [value, setValue] = React.useState("");
  const [active, setActive] = React.useState(false);
  const [reveal, setReveal] = React.useState(false);

  function close() {
    setLabel("");
    setValue("");
    setActive(false);
    setReveal(false);
    onOpenChange(false);
  }

  async function commit() {
    const payload = modelsAddKeyPayload(label, value, active);
    if (!payload) return;
    const ok = await onSubmit(payload);
    if (ok) close();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent size="sm">
        <DialogHeader>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
            <KeyRound className="size-4 text-ink-muted" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{modelsAddKeyTitle(env)}</DialogTitle>
            <DialogDescription>
              Values are write-only — only the last four characters are kept for display.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-block">
            <div className="flex items-center gap-field-gap text-xs">
              <KeyRound className="size-3 text-ink-muted" />
              <span className="font-mono text-ink-secondary">{env}</span>
            </div>

            <div className="grid gap-field-gap">
              <Label htmlFor="models-add-key-label">Label</Label>
              <input
                id="models-add-key-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="label (e.g. work)"
                aria-label="New key label"
                disabled={busy}
                className={INPUT_CLASS}
              />
            </div>

            <div className="grid gap-field-gap">
              <Label htmlFor="models-add-key-value">Key value</Label>
              <div className="relative">
                <input
                  id="models-add-key-value"
                  type={reveal ? "text" : "password"}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void commit();
                    }
                  }}
                  placeholder="key value"
                  autoComplete="new-password"
                  aria-label="New key value"
                  disabled={busy}
                  className={cn(INPUT_CLASS, "pr-9 font-mono")}
                />
                <button
                  type="button"
                  onClick={() => setReveal((r) => !r)}
                  disabled={busy}
                  aria-label={reveal ? "Hide key" : "Reveal key"}
                  title={reveal ? "Hide key" : "Reveal key"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted transition-colors hover:text-ink-primary disabled:opacity-50"
                >
                  {reveal ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-field-gap">
              <Checkbox
                id="models-add-key-active"
                checked={active}
                onCheckedChange={(next) => setActive(next === true)}
                disabled={busy}
              />
              <Label htmlFor="models-add-key-active">make active</Label>
            </div>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void commit()}
            disabled={busy || !label.trim() || !value.trim()}
            title="Add key"
            aria-label="Save new key"
          >
            {busy ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <Plus className="size-3.5" />
            )}{" "}
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
