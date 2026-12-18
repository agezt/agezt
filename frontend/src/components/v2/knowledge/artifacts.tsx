// V2 Artifacts — Knowledge › Data & Files › Artifacts & Files (V2-3f-4).
//
// WHY THIS EXISTS
//
// Artifacts is the ONE surface for everything the daemon stored, in two modes:
// the gallery (by kind) and the file manager (by path). The legacy page
// answered with hand-styled cards, a legacy `Modal` viewer, a legacy
// `Segmented` switch and a `SkeletonGrid` / `ErrorText` pair — none of which
// the V2 layer may reuse.
//
// This is the same contract on the V2 layer:
//
//   - the gallery is bucketed by what an artifact IS (image / svg / html /
//     markdown / json / code / pdf / text / other), with a `FilterChips` row
//     carrying the live counts, tiles that show pictures as pictures and
//     everything else by its type icon, and a 60-card window with a
//     Load-more / end-of-artifacts footer;
//   - run byproducts (offloaded tool output) stay hidden by default behind
//     one toggle, and the empty state says how many are hidden;
//   - a failed read is an `ErrorState` with a retry, the first load is the
//     shared `LoadingState`, and an empty store is the shared `EmptyState`;
//   - the preview is the shared Radix dialog in `artifacts-viewer.tsx`, which
//     the legacy page opens too, and the file-manager mode is the shared
//     3-pane `ArtifactsWorkspace` in `artifacts-workspace.tsx` — written ONCE
//     for both shells;
//   - Collect asks the dry run first, confirms through the shared object and
//     toasts what it reaped; deleting asks the shared confirmation.
//
// The rules moved UP to `lib/artifacts.ts` (R2) and the legacy page reads the
// same copy.
import * as React from "react";
import { FolderTree, LayoutGrid, RefreshCw, Search, Shapes, Trash2 } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { cn } from "@/app/utils";
import { BlobArtifact } from "@/components/BlobArtifact";
import { useUI } from "@/components/ui/feedback";
import { Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import {
  ARTIFACT_CARD_WINDOW,
  CATEGORY_META,
  COLLECT_DAYS,
  artifactCollectConfirm,
  artifactCollectDoneToast,
  artifactCollectNothingToast,
  artifactDeleteConfirm,
  fileManagerHash,
  groupByCategory,
  humanSize,
  isRunInternal,
  matchesQuery,
  windowGroups,
  type ArtifactCategory,
  type ArtifactEntry,
  type ArtifactList,
} from "@/lib/artifacts";
import { ArtifactViewerDialog } from "./artifacts-viewer";
import { ArtifactsWorkspace } from "./artifacts-workspace";

const SEARCH_CLASS =
  "w-56 rounded-full border border-line-control bg-surface-inset py-1 pl-7 pr-3 text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

export function ArtifactsV2() {
  const ui = useUI();
  const [data, setData] = React.useState<ArtifactList | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [cat, setCat] = React.useState<ArtifactCategory | "all">("all");
  const [query, setQuery] = React.useState("");
  const [showRuns, setShowRuns] = React.useState(false);
  const [viewing, setViewing] = React.useState<ArtifactEntry | null>(null);
  const [win, setWin] = React.useState(ARTIFACT_CARD_WINDOW);
  // Gallery (by kind) vs file manager (by path) — one surface, two ways to look
  // at the same store. A `#files` deep link lands straight in the manager.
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

  // Reset the render window whenever a filter changes so the gallery starts
  // from the top of the newly-filtered set.
  React.useEffect(() => {
    setWin(ARTIFACT_CARD_WINDOW);
  }, [cat, query, showRuns]);

  const allEntries = React.useMemo(() => data?.entries ?? [], [data]);
  const runCount = React.useMemo(() => allEntries.filter(isRunInternal).length, [allEntries]);
  // The gallery is the showroom of deliberate products — hide offloaded run/tool
  // outputs by default so they don't bury the real artifacts (toggle to reveal).
  const entries = React.useMemo(
    () => (showRuns ? allEntries : allEntries.filter((e) => !isRunInternal(e))),
    [allEntries, showRuns],
  );
  const searched = React.useMemo(() => entries.filter((e) => matchesQuery(e, query)), [entries, query]);
  const groups = React.useMemo(() => groupByCategory(searched), [searched]);
  const shownGroups = cat === "all" ? groups : groups.filter((g) => g.key === cat);

  // collect reaps stale artifacts (M845): a dry-run reports the candidates, then
  // a confirm actually deletes them — the operator's "approved" path.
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
      ui.toast("artifact deleted", "success");
      if (viewing?.id === e.id) setViewing(null);
      void load();
    } catch (err) {
      ui.toast((err as Error).message, "error");
    }
  }

  return (
    <Page
      icon={Shapes}
      title="Artifacts & Files"
      width="full"
      description={mode === "workspace" ? "browse by path" : `${entries.length} produced`}
      actions={
        <>
          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={(v) => {
              if (v === "gallery" || v === "workspace") setMode(v);
            }}
            aria-label="Artifact view mode"
            className="rounded-control border border-line-default bg-surface-sunken p-0.5"
          >
            <ToggleGroupItem
              value="gallery"
              aria-label="gallery"
              title="Everything the agents produced, bucketed by type"
            >
              <LayoutGrid /> gallery
            </ToggleGroupItem>
            <ToggleGroupItem
              value="workspace"
              aria-label="file manager"
              title="Browse the live workspace as a tree"
            >
              <FolderTree /> file manager
            </ToggleGroupItem>
          </ToggleGroup>
          {mode === "gallery" && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search artifacts"
                placeholder="search name, caption, source…"
                className={SEARCH_CLASS}
              />
            </div>
          )}
          {mode === "gallery" && runCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={showRuns}
              onClick={() => setShowRuns((v) => !v)}
              title="Offloaded tool/run outputs are hidden by default — they're recoverable from each run"
            >
              {showRuns ? "Hide" : "Show"} run outputs ({runCount})
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void collect()}
            disabled={loading || entries.length === 0}
            title={`Collect stale files (older than ${COLLECT_DAYS} days)`}
          >
            <Trash2 className="size-3.5" /> Collect
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            title="Reload"
            aria-label="Reload artifacts"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </>
      }
    >
      {mode === "workspace" ? (
        // The workspace owns the whole body — tree, list and detail panels are
        // all internal. Keyed on the path so opening another file from the
        // gallery re-seeds it instead of silently keeping the old selection.
        <div className="min-h-[60vh] flex-1">
          <ArtifactsWorkspace key={wsPath} initialPath={wsPath} />
        </div>
      ) : (
        <>
          {/* Category filter with live counts. A lone "All 0" chip over the empty
              state narrows nothing to nothing — it comes back with the first
              artifact. */}
          {entries.length > 0 && (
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
          )}

          {error && (
            <ErrorState title="The artifacts could not be read" message={error} onRetry={() => void load()} />
          )}
          {loading && entries.length === 0 && <LoadingState label="artifacts" />}

          {!loading && entries.length === 0 && !error && (
            <EmptyState
              icon={Shapes}
              title={runCount > 0 ? "No artifacts — only run outputs" : "No artifacts yet"}
              description={
                runCount > 0
                  ? `${runCount} offloaded run/tool output${runCount === 1 ? " is" : "s are"} hidden. Use “Show run outputs” above to browse them.`
                  : "Everything your agents produce — reports, charts, pages, code — lands here, bucketed by type."
              }
            />
          )}

          <div className="space-y-5 pr-1">
            {windowGroups(shownGroups, win).map((g) => {
              const meta = CATEGORY_META.find((m) => m.key === g.key)!;
              const Icon = meta.icon;
              return (
                <section key={g.key}>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-normal text-ink-muted">
                    <Icon className="size-3" /> {meta.label} ({g.total})
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
                    {g.entries.map((e) => (
                      <ArtifactCard key={e.id} entry={e} category={g.key} onOpen={() => setViewing(e)} />
                    ))}
                  </div>
                </section>
              );
            })}
            {(() => {
              const totalCards = shownGroups.reduce((s, g) => s + g.entries.length, 0);
              if (totalCards <= ARTIFACT_CARD_WINDOW) return null;
              const remaining = Math.max(0, totalCards - win);
              return remaining > 0 ? (
                <div className="flex items-center justify-center py-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setWin((w) => w + ARTIFACT_CARD_WINDOW)}
                  >
                    {`Load ${Math.min(ARTIFACT_CARD_WINDOW, remaining)} more artifacts`}
                  </Button>
                </div>
              ) : (
                <p className="py-2 text-center text-xs text-ink-muted">— end of artifacts —</p>
              );
            })()}
            {!loading && entries.length > 0 && shownGroups.length === 0 && (
              <p className="py-10 text-center text-sm text-ink-muted">Nothing matches the search.</p>
            )}
          </div>

          {viewing && (
            <ArtifactViewerDialog
              entry={viewing}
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

// ArtifactCard — visual tile: pictures show themselves; everything else shows
// its type icon over the name, so the wall reads at a glance.
function ArtifactCard({
  entry,
  category,
  onOpen,
}: {
  entry: ArtifactEntry;
  category: ArtifactCategory;
  onOpen: () => void;
}) {
  const meta = CATEGORY_META.find((m) => m.key === category)!;
  const Icon = meta.icon;
  const pictorial = category === "image" || category === "svg";
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative flex aspect-square flex-col overflow-hidden rounded-control border border-line-default bg-surface-raised text-left transition-colors hover:border-accent/60 outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      title={entry.caption || entry.name || entry.id}
    >
      {pictorial ? (
        <BlobArtifact
          entry={entry}
          kind="image"
          alt={entry.caption || entry.name || meta.label}
          className={cn("size-full", category === "svg" ? "bg-white object-contain p-2" : "object-cover")}
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-3">
          <Icon className="size-8 text-ink-muted transition-colors group-hover:text-accent" />
          <span className="line-clamp-2 break-all text-center text-[11px] text-ink-primary/90">
            {entry.name || entry.id}
          </span>
        </div>
      )}
      <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 truncate bg-black/55 px-1.5 py-0.5 text-xs text-white/90">
        {entry.source && <span className="truncate">{entry.source}</span>}
        <span className="ml-auto shrink-0">{humanSize(entry.size)}</span>
      </span>
    </button>
  );
}
