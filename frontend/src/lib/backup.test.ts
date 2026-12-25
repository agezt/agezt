// What a backup is called, whether it can be put back, and what the question before it says.
import { describe, expect, it } from "vitest";
import {
  backupAlreadyApplied,
  backupBlocked,
  backupDeletes,
  backupFilter,
  backupKindLabel,
  backupKinds,
  backupName,
  backupRestoreAsk,
  backupRestoredPath,
  backupRestoredToast,
  backupRunQuery,
  type BackupCheckpoint,
} from "@/lib/backup";

function cp(over: Partial<BackupCheckpoint> = {}): BackupCheckpoint {
  return { id: "rb-1", kind: "file.snapshot", action: "file.write", subject_id: "", created_ms: 1, ...over };
}

describe("what a backup is called", () => {
  it("splits a file into its name and its folder, with either slash", () => {
    expect(backupName(cp({ subject_name: "notes/2026/todo.md" }))).toEqual({ name: "todo.md", folder: "notes/2026" });
    expect(backupName(cp({ subject_name: "C:\\work\\a.txt" }))).toEqual({ name: "a.txt", folder: "C:\\work" });
    expect(backupName(cp({ subject_name: "todo.md" }))).toEqual({ name: "todo.md", folder: "" });
  });

  it("keeps the whole name of anything else, and falls back to what there is", () => {
    expect(backupName(cp({ kind: "skill.status", subject_name: "a/b" }))).toEqual({ name: "a/b", folder: "" });
    expect(backupName(cp({ kind: "config.setting", subject_id: "AGEZT_MODEL" })).name).toBe("AGEZT_MODEL");
    expect(backupName(cp({ before: { abs_path: "/w/x.md" } })).name).toBe("x.md");
    expect(backupName(cp()).name).toBe("file.write");
  });

  it("names the kinds in words and keeps the name of an unknown one", () => {
    expect(backupKindLabel("file.snapshot")).toBe("File");
    expect(backupKindLabel("config.setting", true)).toBe("Settings");
    expect(backupKindLabel("new.kind")).toBe("new.kind");
    expect(backupKindLabel(undefined)).toBe("Other");
  });

  it("reads the path only from a text that is not empty", () => {
    expect(backupRestoredPath(cp({ before: { abs_path: "/tmp/file" } }))).toBe("/tmp/file");
    expect(backupRestoredPath(cp({ before: { abs_path: "" } }))).toBeNull();
    expect(backupRestoredPath(cp({ before: { abs_path: 42 } }))).toBeNull();
    expect(backupRestoredPath(cp())).toBeNull();
  });
});

describe("whether it can be put back", () => {
  it("is done once: a time above zero means it was", () => {
    expect(backupAlreadyApplied(cp({ applied_ms: 5 }))).toBe(true);
    expect(backupAlreadyApplied(cp({ applied_ms: 0 }))).toBe(false);
    expect(backupAlreadyApplied(cp())).toBe(false);
  });

  it("is refused for a setting whose old value was not kept", () => {
    expect(backupBlocked(cp({ kind: "config.setting", before: { rollbackable: false } }))).toMatch(/not kept/);
    expect(backupBlocked(cp({ kind: "config.setting", before: { rollbackable: true } }))).toBeNull();
    expect(backupBlocked(cp({ kind: "config.setting" }))).toBeNull();
    expect(backupBlocked(cp({ before: { rollbackable: false } }))).toBeNull();
  });
});

describe("the lists", () => {
  it("sends the trimmed run, or nothing when it is blank", () => {
    expect(backupRunQuery("  run-1 ")).toEqual({ run_id: "run-1" });
    expect(backupRunQuery("")).toBeUndefined();
    expect(backupRunQuery("   ")).toBeUndefined();
  });

  it("counts the kinds, the most frequent first, without the empty one", () => {
    const rows = [cp({ kind: "a" }), cp({ kind: "b" }), cp({ kind: "b" }), cp({ kind: "" })];
    expect(backupKinds(rows)).toEqual([["b", 2], ["a", 1]]);
    expect(backupFilter(rows, "b")).toHaveLength(2);
    expect(backupFilter(rows, "all")).toBe(rows);
  });
});

describe("the question before it is put back", () => {
  it("says that later changes of a file are lost", () => {
    const ask = backupRestoreAsk(cp({ subject_name: "a/x.md", before: { exists: true } }), "Monday");
    expect(ask.title).toBe("Bring back x.md?");
    expect(ask.message).toBe(
      "The file becomes what it was on Monday. Everything that was changed in it since then is lost. This cannot be undone from here.",
    );
    expect(ask.danger).toBe(false);
  });

  it("says that a file which did not exist then is deleted", () => {
    const row = cp({ subject_name: "x.md", before: { exists: false } });
    const ask = backupRestoreAsk(row, "Monday");
    expect(ask).toEqual({
      title: "Delete x.md?",
      message: "There was no such file on Monday, so bringing back that moment deletes it. This cannot be undone from here.",
      confirmLabel: "Delete it",
      danger: true,
    });
    expect(backupRestoredToast(row)).toBe("x.md is deleted");
  });

  it("counts a file as deleted unless the backup says it existed, as the daemon does", () => {
    expect(backupDeletes(cp({ before: { exists: true } }))).toBe(false);
    expect(backupDeletes(cp({ before: { exists: false } }))).toBe(true);
    expect(backupDeletes(cp({ before: { abs_path: "/w/x" } }))).toBe(true);
    expect(backupDeletes(cp({ kind: "config.setting", before: {} }))).toBe(false);
  });

  it("says what a setting, a skill and anything else become", () => {
    const setting = (set: boolean) =>
      backupRestoreAsk(cp({ kind: "config.setting", subject_id: "AGEZT_MODEL", before: { set } }), "Monday").message;
    expect(setting(true)).toContain("gets back the value it had on Monday");
    expect(setting(false)).toContain("becomes empty again");
    expect(backupRestoreAsk(cp({ kind: "skill.status", before_status: "paused" }), "Monday").message).toContain("goes back to “paused”");
    expect(backupRestoreAsk(cp({ kind: "workflow.snapshot" }), "Monday").message).toContain("It becomes what it was on Monday");
    expect(backupRestoredToast(cp({ subject_name: "x.md", before: { exists: true } }))).toBe("x.md is back");
  });
});
