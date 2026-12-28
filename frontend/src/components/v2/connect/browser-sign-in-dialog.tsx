// Asks for the address of a site in which the person signs in for the agents.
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

export interface BrowserSignInDialogProps {
  /** The computer on whose screen the window opens. */
  computer: string;
  onClose: () => void;
  /** Opens the window; rejects with the reason when it cannot. */
  onOpen: (address: string) => Promise<void>;
}

export function BrowserSignInDialog({ computer, onClose, onOpen }: BrowserSignInDialogProps) {
  const [address, setAddress] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!address.trim()) {
      setError("Type the address of the site.");
      return;
    }
    setBusy(true);
    try {
      await onOpen(address.trim());
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={(e) => void submit(e)}>
          <DialogHeader>
            <div className="min-w-0 flex-1">
              <DialogTitle>Sign in to a site</DialogTitle>
              <DialogDescription>
                A browser window opens on {computer}. Sign in there and close the browser. Agents that may use the browser can then use
                the site as you; they do not see your password.
              </DialogDescription>
            </div>
          </DialogHeader>
          <DialogBody>
            <Field id="browser-sign-in-address" label="Address of the site" error={error ?? undefined}>
              <Input
                value={address}
                placeholder="shop.example.com"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setError(null);
                }}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              Open window
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
