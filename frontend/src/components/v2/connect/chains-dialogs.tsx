// Renaming a chain and deleting one. Both change the draft of the page; Save sends it.
// Callers mount a dialog for one chain, keyed by its name.
import * as React from "react";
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
import {
  chainDeleteMessage,
  chainDeleteTitle,
  chainRenameError,
  chainRenameTitle,
  type ChainRegistry,
  type ChainUsage,
} from "@/lib/chains";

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
          <div className="min-w-0 flex-1">
            <DialogTitle>{chainRenameTitle(from)}</DialogTitle>
            <DialogDescription>
              Only the name changes. What still asks for “{from}” has to be set to the new name by hand.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <Field id="chain-rename-name" label="Chain name" error={error ?? undefined}>
            <Input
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
              autoComplete="off"
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" onClick={commit}>
            Rename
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

export function DeleteChainDialog({
  open,
  onOpenChange,
  name,
  usage,
  onDelete,
}: DeleteChainDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{chainDeleteTitle(name)}</DialogTitle>
            <DialogDescription>
              It is gone for good once you save the page.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <p className="text-sm text-ink-secondary">{chainDeleteMessage(name, usage)}</p>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              onDelete();
              onOpenChange(false);
            }}
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
