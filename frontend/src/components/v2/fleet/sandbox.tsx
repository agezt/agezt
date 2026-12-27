// What the agents built when they ran code, and what those programs did: which ones ran and
// which connections were stopped.
import * as React from "react";
import { ChevronDown, Download, Trash2 } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { cn, fmtDateTime } from "@/app/utils";
import { bytes as fmtBytes } from "@/app/format";
import {
  useNetguardLogPager,
  useWardenLogPager,
  type CursorPagerResult,
} from "@/app/cursor-pager";
import { useUI } from "@/components/feedback";
import { Page, EmptyState, ErrorState, LoadingState, Section } from "@/components/ui/v2/page";
import { Badge, Button } from "@/components/ui/v2/button";
import { Input } from "@/components/ui/v2/input";
import { Label, Switch } from "@/components/ui/v2/controls";
import { ActionsMenu, ReloadButton, Unread, Verbatim } from "@/components/v2/fleet/parts";
import { count, plain, whenPast } from "@/components/v2/fleet/words";
import { took } from "@/components/v2/observe/words";
import {
  SANDBOX_FILE_WINDOW,
  SANDBOX_PROJECT_WINDOW,
  downloadText,
  sandboxCensus,
  sandboxDeleteConfirm,
  sandboxFileCounts,
  sandboxFileSentence,
  sandboxFilesEmptyReason,
  sandboxProjectSentence,
  sandboxVisibleFiles,
  type SbFile,
  type SbProject,
} from "@/lib/sandbox";

const LOG_PAGE = 50;

