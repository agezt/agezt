// page.tsx — the legacy Artifacts page (gallery + workspace mode).
//
// V2-3f-4 moved the gallery's rules UP to `lib/artifacts.ts` (R2 — the V2
// layer may not import a feature) and the preview dialog + the 3-pane file
// manager into the V2 layer (`components/v2/knowledge/artifacts-viewer.tsx`
// and `artifacts-workspace.tsx`), so BOTH shells render ONE implementation of
// each. This page keeps its own chrome for the legacy console (no `?v2=1`).

import { useEffect, useMemo, useState } from "react";
import {
  Shapes,
  RefreshCw,
  Trash2,
  Search,
  FolderTree,
  LayoutGrid,
} from "lucide-react";
import { usePanel } from "@/lib/usePanel";
import { postAction } from "@/app/api";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { SkeletonGrid } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { Page } from "@/components/ui/page";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { ErrorText } from "@/components/JsonView";
import { useUI } from "@/components/ui/feedback";
import { FileManagerWorkspace } from "@/features/artifacts/components/FileManagerWorkspace";
import { Segmented, ToggleChip } from "@/components/ui/segmented";
import { ArtifactViewerDialog } from "@/components/v2/knowledge/artifacts-viewer";
import {
  type ArtifactEntry,
  type ArtifactList,
  type ArtifactCategory,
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
} from "@/lib/artifacts";
import { BlobArtifact } from "@/components/BlobArtifact";

// Artifacts (M931 + the 2026-09 Files merge): the ONE surface for everything the
// daemon stored, in two modes.
//
//   Gallery — agent output bucketed by what it IS (image / svg / html / markdown
//   / json / code / pdf / text), each with its own preview treatment: HTML in a
//   sandboxed frame, markdown formatted, images as pictures, plus a fullscreen
//   viewer with metadata.
//
//   File manager — the live workspace as a tree (M823), for browsing by path
//   rather than by kind.
//
// These were two nav destinations reading the same /api/artifacts data with two
// presentations, which is a mode, not a place (docs/CONSOLE-IA.md §2.4). The old
// `#files` hash still resolves here and opens the file-manager mode.

