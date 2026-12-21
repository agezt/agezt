// The Backups restore dialog — ONE implementation, both shells (V2-3h).
//
// WHY THIS EXISTS
//
// Backups opened a hand-rolled `Confirm`: a fixed overlay with a `role="dialog"`
// panel, no focus trap, no Escape handling and no portal, wrapping the restore
// confirmation copy. The V2 Backups surface needs the same confirmation, and a
// second copy would be a second place where the restore ask is written.
//
// So it is a Radix Dialog on the V2 skin, written ONCE, and BOTH shells open
// it: the V2 surface (`components/v2/admin/backup.tsx`) and the legacy page
// (`features/admin/components/Backups.tsx`), which the console still serves
// while the V2 flag is off. The legacy Confirm is gone.
//
// WHAT IS A RULE AND WHAT IS A PANEL
//
// The title, the sentence naming the target and its timestamp, the confirm
// label and the confirm toast come from `lib/backup.ts`; this file is the
// panel.
import * as React from "react";
import { RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { fmtTime } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { BACKUP_RESTORING, backupRestoreAsk, type BackupCheckpoint } from "@/lib/backup";

export interface BackupRestoreDialogProps {
  cp: BackupCheckpoint;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Ask before a checkpoint is applied. The target, the timestamp and the
 * irreversible warning all come from `backupRestoreAsk`; the dialog owns no
 * sentence of its own.
 */
export function BackupRestoreDialog({
  cp,
  busy,
  onCancel,
  onConfirm,
}: BackupRestoreDialogProps) {
  const ask = backupRestoreAsk(cp, fmtTime(cp.created_ms));
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogContent size="sm">
        <DialogHeader>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control border border-status-warn/30 bg-surface-sunken">
            <ShieldCheck className="size-4 text-status-warn" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{ask.title}</DialogTitle>
          </div>
        </DialogHeader>
        <DialogBody>
          <p className="text-sm text-ink-secondary">{ask.message}</p>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" onClick={onConfirm} disabled={busy}>
            {busy ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <RotateCcw className="size-3.5" />
            )}{" "}
            {busy ? BACKUP_RESTORING : ask.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