export function SandboxV2() {
  const ui = useUI();
  const [projects, setProjects] = React.useState<SbProject[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [win, setWin] = React.useState(SANDBOX_PROJECT_WINDOW);
  const [busy, setBusy] = React.useState<string | null>(null);
  // One project is open at a time.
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

  const size = sandboxCensus(projects ?? []).bytes;

  async function remove(p: SbProject) {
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
      title="Sandbox"
      description="What your agents built by running code."
      actions={<ReloadButton onClick={() => void reload()} loading={loading} />}
    >
      {err ? (
        <ErrorState title="The projects could not be read" message={err} onRetry={() => void reload()} />
      ) : !projects ? (
        <LoadingState label="Sandbox" />
      ) : projects.length === 0 ? (
        <EmptyState title="No projects yet" description="When an agent writes and runs code under a project name, its files show up here." />
      ) : (
        <Section title="Projects" aside={`${sandboxProjectSentence(projects.length)}, ${fmtBytes(size)}`}>
          <ul aria-label="Projects" className="divide-y divide-line-subtle">
            {projects.slice(0, win).map((p) => (
              <ProjectRow
                key={p.name}
                project={p}
                open={openProject === p.name}
                busy={busy === p.name}
                onToggle={() => setOpenProject((cur) => (cur === p.name ? null : p.name))}
                onDelete={() => void remove(p)}
              />
            ))}
          </ul>
          {projects.length > win && (
            <Button className="justify-self-start self-start" onClick={() => setWin((w) => w + SANDBOX_PROJECT_WINDOW)}>
              Show {Math.min(SANDBOX_PROJECT_WINDOW, projects.length - win)} more projects
            </Button>
          )}
        </Section>
      )}

      <SandboxLogs />
    </Page>
  );
}

function ProjectRow({
  project: p,
  open,
  busy,
  onToggle,
  onDelete,
}: {
  project: SbProject;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const id = React.useId();
  const files = sandboxFileCounts(p.files);
  // The daemon sends this one in seconds.
  const changed = p.modified_unix ? p.modified_unix * 1000 : 0;
  return (
    <li>
      <div className="flex items-center gap-field-gap">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-labelledby={id}
          className="-ml-2 flex min-w-0 flex-1 items-center gap-inline rounded-lg px-2 py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <span className="min-w-0 flex-1">
            <span id={id} className="block break-words font-medium text-ink-primary">
              {p.name}
            </span>
            <span className="block text-sm text-ink-muted" title={changed ? fmtDateTime(changed) : undefined}>
              {plain(
                [
                  count(files.authored, "file"),
                  files.generated > 0 && `${files.generated} more left by tools`,
                  fmtBytes(p.total_bytes),
                  changed > 0 && `changed ${whenPast(changed)}`,
                ]
                  .filter(Boolean)
                  .join(", "),
              )}
            </span>
          </span>
          <ChevronDown className={cn("size-4 shrink-0 text-ink-muted transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        <ActionsMenu
          of={`project ${p.name}`}
          actions={[{ label: "Delete project", icon: Trash2, danger: true, disabled: busy, onSelect: onDelete }]}
        />
      </div>
      {open && <FileBrowser project={p} />}
    </li>
  );
}

/** One project's files. What tools left behind is hidden until it is asked for. */
function FileBrowser({ project }: { project: SbProject }) {
  const [query, setQuery] = React.useState("");
  const [showNoise, setShowNoise] = React.useState(false);
  const [win, setWin] = React.useState(SANDBOX_FILE_WINDOW);
  const noiseId = React.useId();

  const { generated } = sandboxFileCounts(project.files);
  const visible = sandboxVisibleFiles(project.files, query, showNoise);

  React.useEffect(() => {
    setWin(SANDBOX_FILE_WINDOW);
  }, [query, showNoise]);

  return (
    <div className="grid gap-inline pb-gutter pt-field-gap">
      <div className="flex flex-wrap items-center gap-inline">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search files"
          aria-label="Search files"
          className="min-w-0 flex-1 basis-48"
        />
        {generated > 0 && (
          <div className="flex items-center gap-field-gap">
            <Switch id={noiseId} checked={showNoise} onCheckedChange={setShowNoise} />
            <Label htmlFor={noiseId} className="text-sm font-normal">
              Show what tools left ({generated})
            </Label>
          </div>
        )}
        <span role="status" className="text-sm text-ink-muted">
          {sandboxFileSentence(visible.length, project.file_count)}
        </span>
      </div>

      {visible.length === 0 ? (
        <p className="text-sm text-ink-muted">{sandboxFilesEmptyReason(project.file_count, query)}</p>
      ) : (
        <>
          <ul aria-label={`Files in ${project.name}`} className="grid">
            {visible.slice(0, win).map((f) => (
              <FileRow key={f.name} project={project.name} file={f} />
            ))}
          </ul>
          {visible.length > win && (
            <Button size="sm" className="justify-self-start" onClick={() => setWin((w) => w + SANDBOX_FILE_WINDOW)}>
              Show {Math.min(SANDBOX_FILE_WINDOW, visible.length - win)} more files
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function FileRow({ project, file }: { project: string; file: SbFile }) {
  const [open, setOpen] = React.useState(false);
  const [content, setContent] = React.useState<string | null>(null);
  const [truncated, setTruncated] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  // Read once, for both the preview and the download.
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

  return (
    <li>
      <div className="flex items-center gap-field-gap">
        <button
          type="button"
          onClick={() => void toggle()}
          aria-expanded={open}
          title={`Show ${file.name}`}
          className="-ml-2 flex min-w-0 flex-1 items-center gap-inline rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <span className="min-w-0 flex-1 break-all font-mono text-xs text-ink-primary">{file.name}</span>
          <span className="shrink-0 text-xs text-ink-muted">{fmtBytes(file.bytes)}</span>
        </button>
        <Button variant="ghost" size="icon" onClick={() => void download()} disabled={loading} aria-label={`Download ${file.name}`} title="Download">
          <Download />
        </Button>
      </div>
      {open &&
        (err ? (
          <p role="alert" className="py-field-gap text-sm text-status-bad">
            {err}
          </p>
        ) : loading ? (
          <p className="py-field-gap text-sm text-ink-muted">Loading…</p>
        ) : (
          <div className="py-field-gap">
            {truncated && <p className="mb-field-gap text-sm text-ink-muted">Only the first 256 KiB are shown.</p>}
            <Verbatim className="max-h-96">{content}</Verbatim>
          </div>
        ))}
    </li>
  );
}

function SandboxLogs() {
  const warden = useWardenLogPager(LOG_PAGE);
  const netguard = useNetguardLogPager(LOG_PAGE);
  return (
    <>
      <Log
        title="Programs that ran"
        what="which programs ran"
        none="No program ran yet."
        pager={warden}
        row={(r) => {
          // Told once at each start, and on the page of the execution profiles.
          if (r.kind === "downgrade") return null;
          const what = r.argv0?.split(/[\\/]/).pop() || "a program";
          if (r.kind === "limit") return { text: `${what} used more than it may`, badge: r.reason ? plain(r.reason) : null };
          const badge = r.timed_out ? "Ran out of time" : r.exit_code ? `Ended with code ${r.exit_code}` : null;
          return { text: `Ran ${what}${r.duration_ms ? `, took ${took(r.duration_ms)}` : ""}`, badge };
        }}
      />
      <Log
        title="Connections that were stopped"
        what="which connections were stopped"
        none="Nothing was stopped."
        pager={netguard}
        row={(r) => ({ text: `${r.tool || "Something"} wanted to reach ${r.ip || "an unknown address"}`, badge: null, why: r.reason })}
      />
    </>
  );
}

/** One log, newest first, a page at a time. */
function Log<T extends { seq: number; ts_unix_ms: number; correlation_id?: string }>({
  title,
  what,
  none,
  pager,
  row,
}: {
  title: string;
  what: string;
  none: string;
  pager: CursorPagerResult<T>;
  /** null leaves the row out. */
  row: (r: T) => { text: string; badge: string | null; why?: string } | null;
}) {
  const { paged } = pager;
  return (
    <Section title={title}>
      {pager.error ? (
        <Unread reads={[{ what, error: pager.error }]} onRetry={pager.reload} />
      ) : pager.loading && paged.length === 0 ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : paged.length === 0 && !pager.hasMore ? (
        <p className="text-sm text-ink-muted">{none}</p>
      ) : (
        <>
          {paged.length === 0 && <p className="text-sm text-ink-muted">Nothing in the newest part. There is more further back.</p>}
          {paged.length > 0 && (
            <ul aria-label={title} className="divide-y divide-line-subtle">
              {paged.map((r) => {
                const said = row(r);
                if (!said) return null;
                const run = r.correlation_id;
                return (
                  <li key={r.seq} className="flex flex-wrap items-baseline gap-x-inline gap-y-1 py-field-gap text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
                        <span className="break-words text-ink-primary">{said.text}</span>
                        {said.badge && <Badge tone="warn">{said.badge}</Badge>}
                      </span>
                      {said.why && <span className="block break-words text-ink-muted">{said.why}</span>}
                    </span>
                    {run && (
                      <a href={`#runs/${encodeURIComponent(run)}`} className="text-xs font-medium text-accent hover:underline">
                        Open the run
                      </a>
                    )}
                    <time className="shrink-0 text-xs text-ink-muted" title={fmtDateTime(r.ts_unix_ms)}>
                      {whenPast(r.ts_unix_ms)}
                    </time>
                  </li>
                );
              })}
            </ul>
          )}
          {pager.moreError && (
            <p role="alert" className="text-sm text-status-bad">
              {pager.moreError}
            </p>
          )}
          {pager.hasMore && (
            <Button size="sm" className="justify-self-start self-start" onClick={() => void pager.loadMore()} disabled={pager.loadingMore}>
              {pager.loadingMore ? "Loading…" : "Show older"}
            </Button>
          )}
        </>
      )}
    </Section>
  );
}
