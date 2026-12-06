// V2 Sandbox — what the agents built, as a census you can drill into.
//
// WHY THIS EXISTS
//
// The sandbox answers one question: what did the agents BUILD with code_exec?
// The legacy page answered it with a grid of glass cards, one per project, and
// a second full-width panel for the files of whichever project was open. The
// shape was right and the pieces were not: the census and the drill-in were two
// different components with two different ideas of what a project is, the
// authored/generated split was computed inline in the card, and the two log
// panels below were drawn by a shared legacy component that could not say why a
// read had failed.
//
// So this is a TABLE of projects, with the census in tiles above it and one
// project's files below it:
//
//   - the tiles answer "how much is there?" before the operator reads a row —
//     projects, the files the agents wrote, the files a tool left behind, and
//     the bytes on disk;
//   - a project row says the same three numbers the card said (authored,
//     generated, size) plus when it last changed, and it opens the browser;
//   - the file browser keeps the legacy contract exactly: generated files
//     folded away by default, a filter, a window of 60 rows, and a file's
//     content under its row;
//   - the two journal-backed logs (sandbox executions, blocked egress) are
//     tables on the daemon's own cursor, and a read that FAILED says so
//     instead of rendering as an empty log.
//
// THE RULES ARE SHARED
//
// Every rule this row draws with — what counts as a file an agent wrote, what
// the browser shows, what the sentences say — comes from `lib/sandbox.ts`,
// which the legacy page reads too (src/boundaries.test.ts, R2).
import * as React from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileCode,
  FileText,
  FlaskConical,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { fmtDateTime } from "@/app/utils";
import { bytes as fmtBytes } from "@/app/format";
import {
  useNetguardLogPager,
  useWardenLogPager,
  type CursorPagerResult,
} from "@/app/cursor-pager";
import { useUI } from "@/components/ui/feedback";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button } from "@/components/ui/v2/button";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import { Field } from "@/components/ui/v2/field";
import { Label, Switch } from "@/components/ui/v2/controls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import {
  SANDBOX_FILE_WINDOW,
  SANDBOX_PROJECT_WINDOW,
  downloadText,
  sandboxCensus,
  sandboxDeleteConfirm,
  sandboxExitOk,
  sandboxFileCounts,
  sandboxFileIsCode,
  sandboxFileSentence,
  sandboxFilesEmptyReason,
  sandboxProjectSentence,
  sandboxVisibleFiles,
  type SbFile,
  type SbProject,
} from "@/lib/sandbox";

// The two windows are the SHARED guards (lib/sandbox.ts), so this row and the
// legacy page cannot disagree about what "unbounded" means. LOG_PAGE is this
// row's own: it is the daemon's cursor page, not a client-side window.
const LOG_PAGE = 50;

