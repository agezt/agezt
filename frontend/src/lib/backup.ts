// The rules of the Backups page: what was kept, whether it can be put back, and what
// putting it back does. The last one differs by kind, and one case deletes a file, so the
// sentence is built from what the backup holds.
import type { RollbackCheckpointsResponse } from "@/app/api/types.generated";

export type BackupCheckpoint = RollbackCheckpointsResponse["checkpoints"][number];

export const BACKUP_DESCRIPTION = "What AGEZT kept before it changed a file or a setting.";
export const BACKUP_EMPTY_TITLE = "Nothing was kept yet";
export const BACKUP_EMPTY_HINT = "Before an agent changes a file, the old one is kept here, so you can bring it back.";

const KINDS: Record<string, { one: string; many: string }> = {
  "file.snapshot": { one: "File", many: "Files" },
  "config.setting": { one: "Setting", many: "Settings" },
  "skill.status": { one: "Skill", many: "Skills" },
  "workflow.snapshot": { one: "Workflow", many: "Workflows" },
};

/** The kind of thing in words. A kind this console does not know keeps its own name. */
export function backupKindLabel(kind: string | undefined, many = false): string {
  const known = KINDS[kind ?? ""];
  return known ? (many ? known.many : known.one) : kind || "Other";
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** The file a backup holds, when it holds one. */
export function backupRestoredPath(cp: BackupCheckpoint): string | null {
  return text(cp.before?.abs_path) || null;
}

/** The name of what was changed, and for a file the folder it is in. */
export function backupName(cp: BackupCheckpoint): { name: string; folder: string } {
  const full = cp.subject_name || cp.subject_id || backupRestoredPath(cp) || cp.action || cp.id;
  if (cp.kind !== "file.snapshot") return { name: full, folder: "" };
  const at = Math.max(full.lastIndexOf("/"), full.lastIndexOf("\\"));
  return at < 0 ? { name: full, folder: "" } : { name: full.slice(at + 1) || full, folder: full.slice(0, at) };
}

/** The daemon puts a backup back once. */
export function backupAlreadyApplied(cp: BackupCheckpoint): boolean {
  return typeof cp.applied_ms === "number" && cp.applied_ms > 0;
}

/** Why a backup cannot be put back; null when it can. Some settings, such as passwords, are
 *  only noted: their old value is not kept. */
export function backupBlocked(cp: BackupCheckpoint): string | null {
  if (cp.kind !== "config.setting" || cp.before?.rollbackable !== false) return null;
  return "Only noted. The old value was not kept.";
}

/** The query of a read: one run, or nothing at all. */
export function backupRunQuery(runFilter: string): { run_id: string } | undefined {
  const runId = runFilter.trim();
  return runId ? { run_id: runId } : undefined;
}

export function backupKinds(checkpoints: BackupCheckpoint[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const c of checkpoints) if (c.kind) counts.set(c.kind, (counts.get(c.kind) || 0) + 1);
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
}

export function backupFilter(checkpoints: BackupCheckpoint[], kind: string): BackupCheckpoint[] {
  return kind === "all" ? checkpoints : checkpoints.filter((c) => c.kind === kind);
}

/** Whether putting a file back deletes it. The daemon deletes unless the backup says that the
 *  file existed, so a backup that does not say it counts as "did not exist" here too. */
export function backupDeletes(cp: BackupCheckpoint): boolean {
  return cp.kind === "file.snapshot" && cp.before?.exists !== true;
}

/** What the person agrees to. */
export function backupRestoreAsk(
  cp: BackupCheckpoint,
  time: string,
): { title: string; message: string; confirmLabel: string; danger: boolean } {
  const { name } = backupName(cp);
  const ask = (message: string, danger = false) => ({
    title: danger ? `Delete ${name}?` : `Bring back ${name}?`,
    message: `${message} This cannot be undone from here.`,
    confirmLabel: danger ? "Delete it" : "Bring it back",
    danger,
  });
  if (backupDeletes(cp)) {
    return ask(`There was no such file on ${time}, so bringing back that moment deletes it.`, true);
  }
  if (cp.kind === "file.snapshot") {
    return ask(`The file becomes what it was on ${time}. Everything that was changed in it since then is lost.`);
  }
  if (cp.kind === "config.setting") {
    return ask(
      cp.before?.set === true
        ? `The setting gets back the value it had on ${time}.`
        : `The setting had no value on ${time}, so it becomes empty again.`,
    );
  }
  if (cp.kind === "skill.status" && cp.before_status) {
    return ask(`The skill goes back to “${cp.before_status}”, as it was on ${time}.`);
  }
  return ask(`It becomes what it was on ${time}.`);
}

export function backupRestoredToast(cp: BackupCheckpoint): string {
  const { name } = backupName(cp);
  return backupDeletes(cp) ? `${name} is deleted` : `${name} is back`;
}
