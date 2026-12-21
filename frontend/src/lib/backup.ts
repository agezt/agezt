// Backups — the Admin › Backups rules (V2-3h).
//
// WHY THIS FILE EXISTS
//
// Backups lived in `features/admin/components/Backups.tsx` as one page holding
// the row derivations, the filter, the restore confirmation copy and the
// restore toast. The V2 surface cannot import a feature (R2) and two shells
// must not drift apart, so the rules move UP here: the V2 surface
// (`components/v2/admin/backup.tsx`), the shared restore dialog
// (`components/v2/admin/backup-dialogs.tsx`) and the legacy page
// (`features/admin/components/Backups.tsx`) read the same copy.
//
// The checkpoint row is the daemon's own row, taken from the generated
// catalogue — NOT a hand-written copy of it. The legacy page's header records
// why that matters: a hand-written copy once drifted so far that the Restore
// button was permanently disabled.
//
// This module is pure (no fetch, no DOM): every sentence, filter and payload
// below is unit-testable.
import type { RollbackCheckpointsResponse } from "@/app/api/types.generated";

// The daemon's checkpoint row, as the generated catalogue renders it.
export type BackupCheckpoint = RollbackCheckpointsResponse["checkpoints"][number];

// ── the copy both shells read ──────────────────────────────────────────────

export const BACKUP_TITLE = "Backups";
export const BACKUP_BADGE = "Admin";
export const BACKUP_DESCRIPTION =
  "Rollback checkpoints the daemon keeps before mutating files. Pick a checkpoint and restore the workspace to that point in time.";
export const BACKUP_RUN_FILTER_LABEL = "Run ID";
export const BACKUP_RUN_FILTER_PLACEHOLDER = "filter by run correlation id";
export const BACKUP_KIND_LABEL = "Kind";
export const BACKUP_ALL_KINDS = "All kinds";
export const BACKUP_REFRESH_LABEL = "Refresh";
export const BACKUP_REFRESHING_LABEL = "Refreshing…";
export const BACKUP_LOADING = "Loading checkpoints…";
export const BACKUP_EMPTY_TITLE = "No checkpoints match the filter";
export const BACKUP_EMPTY_HINT = "Run a few file-mutating actions to populate this list.";
export const BACKUP_LIST_LABEL = "Rollback checkpoints";
export const BACKUP_RESTORED_BADGE = "restored";
export const BACKUP_RESTORE_TITLE = "Restore checkpoint?";
export const BACKUP_RESTORE_CONFIRM = "Restore";
export const BACKUP_RESTORING = "Restoring…";
export const BACKUP_IRREVERSIBLE = "This action can't be undone from this screen.";
export const BACKUP_ALREADY_RESTORED_TITLE = "This checkpoint has already been restored.";

// ── the row derivations ────────────────────────────────────────────────────

/** The file a checkpoint restores, when the checkpoint is a file snapshot. */
export function backupRestoredPath(cp: BackupCheckpoint): string | null {
  const before = cp.before as { abs_path?: unknown } | undefined;
  const path = before?.abs_path;
  return typeof path === "string" && path !== "" ? path : null;
}

/** The name of what the checkpoint rolls back. */
export function backupSubjectLabel(cp: BackupCheckpoint): string {
  return cp.subject_name || cp.subject_id || cp.action || "—";
}

/** A checkpoint is already applied when the daemon says so — and it refuses it then. */
export function backupAlreadyApplied(cp: BackupCheckpoint): boolean {
  return typeof cp.applied_ms === "number" && cp.applied_ms > 0;
}

/** The run query a refresh sends: the trimmed run id, or nothing at all. */
export function backupRunQuery(runFilter: string): { run_id: string } | undefined {
  const runId = runFilter.trim();
  return runId ? { run_id: runId } : undefined;
}

// ── the filter ─────────────────────────────────────────────────────────────

// backupKinds counts the checkpoints per kind, most frequent first, so the
// kind control can list what this daemon actually keeps.
export function backupKinds(checkpoints: BackupCheckpoint[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  checkpoints.forEach((c) => {
    if (!c.kind) return;
    counts.set(c.kind, (counts.get(c.kind) || 0) + 1);
  });
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
}

export function backupFilter(
  checkpoints: BackupCheckpoint[],
  kindFilter: string,
): BackupCheckpoint[] {
  return checkpoints.filter((c) => {
    if (kindFilter !== "all" && c.kind !== kindFilter) return false;
    return true;
  });
}

// ── the restore ask and its toast ──────────────────────────────────────────

// backupRestoreTarget is what the confirmation names: the restored file when
// the checkpoint carries one, the checkpoint id otherwise.
export function backupRestoreTarget(cp: BackupCheckpoint): string {
  return backupRestoredPath(cp) || cp.id;
}

// backupRestoreAsk is the confirmation both shells open before restoring:
// the title, the one sentence naming the target and its timestamp, and that
// the restore cannot be undone from this screen.
export function backupRestoreAsk(
  cp: BackupCheckpoint,
  timeText: string,
): { title: string; message: string; confirmLabel: string; danger: boolean } {
  return {
    title: BACKUP_RESTORE_TITLE,
    message: `${backupRestoreTarget(cp)} will be restored to its state at ${timeText}. ${BACKUP_IRREVERSIBLE}`,
    confirmLabel: BACKUP_RESTORE_CONFIRM,
    danger: true,
  };
}

export function backupRestoredToast(id: string): string {
  return `Restored checkpoint ${id}`;
}
