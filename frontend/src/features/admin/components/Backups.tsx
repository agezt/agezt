// Backups.tsx — Day 26 bring-back.
//
// Admin › Backups surfaces the daemon's rollback checkpoints. The daemon
// keeps a checkpoint before any file-mutating operation (config writes,
// skill imports, channel updates, world edits) so the operator can roll
// back. The view lists checkpoints, lets the operator filter by run / kind,
// and shows a confirm dialog before applying one. Apply calls
// /api/rollback/apply and reloads the list on success.
//
// The row this view reads is the DAEMON's row, and the view names none of its
// fields: the console's rollback answer is declared in the contract
// (kernel/contract/rollbackapi), the browser's catalogue is generated from
// that declaration, and this file takes the row the catalogue renders. A
// hand-written copy of the row would be a second contract — and this one had
// drifted so far that six of its nine members were fields the daemon never
// sends, which left the Restore button permanently disabled.
import { useEffect, useMemo, useState } from "react";
import { Archive, ArrowDownToLine, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getJSON, postJSON } from "@/app/api";
import { useUI } from "@/components/ui/feedback";
import { fmtAgo, fmtTime } from "@/app/utils/utils";
import { BackupRestoreDialog } from "@/components/v2/admin/backup-dialogs";
import {
  BACKUP_ALREADY_RESTORED_TITLE,
  BACKUP_ALL_KINDS,
  BACKUP_DESCRIPTION,
  BACKUP_KIND_LABEL,
  BACKUP_LOADING,
  BACKUP_REFRESHING_LABEL,
  BACKUP_REFRESH_LABEL,
  BACKUP_RESTORED_BADGE,
  BACKUP_RUN_FILTER_LABEL,
  BACKUP_RUN_FILTER_PLACEHOLDER,
  backupAlreadyApplied,
  backupFilter,
  backupKinds,
  backupRestoredPath,
  backupRestoredToast,
  backupRunQuery,
  backupSubjectLabel,
  type BackupCheckpoint,
} from "@/lib/backup";

// The daemon's checkpoint row, as the generated catalogue renders it.
type Checkpoint = BackupCheckpoint;

export function Backups() {
  const ui = useUI();
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [runFilter, setRunFilter] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [pending, setPending] = useState<Checkpoint | null>(null);
  const [applying, setApplying] = useState(false);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const r = await getJSON("/api/rollback/checkpoints", backupRunQuery(runFilter));
      setCheckpoints(r.checkpoints || []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const kinds = useMemo(() => backupKinds(checkpoints), [checkpoints]);

  const filtered = useMemo(
    () => backupFilter(checkpoints, kindFilter),
    [checkpoints, kindFilter],
  );

  async function apply(cp: Checkpoint) {
    setApplying(true);
    try {
      await postJSON("/api/rollback/apply", { id: cp.id });
      ui.toast(backupRestoredToast(cp.id), "success");
      setPending(null);
      refresh();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="flex h-full flex-col gap-4 p-4">
      <header className="rounded-lg border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <Archive className="size-5 text-accent" />
          <h2 className="text-lg font-semibold text-fg">Backups</h2>
          <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-accent">
            Admin
          </span>
        </div>
        <p className="mt-1 text-sm text-muted">{BACKUP_DESCRIPTION}</p>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex flex-1 min-w-[180px] flex-col gap-1 text-xs font-medium text-muted">
            <span className="inline-flex items-center gap-1">
              <Filter className="size-3" /> {BACKUP_RUN_FILTER_LABEL}
            </span>
            <input
              type="text"
              value={runFilter}
              onChange={(e) => setRunFilter(e.target.value)}
              placeholder={BACKUP_RUN_FILTER_PLACEHOLDER}
              className="w-full rounded-md border border-border bg-bg px-2 py-1.5 text-sm text-fg focus:border-accent focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            <span>{BACKUP_KIND_LABEL}</span>
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className="rounded-md border border-border bg-bg px-2 py-1.5 text-sm text-fg focus:border-accent focus:outline-none"
            >
              <option value="all">{BACKUP_ALL_KINDS}</option>
              {kinds.map(([k]) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <Button onClick={refresh} disabled={loading}>
            {loading ? BACKUP_REFRESHING_LABEL : BACKUP_REFRESH_LABEL}
          </Button>
        </div>
      </header>

      {error && (
        <div className="rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger">
          {error}
        </div>
      )}

      <main className="flex-1 overflow-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-card text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">When</th>
              <th className="px-3 py-2">ID</th>
              <th className="px-3 py-2">Run</th>
              <th className="px-3 py-2">Kind</th>
              <th className="px-3 py-2">Target</th>
              <th className="px-3 py-2">Before</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && checkpoints.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-sm text-muted">
                  {BACKUP_LOADING}
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-sm text-muted">
                  No checkpoints match the filter. Run a few file-mutating actions to populate
                  this list.
                </td>
              </tr>
            ) : (
              filtered.map((cp) => (
                <tr key={cp.id} className="border-t border-border align-top hover:bg-bg/40">
                  <td className="px-3 py-2 text-xs text-muted">
                    <div>{fmtAgo(cp.created_ms)}</div>
                    <div className="text-[10px]">{fmtTime(cp.created_ms)}</div>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-fg/80" title={cp.id}>
                    {cp.id.slice(0, 12)}
                  </td>
                  <td className="px-3 py-2 text-xs text-fg/90">{cp.run_id || "—"}</td>
                  <td className="px-3 py-2">
                    <span className="rounded-full bg-bg px-2 py-0.5 text-[10px] font-medium text-fg/80">
                      {cp.kind || "—"}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-xs text-fg/90">
                    <div>{backupSubjectLabel(cp)}</div>
                    {backupRestoredPath(cp) && (
                      <div className="text-[10px] text-muted">{backupRestoredPath(cp)}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-fg/80">
                    {backupAlreadyApplied(cp) ? (
                      <span className="text-[10px] uppercase tracking-wide text-muted">
                        {BACKUP_RESTORED_BADGE}
                      </span>
                    ) : (
                      (cp.before_status || "—")
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button
                      variant="ghost"
                      onClick={() => setPending(cp)}
                      disabled={backupAlreadyApplied(cp)}
                      title={
                        backupAlreadyApplied(cp)
                          ? BACKUP_ALREADY_RESTORED_TITLE
                          : undefined
                      }
                    >
                      <ArrowDownToLine className="size-3.5" />
                      Restore
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </main>

      {pending && (
        <BackupRestoreDialog
          cp={pending}
          busy={applying}
          onCancel={() => setPending(null)}
          onConfirm={() => apply(pending)}
        />
      )}
    </div>
  );
}

