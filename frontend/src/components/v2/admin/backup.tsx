// V2 Backups — Admin › Backups (V2-3h).
//
// WHY THIS EXISTS
//
// Backups surfaces the daemon's rollback checkpoints: the list, the run / kind
// filter, and a confirm before a checkpoint is applied. The legacy page
// answered with a hand-rolled `Confirm`, a native `<select>` and a hand-styled
// `<table>`, with the row derivations and filter copied inline.
//
// This is the same contract on the V2 layer:
//
//   - the row derivations, the filter, the restore ask and the restore toast
//     come from `lib/backup.ts` (R2), which the legacy page reads too;
//   - the checkpoints are one TABLE (shared `Table`), the kind filter is the
//     shared Radix `Select`, the run filter is a `Field` around an input;
//   - the restore confirmation is the shared `./backup-dialogs` Radix dialog,
//     which the legacy page opens too — the legacy `Confirm` is gone;
//   - a failed read is an `ErrorState` with a retry, the first load is the
//     shared `LoadingState`, an empty list is the shared `EmptyState`.
//
// The row this view reads is the DAEMON's row, as the generated catalogue
// renders it (`RollbackCheckpointsResponse["checkpoints"][number]`).
import * as React from "react";
import { Archive, ArrowDownToLine, Filter, RefreshCw } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { fmtAgo, fmtTime } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Label } from "@/components/ui/v2/controls";
import { Field } from "@/components/ui/v2/field";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/v2/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { BackupRestoreDialog } from "./backup-dialogs";
import {
  BACKUP_ALL_KINDS,
  BACKUP_ALREADY_RESTORED_TITLE,
  BACKUP_DESCRIPTION,
  BACKUP_EMPTY_HINT,
  BACKUP_EMPTY_TITLE,
  BACKUP_KIND_LABEL,
  BACKUP_LIST_LABEL,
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

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

export function BackupsV2() {
  const { toast } = useUI();
  const [checkpoints, setCheckpoints] = React.useState<BackupCheckpoint[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [runFilter, setRunFilter] = React.useState("");
  const [kindFilter, setKindFilter] = React.useState("all");
  const [pending, setPending] = React.useState<BackupCheckpoint | null>(null);
  const [applying, setApplying] = React.useState(false);

  async function fetchCheckpoints(runFilterValue: string) {
    setLoading(true);
    setError(null);
    try {
      const r = await getJSON("/api/rollback/checkpoints", backupRunQuery(runFilterValue));
      setCheckpoints(r.checkpoints || []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function refresh() {
    return fetchCheckpoints(runFilter);
  }

  React.useEffect(() => {
    void fetchCheckpoints("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function apply(cp: BackupCheckpoint) {
    setApplying(true);
    try {
      await postJSON("/api/rollback/apply", { id: cp.id });
      toast(backupRestoredToast(cp.id), "success");
      setPending(null);
      await refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setApplying(false);
    }
  }

  const kinds = React.useMemo(() => backupKinds(checkpoints || []), [checkpoints]);
  const filtered = React.useMemo(
    () => backupFilter(checkpoints || [], kindFilter),
    [checkpoints, kindFilter],
  );
  const empty = checkpoints === null || filtered.length === 0;

  return (
    <Page
      icon={Archive}
      title="Backups"
      description={BACKUP_DESCRIPTION}
      width="wide"
      mode="scroll"
      className="gap-block"
      actions={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void refresh()}
          disabled={loading}
          aria-label={loading ? BACKUP_REFRESHING_LABEL : BACKUP_REFRESH_LABEL}
        >
          <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />{" "}
          {loading ? BACKUP_REFRESHING_LABEL : BACKUP_REFRESH_LABEL}
        </Button>
      }
    >
      <div className="flex flex-col gap-block px-gutter pb-section">
        <div className="flex flex-wrap items-end gap-block">
          <Field
            id="backup-run-filter"
            label={
              <span className="inline-flex items-center gap-field-gap">
                <Filter className="size-3" /> {BACKUP_RUN_FILTER_LABEL}
              </span>
            }
            className="min-w-56 flex-1"
          >
            <input
              value={runFilter}
              onChange={(e) => setRunFilter(e.target.value)}
              placeholder={BACKUP_RUN_FILTER_PLACEHOLDER}
              className={INPUT_CLASS}
            />
          </Field>
          <div className="grid gap-field-gap">
            <Label htmlFor="backup-kind-filter">{BACKUP_KIND_LABEL}</Label>
            <Select value={kindFilter} onValueChange={setKindFilter}>
              <SelectTrigger
                id="backup-kind-filter"
                aria-label={BACKUP_KIND_LABEL}
                className="w-48"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{BACKUP_ALL_KINDS}</SelectItem>
                {kinds.map(([k]) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {error ? (
          <ErrorState message={error} onRetry={() => void refresh()} />
        ) : checkpoints === null && loading ? (
          <LoadingState label="checkpoints" />
        ) : empty ? (
          <EmptyState icon={Archive} title={BACKUP_EMPTY_TITLE} description={BACKUP_EMPTY_HINT} />
        ) : (
          <div className="overflow-hidden rounded-control border border-line-subtle bg-surface-raised">
            <Table caption={BACKUP_LIST_LABEL}>
              <TableHead>
                <TableHeaderRow>
                  <TableHeaderCell className="w-32">When</TableHeaderCell>
                  <TableHeaderCell className="w-28">ID</TableHeaderCell>
                  <TableHeaderCell className="w-28">Run</TableHeaderCell>
                  <TableHeaderCell className="w-36">Kind</TableHeaderCell>
                  <TableHeaderCell>Target</TableHeaderCell>
                  <TableHeaderCell className="w-28">Before</TableHeaderCell>
                  <TableHeaderCell align="right" className="w-32">
                    Actions
                  </TableHeaderCell>
                </TableHeaderRow>
              </TableHead>
              <TableBody>
                {filtered.map((cp) => {
                    const applied = backupAlreadyApplied(cp);
                    const path = backupRestoredPath(cp);
                    return (
                      <TableRow key={cp.id}>
                        <TableCell className="text-xs text-ink-muted">
                          <div>{fmtAgo(cp.created_ms)}</div>
                          <div className="text-[11px]">{fmtTime(cp.created_ms)}</div>
                        </TableCell>
                        <TableCell mono>
                          <span className="block truncate" title={cp.id}>
                            {cp.id.slice(0, 12)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="block truncate text-xs text-ink-secondary">
                            {cp.run_id || "—"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge tone="neutral">{cp.kind || "—"}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="min-w-0">
                            <div className="truncate text-xs text-ink-secondary">
                              {backupSubjectLabel(cp)}
                            </div>
                            {path && (
                              <div className="truncate text-[11px] text-ink-muted">{path}</div>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {applied ? (
                            <Badge tone="neutral">{BACKUP_RESTORED_BADGE}</Badge>
                          ) : (
                            <span className="text-xs text-ink-secondary">
                              {cp.before_status || "—"}
                            </span>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setPending(cp)}
                            disabled={applied || applying}
                            title={applied ? BACKUP_ALREADY_RESTORED_TITLE : undefined}
                            aria-label={`Restore checkpoint ${cp.id}`}
                          >
                            <ArrowDownToLine className="size-3.5" /> Restore
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {pending && (
        <BackupRestoreDialog
          cp={pending}
          busy={applying}
          onCancel={() => setPending(null)}
          onConfirm={() => void apply(pending)}
        />
      )}
    </Page>
  );
}
