// The question before a backup is put back. It says what happens to the thing itself, which
// is not always a gain: a file that did not exist then is deleted.
import { RefreshCw } from "lucide-react";
import { fmtDateTime } from "@/app/utils";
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
import { backupRestoreAsk, backupRestoredPath, type BackupCheckpoint } from "@/lib/backup";

export interface BackupRestoreDialogProps {
  cp: BackupCheckpoint;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function BackupRestoreDialog({ cp, busy, onCancel, onConfirm }: BackupRestoreDialogProps) {
  const ask = backupRestoreAsk(cp, fmtDateTime(cp.created_ms));
  const path = backupRestoredPath(cp);
  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onCancel()}>
      <DialogContent size="sm">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle className="break-words">{ask.title}</DialogTitle>
            <DialogDescription>{ask.message}</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-inline gap-y-field-gap text-xs text-ink-muted">
            {path && (
              <>
                <dt>File</dt>
                <dd className="break-all font-mono">{path}</dd>
              </>
            )}
            <dt>Backup</dt>
            <dd className="break-all font-mono">{cp.id}</dd>
          </dl>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant={ask.danger ? "danger" : "primary"} onClick={onConfirm} disabled={busy}>
            {busy && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
            {ask.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
