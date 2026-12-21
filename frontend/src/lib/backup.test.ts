// The Backups rules — moved UP from `features/admin/components/Backups.tsx`
// in V2-3h so BOTH shells (the V2 surface, the shared restore dialog and the
// legacy page) read the same copy. The surface tests are in
// `src/v2admin.test.tsx` and
// `src/features/admin/components/Backups.test.tsx`; a second copy of these
// rules would be a second place where a checkpoint is filtered, confirmed and
// announced.
import { describe, expect, it } from "vitest";
import {
  BACKUP_ALREADY_RESTORED_TITLE,
  BACKUP_ALL_KINDS,
  BACKUP_BADGE,
  BACKUP_DESCRIPTION,
  BACKUP_EMPTY_HINT,
  BACKUP_EMPTY_TITLE,
  BACKUP_IRREVERSIBLE,
  BACKUP_KIND_LABEL,
  BACKUP_LIST_LABEL,
  BACKUP_LOADING,
  BACKUP_REFRESHING_LABEL,
  BACKUP_REFRESH_LABEL,
  BACKUP_RESTORED_BADGE,
  BACKUP_RESTORE_CONFIRM,
  BACKUP_RESTORE_TITLE,
  BACKUP_RESTORING,
  BACKUP_RUN_FILTER_LABEL,
  BACKUP_RUN_FILTER_PLACEHOLDER,
  BACKUP_TITLE,
  backupAlreadyApplied,
  backupFilter,
  backupKinds,
  backupRestoreAsk,
  backupRestoredPath,
  backupRestoredToast,
  backupRestoreTarget,
  backupRunQuery,
  backupSubjectLabel,
  type BackupCheckpoint,
} from "@/lib/backup";

function cp(over: Partial<BackupCheckpoint> = {}): BackupCheckpoint {
  return {
    id: "rb-abc123",
    kind: "config.setting",
    action: "config.set",
    run_id: "run-1",
    subject_id: "settings",
    subject_name: "agentzt/config.yaml",
    before_status: "paused",
    created_ms: 1_700_000_000_000,
    ...over,
  };
}

describe("Backups — the copy", () => {
  it("keeps the title, labels, states and restore sentences in one place", () => {
    expect(BACKUP_TITLE).toBe("Backups");
    expect(BACKUP_BADGE).toBe("Admin");
    expect(BACKUP_DESCRIPTION).toBe(
      "Rollback checkpoints the daemon keeps before mutating files. Pick a checkpoint and restore the workspace to that point in time.",
    );
    expect(BACKUP_RUN_FILTER_LABEL).toBe("Run ID");
    expect(BACKUP_RUN_FILTER_PLACEHOLDER).toBe("filter by run correlation id");
    expect(BACKUP_KIND_LABEL).toBe("Kind");
    expect(BACKUP_ALL_KINDS).toBe("All kinds");
    expect(BACKUP_REFRESH_LABEL).toBe("Refresh");
    expect(BACKUP_REFRESHING_LABEL).toBe("Refreshing…");
    expect(BACKUP_LOADING).toBe("Loading checkpoints…");
    expect(BACKUP_EMPTY_TITLE).toBe("No checkpoints match the filter");
    expect(BACKUP_EMPTY_HINT).toBe("Run a few file-mutating actions to populate this list.");
    expect(BACKUP_LIST_LABEL).toBe("Rollback checkpoints");
    expect(BACKUP_RESTORED_BADGE).toBe("restored");
    expect(BACKUP_RESTORE_TITLE).toBe("Restore checkpoint?");
    expect(BACKUP_RESTORE_CONFIRM).toBe("Restore");
    expect(BACKUP_RESTORING).toBe("Restoring…");
    expect(BACKUP_IRREVERSIBLE).toBe("This action can't be undone from this screen.");
    expect(BACKUP_ALREADY_RESTORED_TITLE).toBe("This checkpoint has already been restored.");
  });
});