export function SandboxV2() {
  const ui = useUI();
  const [projects, setProjects] = React.useState<SbProject[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [win, setWin] = React.useState(SANDBOX_PROJECT_WINDOW);
  const [busy, setBusy] = React.useState<string | null>(null);
  // Which project's files are open. The table stays a census; exactly one
  // project's files render at a time, full width, below it.
  const [openProject, setOpenProject] = React.useState<string | null>(null);

  async function reload() {
    setLoading(true);
    try {
      const d = await getJSON("/api/sandbox");
      setProjects(d.projects || []);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    void reload();
    const id = setInterval(() => void reload(), 8000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const census = React.useMemo(() => sandboxCensus(projects ?? []), [projects]);
  const open = (projects ?? []).find((p) => p.name === openProject) ?? null;

  async function remove(p: SbProject) {
    // The confirmation is the SHARED object: the legacy page asks the same
    // question with the same words, so there is no second sentence to drift.
    const ok = await ui.confirm(sandboxDeleteConfirm(p));
    if (!ok) return;
    setBusy(p.name);
    try {
      await postAction("/api/sandbox/delete", { project: p.name });
      ui.toast(`Deleted "${p.name}"`, "success");
      if (openProject === p.name) setOpenProject(null);
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page
      icon={FlaskConical}
      title="Sandbox"
      description={
        projects
          ? `${sandboxProjectSentence(projects.length)} — what the agents built with code_exec, and what they left behind.`
          : undefined
      }
      width="full"
      actions={
        <Button variant="ghost" onClick={() => void reload()} disabled={loading} title="Reload">
          <RefreshCw className={loading ? "animate-spin" : undefined} />
        </Button>
      }
    >
      {projects && projects.length > 0 && (
        <StatGrid>
          <StatTile
            icon={FlaskConical}
            label="Projects"
            value={census.projects}
            hint="Every persistent project an agent built with code_exec"
          />
          <StatTile
            icon={FileCode}
            label="Authored files"
            value={census.authored}
            tone="accent"
            hint="What the agents wrote"
          />
          <StatTile
            icon={FileText}
            label="Generated files"
            value={census.generated}
            hint="VCS internals, vendored dependencies, caches and build output — on disk, but not what an agent wrote"
          />
          <StatTile
            label="On disk"
            value={fmtBytes(census.bytes)}
            hint="The total size of every project"
          />
        </StatGrid>
      )}

      {err ? (
        <ErrorState message={err} onRetry={() => void reload()} />
      ) : !projects ? (
        <LoadingState label="Sandbox" />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FlaskConical}
          title="No sandbox projects yet"
          description="When an agent runs code_exec with a project name, its files appear here."
        />
      ) : (
        <>
          <Table caption="The sandbox projects the agents built">
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell className="w-72">Project</TableHeaderCell>
                <TableHeaderCell className="w-28" align="right">
                  Authored
                </TableHeaderCell>
                <TableHeaderCell className="w-28" align="right">
                  Generated
                </TableHeaderCell>
                <TableHeaderCell className="w-28" align="right">
                  Size
                </TableHeaderCell>
                <TableHeaderCell className="w-48">Modified</TableHeaderCell>
                <TableHeaderCell className="w-44" align="right">
                  Actions
                </TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {projects.slice(0, win).map((p) => {
                const counts = sandboxFileCounts(p.files);
                const isOpen = openProject === p.name;
                return (
                  <TableRow key={p.name}>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setOpenProject(isOpen ? null : p.name)}
                        aria-expanded={isOpen}
                        title={`Browse ${p.name}`}
                        className="flex w-full items-center gap-field-gap text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                      >
                        {isOpen ? (
                          <ChevronDown className="size-3.5 shrink-0 text-ink-muted" />
                        ) : (
                          <ChevronRight className="size-3.5 shrink-0 text-ink-muted" />
                        )}
                        <span className="truncate font-medium text-ink-primary">{p.name}</span>
                      </button>
                    </TableCell>
                    <TableCell align="right" className="tabular-nums">
                      <span title="Files the agents wrote">{counts.authored}</span>
                    </TableCell>
                    <TableCell align="right" className="tabular-nums text-ink-muted">
                      <span title="Files a tool left behind">{counts.generated}</span>
                    </TableCell>
                    <TableCell align="right" mono>
                      {fmtBytes(p.total_bytes)}
                    </TableCell>
                    <TableCell mono>{fmtDateTime(p.modified_unix)}</TableCell>
                    <TableCell align="right">
                      <span className="inline-flex items-center gap-row-gap">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setOpenProject(isOpen ? null : p.name)}
                        >
                          {isOpen ? "Close" : "Browse"}
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => void remove(p)}
                          disabled={busy === p.name}
                          title="Delete project"
                        >
                          <Trash2 />
                        </Button>
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {projects.length > SANDBOX_PROJECT_WINDOW && (
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              onClick={() => setWin((w) => w + SANDBOX_PROJECT_WINDOW)}
            >
              Load {Math.min(SANDBOX_PROJECT_WINDOW, projects.length - win)} more projects
            </Button>
          )}
          {open && <FileBrowser key={open.name} project={open} />}
        </>
      )}

      <SandboxLogs />
    </Page>
  );
}

/**
 * One project's files — the drill-in under the census.
 *
 * Generated files are folded away by default and the filter narrows what is
 * left; both are the legacy contract, unchanged. The window resets whenever
 * either changes, so a new result set starts at the top instead of inheriting a
 * scrolled-open window from the last one.
 */
function FileBrowser({ project }: { project: SbProject }) {
  const [query, setQuery] = React.useState("");
  const [showNoise, setShowNoise] = React.useState(false);
  const [win, setWin] = React.useState(SANDBOX_FILE_WINDOW);

  const { generated } = sandboxFileCounts(project.files);
  const visible = sandboxVisibleFiles(project.files, query, showNoise);

  React.useEffect(() => {
    setWin(SANDBOX_FILE_WINDOW);
  }, [query, showNoise]);

  return (
    <section className="rounded-control border border-line-default bg-surface-raised p-block">
      <div className="mb-field-gap flex flex-wrap items-center gap-field-gap">
        <FileCode className="size-4 shrink-0 text-ink-muted" />
        <h2 className="text-sm font-semibold text-ink-primary">{project.name}</h2>
        <span className="text-xs text-ink-muted">
          {sandboxFileSentence(visible.length, project.file_count)}
        </span>
      </div>

      <div className="mb-field-gap flex flex-wrap items-end gap-block">
        <Field id="sandbox-file-filter" label="Filter files" className="w-64">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="filter files…"
            className="h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          />
        </Field>
        {generated > 0 && (
          <div className="flex items-center gap-field-gap pb-1">
            <Switch
              id="sandbox-show-generated"
              checked={showNoise}
              onCheckedChange={setShowNoise}
              aria-label="Show generated files"
            />
            <Label htmlFor="sandbox-show-generated">
              {showNoise ? "Hide" : "Show"} generated files ({generated})
            </Label>
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="text-xs text-ink-muted">
          {sandboxFilesEmptyReason(project.file_count, query)}
        </p>
      ) : (
        <>
          <Table caption={`The files inside ${project.name}`}>
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell>File</TableHeaderCell>
                <TableHeaderCell className="w-28" align="right">
                  Size
                </TableHeaderCell>
                <TableHeaderCell className="w-28" align="right">
                  Actions
                </TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {visible.slice(0, win).map((f) => (
                <FileRow key={f.name} project={project.name} file={f} />
              ))}
            </TableBody>
          </Table>
          {visible.length > SANDBOX_FILE_WINDOW && (
            <Button
              variant="secondary"
              size="sm"
              className="mt-field-gap"
              onClick={() => setWin((w) => w + SANDBOX_FILE_WINDOW)}
            >
              Load {Math.min(SANDBOX_FILE_WINDOW, visible.length - win)} more files
            </Button>
          )}
        </>
      )}
    </section>
  );
}

/** One file: its name, its size, its content on demand, and a download. */
function FileRow({ project, file }: { project: string; file: SbFile }) {
  const [open, setOpen] = React.useState(false);
  const [content, setContent] = React.useState<string | null>(null);
  const [truncated, setTruncated] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  // ensureContent fetches (once) and returns the file's content — shared by the
  // expand toggle and the download button.
  async function ensureContent(): Promise<string | null> {
    if (content !== null) return content;
    setLoading(true);
    try {
      const d = await getJSON("/api/sandbox_file", { project, file: file.name });
      const text = d.content ?? "";
      setContent(text);
      setTruncated(!!d.truncated);
      setErr(null);
      return text;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next) await ensureContent();
  }

  async function download() {
    const text = await ensureContent();
    if (text !== null) downloadText(file.name.split("/").pop() || "file.txt", text);
  }

  const Icon = sandboxFileIsCode(file.name) ? FileCode : FileText;

  return (
    <>
      <TableRow>
        <TableCell>
          <button
            type="button"
            onClick={() => void toggle()}
            aria-expanded={open}
            title={`Show ${file.name}`}
            className="flex w-full items-center gap-field-gap text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {open ? (
              <ChevronDown className="size-3.5 shrink-0 text-ink-muted" />
            ) : (
              <ChevronRight className="size-3.5 shrink-0 text-ink-muted" />
            )}
            <Icon className="size-3.5 shrink-0 text-ink-muted" />
            <span className="truncate font-mono text-xs text-ink-primary">{file.name}</span>
          </button>
        </TableCell>
        <TableCell align="right" mono>
          {fmtBytes(file.bytes)}
        </TableCell>
        <TableCell align="right">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void download()}
            disabled={loading}
            title="Download file"
          >
            <Download />
          </Button>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow>
          <TableCell colSpan={3}>
            {err ? (
              <p className="text-xs text-status-bad">{err}</p>
            ) : loading ? (
              <p className="text-xs text-ink-muted">loading…</p>
            ) : (
              <>
                {truncated && (
                  <p className="mb-field-gap text-xs text-status-warn">
                    truncated to first 256 KiB
                  </p>
                )}
                <pre className="max-h-96 overflow-auto rounded-control border border-line-subtle bg-surface-inset p-inline text-[11px] leading-relaxed text-ink-secondary">
                  <code>{content}</code>
                </pre>
              </>
            )}
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/** The two journal-backed logs the sandbox row carries. */
function SandboxLogs() {
  const warden = useWardenLogPager(LOG_PAGE);
  const netguard = useNetguardLogPager(LOG_PAGE);
  return (
    <>
      <LogTable
        icon={FlaskConical}
        title="Sandbox executions"
        caption="The sandboxed executions the daemon recorded"
        columns={["Agent", "Tool", "Language", "Exit", "When"]}
        pager={warden}
        renderRow={(r) => (
          <>
            <TableCell mono>{String(r.agent || "")}</TableCell>
            <TableCell>{String(r.tool || "")}</TableCell>
            <TableCell>
              <Badge tone="neutral">{String(r.lang || "")}</Badge>
            </TableCell>
            <TableCell>
              <Badge tone={sandboxExitOk(r.exit_code) ? "good" : "bad"}>
                exit {String(r.exit_code ?? "")}
              </Badge>
            </TableCell>
            <TableCell mono>
              {r.ts_unix_ms != null ? fmtDateTime(r.ts_unix_ms as number) : ""}
            </TableCell>
          </>
        )}
      />
      <LogTable
        icon={ShieldAlert}
        title="Blocked egress"
        caption="The outbound connections the daemon blocked"
        columns={["Agent", "Destination", "Protocol", "Action", "When"]}
        pager={netguard}
        renderRow={(r) => (
          <>
            <TableCell mono>{String(r.agent || "")}</TableCell>
            <TableCell className="truncate">
              {String(r.dest_host || "")}:{String(r.dest_port || "")}
            </TableCell>
            <TableCell>
              <Badge tone="neutral">{String(r.protocol || "")}</Badge>
            </TableCell>
            <TableCell>
              <Badge tone="bad">{String(r.action || "")}</Badge>
            </TableCell>
            <TableCell mono>
              {r.ts_unix_ms != null ? fmtDateTime(r.ts_unix_ms as number) : ""}
            </TableCell>
          </>
        )}
      />
    </>
  );
}

/**
 * One cursor-paginated log, as a table.
 *
 * The legacy panel drew the same rows as a list and said nothing when the read
 * FAILED — an empty log and a dead endpoint looked identical. Here a failed
 * read says so, and the "nothing in the loaded pages" line keeps the difference
 * between "no rows yet" and "there are more pages behind the cursor".
 */
function LogTable<T extends Record<string, unknown> & { seq: number }>({
  icon: Icon,
  title,
  caption,
  columns,
  pager,
  renderRow,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  caption: string;
  columns: string[];
  pager: CursorPagerResult<T>;
  renderRow: (row: T) => React.ReactNode;
}) {
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-block">
      <div className="mb-field-gap flex items-center gap-field-gap text-sm font-medium text-ink-primary">
        <Icon className="size-4 shrink-0 text-ink-muted" />
        {title}
        {!pager.loading && <span className="text-xs text-ink-muted">({pager.paged.length})</span>}
      </div>

      {pager.error ? (
        <p className="text-xs text-status-bad">{pager.error}</p>
      ) : pager.loading && pager.paged.length === 0 ? (
        <p className="text-xs text-ink-muted">loading…</p>
      ) : pager.paged.length === 0 && !pager.hasMore ? (
        <p className="text-xs text-ink-muted">no entries yet</p>
      ) : (
        <>
          {pager.paged.length === 0 && (
            <p className="text-xs text-ink-muted">
              nothing in the loaded pages — load more to search further back
            </p>
          )}
          {pager.paged.length > 0 && (
            <Table caption={caption}>
              <TableHead>
                <TableHeaderRow>
                  {columns.map((c) => (
                    <TableHeaderCell key={c}>{c}</TableHeaderCell>
                  ))}
                </TableHeaderRow>
              </TableHead>
              <TableBody>
                {pager.paged.map((row) => (
                  <TableRow key={row.seq}>{renderRow(row)}</TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {pager.moreError && (
            <p className="mt-field-gap text-xs text-status-bad">{pager.moreError}</p>
          )}
          {pager.hasMore && (
            <Button
              variant="secondary"
              size="sm"
              className="mt-field-gap"
              onClick={() => void pager.loadMore()}
              disabled={pager.loadingMore}
            >
              {pager.loadingMore ? "Loading…" : `Load ${LOG_PAGE} more`}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
