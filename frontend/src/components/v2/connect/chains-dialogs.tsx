// The Routing dialogs — rename and delete, ONE implementation, both shells
// (V2-3g-2).
//
// WHY THIS EXISTS
//
// The legacy Fallback Chains editor asked for a rename and a delete through the
// old `useUI()` provider: `prompt()` for the new name and `confirm()` for the
// deletion, both answered by the provider's hand-rolled overlay. Those were not
// Radix dialogs (no focus trap, no portal, no Escape contract of their own), so
// the V2 Routing row could not borrow them — and a second rename/delete form
// would be a second place where a name is trimmed, validated and closed.
//
// So both are Radix Dialogs on the V2 skin, written ONCE, and BOTH shells open
// them: the V2 row (`components/v2/connect/chains.tsx`) and the legacy page
// (`features/workflows/components/Chains.tsx`), which the console still serves
// while the V2 flag is off.
//
// RENDER THEM KEYED BY THE TARGET'S NAME
//
// Each dialog owns a draft built from what it was opened WITH — the current
// name in the rename field, the reference summary in the delete body. The caller
// renders the dialog keyed by the chain name (and only while a target exists),
// which remounts it for every new target.
//
// WHAT IS A RULE AND WHAT IS A PANEL
//
// Every title, sentence and validation verdict comes from `lib/chains.ts`; this
// file is presentation and the submit callback. The rename dialog validates
// through `chainRenameError` (slug rule first, then a name collision) and shows
// the verdict inline and stays open; the delete dialog shows who still
// references the chain before it goes.
import * as React from "react";
import { Pencil, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/v2/button";
import { Label } from "@/components/ui/v2/controls";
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
  chainDeleteMessage,
  chainDeleteTitle,
  chainRenameError,
  chainRenameTitle,
  type ChainRegistry,
  type ChainUsage,
} from "@/lib/chains";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

export interface RenameChainDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The chain being renamed. */
  from: string;
  /** The current chain set — the collision check reads it. */
  chains: ChainRegistry;
  /** Receives the trimmed, valid new name. */
  onRename: (to: string) => void;
}

/**
 * The shared rename dialog: one name field, validated against the slug rule
 * and the existing chain names; the verdict is shown beside the field and the
 * dialog stays open until the name is accepted.
 */
export function RenameChainDialog({
  open,
  onOpenChange,
  from,
  chains,
  onRename,
}: RenameChainDialogProps) {
  const [name, setName] = React.useState(from);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setName(from);
      setError(null);
    }
  }, [open, from]);

  function close() {
    setName(from);
    setError(null);
    onOpenChange(false);
  }

  function commit() {
    const to = name.trim();
    if (to === from) {
      close();
      return;
    }
    const bad = chainRenameError(chains, to);
    if (bad) {
      setError(bad);
      return;
    }
    onRename(to);
    close();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent size="sm">
        <DialogHeader>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
            <Pencil className="size-4 text-ink-muted" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{chainRenameTitle(from)}</DialogTitle>
            <DialogDescription>
              Only the chain&apos;s own name changes — a reference that still names the old
              @{from} will show as dangling.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="grid gap-field-gap">
            <Label htmlFor="chain-rename-name">Chain name</Label>
            <input
              id="chain-rename-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commit();
                }
              }}
              placeholder="chain name"
              aria-label="Chain name"
              autoComplete="off"
              className={INPUT_CLASS}
            />
            {error && (
              <p role="alert" className="text-xs text-status-bad">
                {error}
              </p>
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" onClick={commit} title="Rename">
            <Pencil className="size-3.5" /> Rename
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface DeleteChainDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The chain being deleted. */
  name: string;
  /** What references the chain — the dialog says so before it goes. */
  usage: ChainUsage;
  onDelete: () => void;
}

/**
 * The shared delete confirmation: names what still references the chain and
 * what those references fall through to after the deletion.
 */
export function DeleteChainDialog({
  open,
  onOpenChange,
  name,
  usage,
  onDelete,
}: DeleteChainDialogProps) {
  const [busy, setBusy] = React.useState(false);

  function close() {
    setBusy(false);
    onOpenChange(false);
  }

  function commit() {
    setBusy(true);
    onDelete();
    close();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent size="sm">
        <DialogHeader>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-status-bad/40 bg-status-bad/10">
            <Trash2 className="size-4 text-status-bad" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{chainDeleteTitle(name)}</DialogTitle>
            <DialogDescription>
              The chain is removed from the list; Save writes the removal to the daemon.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <p className="text-sm text-ink-secondary">{chainDeleteMessage(name, usage)}</p>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={commit}
            disabled={busy}
            title="Delete"
          >
            {busy ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <Trash2 className="size-3.5" />
            )}{" "}
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