describe("the row derivations", () => {
  it("reads the restored path only from a non-empty string abs_path", () => {
    expect(backupRestoredPath(cp({ before: { abs_path: "/tmp/agentzt/config.yaml" } }))).toBe(
      "/tmp/agentzt/config.yaml",
    );
    expect(backupRestoredPath(cp({ before: { abs_path: "" } }))).toBeNull();
    expect(backupRestoredPath(cp({ before: { abs_path: 42 } }))).toBeNull();
    expect(backupRestoredPath(cp({ before: {} }))).toBeNull();
    expect(backupRestoredPath(cp())).toBeNull();
  });

  it("names the subject: name, then id, then action, then an em dash", () => {
    expect(backupSubjectLabel(cp())).toBe("agentzt/config.yaml");
    expect(backupSubjectLabel(cp({ subject_name: "" }))).toBe("settings");
    expect(backupSubjectLabel(cp({ subject_name: "", subject_id: "" }))).toBe("config.set");
    expect(backupSubjectLabel(cp({ subject_name: "", subject_id: "", action: "" }))).toBe("—");
    // An empty name falls through to the id even when the name key is present.
    expect(backupSubjectLabel(cp({ subject_name: undefined }))).toBe("settings");
  });

  it("treats a positive applied timestamp as already applied", () => {
    expect(backupAlreadyApplied(cp({ applied_ms: 1 }))).toBe(true);
    expect(backupAlreadyApplied(cp({ applied_ms: 0 }))).toBe(false);
    expect(backupAlreadyApplied(cp())).toBe(false);
  });

  it("sends the trimmed run id as a query, or nothing when blank", () => {
    expect(backupRunQuery(" run-1 ")).toEqual({ run_id: "run-1" });
    expect(backupRunQuery("")).toBeUndefined();
    expect(backupRunQuery("   ")).toBeUndefined();
  });
});

describe("the filter", () => {
  const rows = [
    cp({ id: "a", kind: "config.setting" }),
    cp({ id: "b", kind: "skill.status" }),
    cp({ id: "c", kind: "config.setting" }),
    cp({ id: "d", kind: "" }),
  ];

  it("counts checkpoints per kind, most frequent first, skipping empty kinds", () => {
    expect(backupKinds(rows)).toEqual([
      ["config.setting", 2],
      ["skill.status", 1],
    ]);
    expect(backupKinds([])).toEqual([]);
    expect(backupKinds([cp({ kind: "" })])).toEqual([]);
  });

  it("filters by kind and returns everything for the all sentinel", () => {
    expect(backupFilter(rows, "all").map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
    expect(backupFilter(rows, "config.setting").map((r) => r.id)).toEqual(["a", "c"]);
    expect(backupFilter(rows, "skill.status").map((r) => r.id)).toEqual(["b"]);
    expect(backupFilter(rows, "missing")).toEqual([]);
    expect(backupFilter([], "all")).toEqual([]);
  });
});

describe("the restore ask and its toast", () => {
  it("names the restored file when present, the checkpoint id otherwise", () => {
    expect(
      backupRestoreTarget(cp({ before: { abs_path: "/tmp/agentzt/config.yaml" } })),
    ).toBe("/tmp/agentzt/config.yaml");
    expect(backupRestoreTarget(cp({ id: "rb-xyz" }))).toBe("rb-xyz");
  });

  it("builds the confirmation with the target, the time and the irreversible warning", () => {
    const withPath = backupRestoreAsk(
      cp({ id: "rb-abc123", before: { abs_path: "/tmp/agentzt/config.yaml" } }),
      "2026-11-28 10:00",
    );
    expect(withPath).toEqual({
      title: BACKUP_RESTORE_TITLE,
      message:
        "/tmp/agentzt/config.yaml will be restored to its state at 2026-11-28 10:00. This action can't be undone from this screen.",
      confirmLabel: "Restore",
      danger: true,
    });
    const byId = backupRestoreAsk(cp({ id: "rb-xyz" }), "now");
    expect(byId.message).toBe(
      `rb-xyz will be restored to its state at now. ${BACKUP_IRREVERSIBLE}`,
    );
  });

  it("announces the restored checkpoint by id", () => {
    expect(backupRestoredToast("rb-abc123")).toBe("Restored checkpoint rb-abc123");
  });
});