export function Artifacts() {
  const ui = useUI();
  const { data, error, loading, reload } = usePanel<ArtifactList>("/api/artifacts");
  const [cat, setCat] = useState<ArtifactCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [showRuns, setShowRuns] = useState(false);
  const [viewing, setViewing] = useState<ArtifactEntry | null>(null);
  const [win, setWin] = useState(ARTIFACT_CARD_WINDOW);
  // Gallery (by kind) vs file manager (by path) — one surface, two ways to look
  // at the same store. A `#files` deep link lands straight in the manager.
  const entry0 = typeof location === "undefined" ? { workspace: false, path: "" } : fileManagerHash(location.hash);
  const [mode, setMode] = useState<"gallery" | "workspace">(entry0.workspace ? "workspace" : "gallery");
  const [wsPath, setWsPath] = useState(entry0.path);

  // Reset the render window whenever a filter changes so the gallery starts
  // from the top of the newly-filtered set.
  useEffect(() => {
    setWin(ARTIFACT_CARD_WINDOW);
  }, [cat, query, showRuns]);

  const allEntries = useMemo(() => data?.entries ?? [], [data]);
  const runCount = useMemo(() => allEntries.filter(isRunInternal).length, [allEntries]);
  // The gallery is the showroom of deliberate products — hide offloaded run/tool
  // outputs by default so they don't bury the real artifacts (toggle to reveal).
  const entries = useMemo(() => (showRuns ? allEntries : allEntries.filter((e) => !isRunInternal(e))), [allEntries, showRuns]);
  const searched = useMemo(() => entries.filter((e) => matchesQuery(e, query)), [entries, query]);
  const groups = useMemo(() => groupByCategory(searched), [searched]);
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
      reload();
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
      reload();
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
            <Segmented
              ariaLabel="Artifact view mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: "gallery", label: "gallery", icon: LayoutGrid, title: "Everything the agents produced, bucketed by type" },
                { value: "workspace", label: "file manager", icon: FolderTree, title: "Browse the live workspace as a tree" },
              ]}
            />
            {mode === "gallery" && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="search name, caption, source…"
                className="w-56 rounded-full border border-border bg-panel py-1 pl-7 pr-3 text-xs text-foreground placeholder:text-muted"
              />
            </div>
            )}
            {mode === "gallery" && runCount > 0 && (
              <ToggleChip
                on={showRuns}
                onToggle={() => setShowRuns((v) => !v)}
                title="Offloaded tool/run outputs are hidden by default — they're recoverable from each run"
              >
                {showRuns ? "Hide" : "Show"} run outputs ({runCount})
              </ToggleChip>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={collect}
              disabled={loading || entries.length === 0}
              title={`Collect stale files (older than ${COLLECT_DAYS} days)`}
            >
              <Trash2 className="size-3.5" /> Collect
            </Button>
            <Button variant="ghost" size="sm" onClick={reload} disabled={loading} title="Reload">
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
          <FileManagerWorkspace key={wsPath} initialPath={wsPath} />
        </div>
      ) : (
        <>
      {/* Category filter with live counts. A lone "All 0" chip over the empty
          state narrows nothing to nothing — it comes back with the first
          artifact. */}
      {entries.length > 0 && (
      <Segmented
        ariaLabel="Filter artifacts by type"
        className="flex-wrap"
        value={cat}
        onChange={setCat}
        options={[
          { value: "all" as const, label: "All", count: searched.length },
          ...groups.map((g) => {
            const meta = CATEGORY_META.find((m) => m.key === g.key)!;
            return { value: g.key, label: meta.label, icon: meta.icon, count: g.entries.length };
          }),
        ]}
      />
      )}

      {error && <ErrorText>{error}</ErrorText>}
      {loading && entries.length === 0 && <SkeletonGrid count={8} />}

      {!loading && entries.length === 0 && !error && (
        <EmptyState
          icon={Shapes}
          title={runCount > 0 ? "No artifacts — only run outputs" : "No artifacts yet"}
          hint={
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
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-normal text-muted">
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
          return totalCards > ARTIFACT_CARD_WINDOW ? (
            <LoadMoreFooter
              hasMore={win < totalCards}
              loadingMore={false}
              onLoadMore={() => setWin((w) => w + ARTIFACT_CARD_WINDOW)}
              pageSize={Math.min(ARTIFACT_CARD_WINDOW, Math.max(1, totalCards - win))}
              label="artifacts"
            />
          ) : null;
        })()}
        {!loading && entries.length > 0 && shownGroups.length === 0 && (
          <p className="py-10 text-center text-sm text-muted">Nothing matches the search.</p>
        )}
      </div>

      {viewing && (
        <ArtifactViewerDialog
          entry={viewing}
          onClose={() => setViewing(null)}
          onDelete={() => del(viewing)}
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
function ArtifactCard({ entry, category, onOpen }: { entry: ArtifactEntry; category: ArtifactCategory; onOpen: () => void }) {
  const meta = CATEGORY_META.find((m) => m.key === category)!;
  const Icon = meta.icon;
  const pictorial = category === "image" || category === "svg";
  return (
    <button
      onClick={onOpen}
      className="group relative flex aspect-square flex-col overflow-hidden rounded-lg border border-border bg-panel text-left transition-colors hover:border-accent/60"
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
          <Icon className="size-8 text-muted transition-colors group-hover:text-accent" />
          <span className="line-clamp-2 break-all text-center text-[11px] text-foreground/90">{entry.name || entry.id}</span>
        </div>
      )}
      <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 truncate bg-black/55 px-1.5 py-0.5 text-xs text-white/90">
        {entry.source && <span className="truncate">{entry.source}</span>}
        <span className="ml-auto shrink-0">{humanSize(entry.size)}</span>
      </span>
    </button>
  );
}
