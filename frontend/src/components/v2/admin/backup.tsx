// Backups: what was kept before something was changed, newest first, each with one button
// that brings it back.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { fmtDateTime, fmtWhen } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Field } from "@/components/ui/v2/field";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { Input } from "@/components/ui/v2/input";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { openRun } from "@/lib/runnav";
import { BackupRestoreDialog } from "./backup-dialogs";
import {
  BACKUP_DESCRIPTION,
  BACKUP_EMPTY_HINT,
  BACKUP_EMPTY_TITLE,
  backupAlreadyApplied,
  backupBlocked,
  backupFilter,
  backupKindLabel,
  backupKinds,
  backupName,
  backupRestoredToast,
  backupRunQuery,
  type BackupCheckpoint,
} from "@/lib/backup";

/** How many backups are drawn at once. */
const WINDOW = 60;

export function BackupsV2() {
  const { toast } = useUI();
  const [checkpoints, setCheckpoints] = React.useState<BackupCheckpoint[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  // The run the list was read for, apart from what is being typed.
  const [run, setRun] = React.useState("");
  const [draft, setDraft] = React.useState("");
  const [kind, setKind] = React.useState("all");
  const [limit, setLimit] = React.useState(WINDOW);
  const [pending, setPending] = React.useState<BackupCheckpoint | null>(null);
  const [applying, setApplying] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const r = await getJSON("/api/rollback/checkpoints", backupRunQuery(run));
      setCheckpoints(r.checkpoints || []);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [run]);

  React.useEffect(() => {
    void load();
  }, [load]);

  function onlyRun(id: string) {
    setRun(id.trim());
    setDraft(id.trim());
    setKind("all");
    setLimit(WINDOW);
  }

  async function apply(cp: BackupCheckpoint) {
    setApplying(true);
    try {
      await postJSON("/api/rollback/apply", { id: cp.id });
      toast(backupRestoredToast(cp), "success");
      setPending(null);
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setApplying(false);
    }
  }

  const kinds = React.useMemo(() => backupKinds(checkpoints || []), [checkpoints]);
  const listed = React.useMemo(() => backupFilter(checkpoints || [], kind), [checkpoints, kind]);

  return (
    <Page
      title="Backups"
      description={BACKUP_DESCRIPTION}
      className="gap-block"
      actions={
        <Button variant="ghost" size="icon" onClick={() => void load()} disabled={loading} title="Refresh" aria-label="Refresh">
          <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
        </Button>
      }
    >
      {run && (
        <div className="flex flex-wrap items-center gap-row-gap text-sm text-ink-secondary">
          <span className="min-w-0 break-all">Only what the run {run} changed</span>
          <Button size="sm" onClick={() => onlyRun("")}>
            Show all
          </Button>
        </div>
      )}
      {error ? (
        <ErrorState title="The backups could not be read" message={error} onRetry={() => void load()} />
      ) : checkpoints === null ? (
        <LoadingState label="Backups" />
      ) : checkpoints.length === 0 ? (
        run ? (
          <p className="text-sm text-ink-muted">Nothing was kept for this run.</p>
        ) : (
          <EmptyState title={BACKUP_EMPTY_TITLE} description={BACKUP_EMPTY_HINT} />
        )
      ) : (
        <>
          {kinds.length > 1 && (
            <FilterChips
              ariaLabel="Kind of backup"
              value={kind}
              onChange={(k) => {
                setKind(k);
                setLimit(WINDOW);
              }}
              items={[
                { id: "all", label: "All", count: checkpoints.length },
                ...kinds.map(([id, count]) => ({ id, label: backupKindLabel(id, true), count })),
              ]}
            />
          )}
          <ul aria-label="Backups" className="divide-y divide-line-subtle border-y border-line-subtle">
            {listed.slice(0, limit).map((cp) => (
              <Backup key={cp.id} cp={cp} onRestore={() => setPending(cp)} />
            ))}
          </ul>
          {listed.length > limit && (
            <Button className="w-fit" onClick={() => setLimit(limit + WINDOW)}>
              Show more of the {listed.length - limit} others
            </Button>
          )}
        </>
      )}

      {(run || (checkpoints?.length ?? 0) > 0) && (
        <Disclosure summary="Only one run">
          <form
            className="flex max-w-xl flex-wrap items-end gap-field-gap px-field-gap pt-field-gap"
            onSubmit={(e) => {
              e.preventDefault();
              onlyRun(draft);
            }}
          >
            <Field id="backup-run" label="ID of the run" className="min-w-56 flex-1">
              <Input value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" />
            </Field>
            <Button type="submit">Show</Button>
          </form>
        </Disclosure>
      )}

      {pending && (
        <BackupRestoreDialog cp={pending} busy={applying} onCancel={() => setPending(null)} onConfirm={() => void apply(pending)} />
      )}
    </Page>
  );
}

function Backup({ cp, onRestore }: { cp: BackupCheckpoint; onRestore: () => void }) {
  const { name, folder } = backupName(cp);
  const blocked = backupBlocked(cp);
  const file = cp.kind === "file.snapshot";
  return (
    <li aria-label={name} className="flex flex-wrap items-center gap-x-inline gap-y-field-gap py-inline">
      <div className="min-w-0 flex-1 basis-56">
        <p className="break-words text-sm font-medium text-ink-primary [overflow-wrap:anywhere]">{name}</p>
        <p className="text-sm text-ink-muted [overflow-wrap:anywhere]">
          {file ? folder || "File" : backupKindLabel(cp.kind)}
          {!file && cp.before_status && `, it was “${cp.before_status}”`}
        </p>
        {blocked && <p className="text-sm text-ink-muted">{blocked}</p>}
      </div>
      <span className="text-sm text-ink-muted" title={fmtDateTime(cp.created_ms)}>
        {fmtWhen(cp.created_ms)}
      </span>
      <div className="flex items-center justify-end gap-1 sm:w-52">
        {cp.run_id && (
          <Button variant="ghost" size="sm" onClick={() => openRun(cp.run_id!)} aria-label={`Open the run that changed ${name}`}>
            Open run
          </Button>
        )}
        <span className="sm:w-28 sm:text-right">
          {backupAlreadyApplied(cp) ? (
            <span className="text-sm text-ink-muted" title={fmtDateTime(cp.applied_ms!)}>
              Brought back
            </span>
          ) : (
            !blocked && (
              <Button size="sm" onClick={onRestore} aria-label={`Bring back ${name}`}>
                Bring back
              </Button>
            )
          )}
        </span>
      </div>
    </li>
  );
}
