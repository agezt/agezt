// Artifacts & Files: what the agents made, newest first, and the workspace they work in.
import * as React from "react";
import { MoreHorizontal, RefreshCw } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { cn, fmtWhen } from "@/app/utils";
import { BlobArtifact } from "@/components/BlobArtifact";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/v2/dropdown-menu";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import {
  ARTIFACT_CARD_WINDOW,
  CATEGORY_META,
  COLLECT_DAYS,
  artifactCollectConfirm,
  artifactCollectDoneToast,
  artifactCollectNothingToast,
  artifactDeleteConfirm,
  categoryOf,
  fileManagerHash,
  groupByCategory,
  isRunInternal,
  matchesQuery,
  type ArtifactCategory,
  type ArtifactEntry,
  type ArtifactList,
} from "@/lib/artifacts";
import { ArtifactViewerDialog } from "./artifacts-viewer";
import { ArtifactsWorkspace } from "./artifacts-workspace";
import { More } from "./more";
import { Who, useAgentNames, type AgentNames } from "./who";
import { capital, count } from "./words";

export function ArtifactsV2() {
  const ui = useUI();
  const names = useAgentNames();
  const [data, setData] = React.useState<ArtifactList | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [cat, setCat] = React.useState<ArtifactCategory | "all">("all");
  const [query, setQuery] = React.useState("");
  const [showRuns, setShowRuns] = React.useState(false);
  const [viewing, setViewing] = React.useState<ArtifactEntry | null>(null);
  const [win, setWin] = React.useState(ARTIFACT_CARD_WINDOW);
  // A `#files` link opens the workspace instead of the gallery.
  const entry0 = typeof location === "undefined" ? { workspace: false, path: "" } : fileManagerHash(location.hash);
  const [mode, setMode] = React.useState<"gallery" | "workspace">(entry0.workspace ? "workspace" : "gallery");
  const [wsPath, setWsPath] = React.useState(entry0.path);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const d = await getJSON("/api/artifacts");
      setData(d);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Another filter starts from the top of its own result.
  React.useEffect(() => {
    setWin(ARTIFACT_CARD_WINDOW);
  }, [cat, query, showRuns]);

  const allEntries = React.useMemo(
    () => [...(data?.entries ?? [])].sort((a, b) => (b.created_ms ?? 0) - (a.created_ms ?? 0)),
    [data],
  );
  const runCount = React.useMemo(() => allEntries.filter(isRunInternal).length, [allEntries]);
  // What a run put aside for itself would bury the files that were made for someone.
  const entries = React.useMemo(
    () => (showRuns ? allEntries : allEntries.filter((e) => !isRunInternal(e))),
    [allEntries, showRuns],
  );
  const searched = React.useMemo(() => entries.filter((e) => matchesQuery(e, query)), [entries, query]);
  const groups = React.useMemo(() => groupByCategory(searched), [searched]);
  const shown = cat === "all" ? searched : searched.filter((e) => categoryOf(e) === cat);

  // A dry run counts the old files first, so the question can say how many would go.
  async function collect() {
    try {
      const dry = await postAction("/api/artifact/collect", {
        older_than_days: String(COLLECT_DAYS),
        dry_run: "true",
      });
      if (!dry.count) {
        ui.toast(artifactCollectNothingToast(COLLECT_DAYS), "success");
        return;
      }
      const ok = await ui.confirm(artifactCollectConfirm(dry.count, dry.bytes, COLLECT_DAYS));
      if (!ok) return;
      const res = await postAction("/api/artifact/collect", {
        older_than_days: String(COLLECT_DAYS),
        dry_run: "false",
      });
      ui.toast(artifactCollectDoneToast(res.count, res.bytes), "success");
      void load();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  async function del(e: ArtifactEntry) {
    const ok = await ui.confirm(artifactDeleteConfirm(e));
    if (!ok) return;
    try {
      await postAction("/api/artifact/delete", { id: e.id });
      ui.toast("Deleted", "success");
      if (viewing?.id === e.id) setViewing(null);
      void load();
    } catch (err) {
      ui.toast((err as Error).message, "error");
    }
  }

  const runToggle = (
    <Button variant="ghost" size="sm" aria-pressed={showRuns} onClick={() => setShowRuns((v) => !v)}>
      {showRuns ? "Hide" : "Show"} {count(runCount, "file a run kept for itself", "files that runs kept for themselves")}
    </Button>
  );

  return (
    <Page
      title="Artifacts & Files"
      width="full"
      description={
        mode === "workspace"
          ? "The folder your agents work in."
          : "Everything your agents made: reports, pictures, pages and code."
      }
      actions={
        <>
          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={(v) => {
              if (v === "gallery" || v === "workspace") setMode(v);
            }}
            aria-label="What to look at"
            className="gap-0 rounded-control bg-surface-inset p-0.5"
          >
            <ToggleGroupItem value="gallery">Made for you</ToggleGroupItem>
            <ToggleGroupItem value="workspace">Workspace</ToggleGroupItem>
          </ToggleGroup>
          {mode === "gallery" && (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void load()}
                disabled={loading}
                title="Refresh"
                aria-label="Reload artifacts"
              >
                <RefreshCw className={cn(loading && "animate-spin")} />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" title="More" aria-label="More actions">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    tone="danger"
                    disabled={loading || allEntries.length === 0}
                    onSelect={() => void collect()}
                  >
                    Delete files older than {COLLECT_DAYS} days…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </>
      }
    >
      {mode === "workspace" ? (
        // Keyed on the path, so that a file opened from the gallery is the one shown.
        <ArtifactsWorkspace key={wsPath} initialPath={wsPath} />
      ) : (
        <>
          {entries.length > 0 && (
            <div className="flex flex-wrap items-center gap-inline">
              <SearchInput label="Search artifacts" value={query} onChange={(e) => setQuery(e.target.value)} />
              <FilterChips
                ariaLabel="Filter artifacts by type"
                value={cat}
                onChange={setCat}
                items={[
                  { id: "all" as const, label: "All", count: searched.length },
                  ...groups.map((g) => {
                    const meta = CATEGORY_META.find((m) => m.key === g.key)!;
                    return { id: g.key as ArtifactCategory, label: meta.label, count: g.entries.length };
                  }),
                ]}
              />
            </div>
          )}

          {error && <ErrorState title="The artifacts could not be read" message={error} onRetry={() => void load()} />}
          {data === null && loading && <LoadingState label="artifacts" />}

          {data !== null && entries.length === 0 && !error && (
            <EmptyState
              title={runCount > 0 ? "Nothing was made for you yet" : "No artifacts yet"}
              description="When an agent makes a report, a picture, a page or some code, you find it here."
              action={runCount > 0 ? runToggle : undefined}
            />
          )}

          {entries.length > 0 && shown.length === 0 && <p className="text-sm text-ink-muted">Nothing matches the search.</p>}

          {shown.length > 0 && (
            <ul className="grid grid-cols-2 gap-inline sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]">
              {shown.slice(0, win).map((e) => (
                <li key={e.id} className="min-w-0">
                  <ArtifactCard entry={e} names={names} onOpen={() => setViewing(e)} />
                </li>
              ))}
            </ul>
          )}
          {shown.length > win && (
            <More
              label={`Show ${Math.min(ARTIFACT_CARD_WINDOW, shown.length - win)} more`}
              onMore={() => setWin((w) => w + ARTIFACT_CARD_WINDOW)}
            />
          )}
          {entries.length > 0 && runCount > 0 && <div>{runToggle}</div>}

          {viewing && (
            <ArtifactViewerDialog
              entry={viewing}
              names={names}
              onClose={() => setViewing(null)}
              onDelete={() => void del(viewing)}
              onOpenInFileManager={(path) => {
                setWsPath(path);
                setMode("workspace");
                setViewing(null);
              }}
            />
          )}
        </>
      )}
    </Page>
  );
}

// A picture shows itself; anything else shows what kind of file it is.
function ArtifactCard({ entry, names, onOpen }: { entry: ArtifactEntry; names: AgentNames; onOpen: () => void }) {
  const category = categoryOf(entry);
  const meta = CATEGORY_META.find((m) => m.key === category)!;
  const Icon = meta.icon;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex size-full flex-col overflow-hidden rounded-xl border border-line-subtle bg-surface-raised text-left outline-none transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-focus-ring"
      title={entry.caption || entry.name || entry.id}
    >
      <span className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-surface-sunken">
        {category === "image" || category === "svg" ? (
          <BlobArtifact
            entry={entry}
            kind="image"
            alt={entry.caption || entry.name || meta.label}
            className={cn("size-full", category === "svg" ? "bg-white object-contain p-2" : "object-cover")}
          />
        ) : (
          <Icon className="size-9 text-ink-muted" strokeWidth={1.25} aria-hidden />
        )}
      </span>
      <span className="flex w-full min-w-0 flex-col gap-0.5 p-inline">
        <span className="line-clamp-2 break-words text-sm font-medium text-ink-primary">{entry.name || entry.caption || "No name"}</span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-ink-muted">
          {entry.source && names.has(entry.source) ? (
            <Who actor={entry.source} names={names} />
          ) : (
            entry.source && <span className="truncate">{capital(entry.source.replaceAll("_", " "))}</span>
          )}
          {entry.created_ms ? <span>{fmtWhen(entry.created_ms)}</span> : null}
        </span>
      </span>
    </button>
  );
}
