// page.tsx — world page + sub-components (extracted from World.tsx). Day 23 god file split.
//
// V2-3f-2 moved the rules and the wire views UP to `lib/world.ts` (R2 — the V2
// layer may not import a feature) and the three write forms to
// `components/v2/knowledge/world-dialogs.tsx` — the shared Radix dialogs the
// V2 World row opens too. What is left here is the legacy page's chrome, which
// the legacy console still serves while the V2 flag is off.

import { useEffect, useRef, useState } from "react";
import { Globe, Plus, RefreshCw, Pencil, Download, Upload, Search, History } from "lucide-react";
import { Row, Count } from "@/components/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Page } from "@/components/ui/page";
import { SkeletonList } from "@/components/ui/skeleton";
import { usePanel } from "@/lib/usePanel";
import { ErrorText, Muted } from "@/components/JsonView";
import { EmptyState } from "@/components/ui/empty";
import { ActionButton } from "@/components/ActionButton";
import { WorldGraph } from "@/components/WorldGraph";
import { BreakdownBar } from "@/components/Widgets";
import { downloadText } from "@/app/export";
import { cn } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { useWorldLogPager } from "@/app/cursor-pager";
import { LogHistoryPanel } from "@/components/LogHistoryPanel";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { Segmented } from "@/components/ui/segmented";
import { WorldAddDialog, WorldEditDialog, WorldRelateDialog } from "@/components/v2/knowledge/world-dialogs";
import {
  WORLD_ROW_WINDOW,
  filterEntities,
  importWorldText,
  kindBreakdown,
  worldEmptyMatch,
  worldEntityNames,
  worldExportJSON,
  worldForgetEntityConfirm,
  worldForgetRelationConfirm,
  worldImportSummary,
  worldImportTone,
  worldRelationCount,
} from "@/lib/world";
import type { WorldEntity } from "@/lib/world";

export function World() {
  const ui = useUI();
  const fileRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [relateOpen, setRelateOpen] = useState(false);
  const [entWin, setEntWin] = useState(WORLD_ROW_WINDOW);
  const [edgeWin, setEdgeWin] = useState(WORLD_ROW_WINDOW);
  const { data, error, loading, reload } = usePanel<Record<string, any>>("/api/world");

  // Reset the entity render window whenever the filters change so a new query
  // always starts from the top of its result set.
  useEffect(() => {
    setEntWin(WORLD_ROW_WINDOW);
  }, [q, kindFilter]);

  // Cursor-paginated world-model ops log (the journal-backed /api/world_log).
  const {
    paged: opsRows,
    loading: opsLoading,
    loadMore: loadMoreOps,
    loadingMore: loadingMoreOps,
    moreError: opsError,
    hasMore: hasMoreOps,
  } = useWorldLogPager(50);
  // An untouched world model answered "No entities yet" and then printed an
  // empty operations log under it — two panels agreeing that nothing has
  // happened. The log returns as soon as there is an operation to show, even
  // if every entity was since deleted.
  return (
    <Page
      icon={Globe}
      title="World"
      description="The agents' shared model of entities and how they relate"
      width="wide"
      actions={
        <Button variant="ghost" size="sm" onClick={reload} disabled={loading} title="Refresh">
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
        </Button>
      }
    >
      <Card glass>
        <CardBody className="space-y-3">
          {error ? (
            <ErrorText>{error}</ErrorText>
          ) : !data ? (
            <SkeletonList count={3} lines={2} />
          ) : (
            (() => {
        const d = data;
        const ents = d.entities || [];
        const edges = d.edges || [];
        const query = q.trim().toLowerCase();
        const breakdown = kindBreakdown(ents);
        const shown = filterEntities(ents, query, kindFilter);
        const rels = worldRelationCount(d);
        // Relations store their endpoints by entity id; resolve to names for display.
        const nameById = worldEntityNames(ents);

        function exportWorld() {
          downloadText("agezt-world.json", worldExportJSON(ents, edges), "application/json");
        }

        // Restore a world: re-add entities (world_add), then relations (world_relate).
        // Both are content-addressed (entity by kind+name, relation by from/verb/to), so
        // re-importing a world the agent already knows dedupes — import is idempotent.
        async function importWorld(file: File) {
          try {
            const r = await importWorldText(await file.text());
            ui.toast(worldImportSummary(r), worldImportTone(r));
            void reload();
          } catch (e) {
            ui.toast(`Import failed: ${(e as Error).message}`, "error");
          }
        }

        return (
          <>
            <div className="flex items-center gap-2">
              <Count>
                {ents.length} entities · {rels} relations
              </Count>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-hidden="true"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importWorld(f);
                  e.target.value = "";
                }}
              />
              <Button variant="ghost" size="sm" className="ml-auto" onClick={() => fileRef.current?.click()} title="Import a world from a file">
                <Upload className="size-3.5" /> Import
              </Button>
              <Button variant="ghost" size="sm" onClick={exportWorld} disabled={ents.length === 0} title="Export the world to a file">
                <Download className="size-3.5" /> Export
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => setAddOpen(true)} title="Teach the world model a new entity">
                <Plus className="size-3.5" /> Add entity
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRelateOpen(true)} disabled={ents.length < 2} title="Connect two known entities">
                <Globe className="size-3.5" /> Relate
              </Button>
            </div>
            <WorldAddDialog
              open={addOpen}
              onOpenChange={setAddOpen}
              onAdded={() => {
                setAddOpen(false);
                reload();
              }}
            />
            <WorldRelateDialog
              open={relateOpen}
              onOpenChange={setRelateOpen}
              names={ents.map((e: any) => e.name).filter(Boolean)}
              onRelated={() => {
                setRelateOpen(false);
                reload();
              }}
            />

            {ents.length > 0 && <BreakdownBar segments={breakdown} />}
            {/* Kind filter chips (M918): click a kind to narrow the entity list —
                complements the free-text search below. */}
            {breakdown.length > 1 && (
              <Segmented
                ariaLabel="Filter entities by kind"
                className="flex-wrap"
                value={kindFilter}
                onChange={setKindFilter}
                options={[
                  { value: "", label: "all", count: ents.length },
                  ...breakdown.map((b) => ({ value: b.label, label: b.label, count: b.count })),
                ]}
              />
            )}
            {ents.length >= 2 && (
              <div className="h-72 overflow-hidden rounded-md border border-border bg-panel">
                <WorldGraph entities={ents} edges={edges} />
              </div>
            )}
            {edges.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-normal text-muted">Relations ({edges.length})</div>
                {edges.slice(0, edgeWin).map((r: any, i: number) => {
                  const from = nameById[r.from] || r.from;
                  const to = nameById[r.to] || r.to;
                  return (
                    <div key={r.id || i} className="flex items-center gap-2 rounded-md border border-border/60 bg-panel/40 px-2.5 py-1 text-xs">
                      <span className="font-medium text-foreground/80">{from}</span>
                      <span className="font-mono text-xs text-accent">{r.verb}</span>
                      <span className="font-medium text-foreground/80">{to}</span>
                      <div className="ml-auto">
                        <ActionButton
                          label="forget"
                          variant="danger"
                          path="/api/world/forget"
                          params={{ id: r.id }}
                          onDone={reload}
                          confirm={worldForgetRelationConfirm(from, r.verb, to)}
                          success="Relation forgotten"
                        />
                      </div>
                    </div>
                  );
                })}
                {edges.length > WORLD_ROW_WINDOW && (
                  <LoadMoreFooter
                    hasMore={edgeWin < edges.length}
                    loadingMore={false}
                    onLoadMore={() => setEdgeWin((w) => w + WORLD_ROW_WINDOW)}
                    pageSize={Math.min(WORLD_ROW_WINDOW, Math.max(1, edges.length - edgeWin))}
                    label="relations"
                  />
                )}
              </div>
            )}
            {/* Find an entity in a large graph by name, kind, or alias (M774). */}
            {ents.length > 4 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="filter entities..."
                  aria-label="Filter entities"
                  className="h-8 w-full rounded-md border border-border bg-panel pl-7 pr-2 text-xs text-foreground outline-none focus-visible:border-accent"
                />
                {query && (
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted">
                    {shown.length}/{ents.length}
                  </span>
                )}
              </div>
            )}
            {ents.length === 0 ? (
              <EmptyState
                icon={Globe}
                title="No entities yet"
                hint="The agent builds its world model as it learns about people, projects and systems — it'll fill in here."
              />
            ) : shown.length === 0 ? (
              <Muted>{worldEmptyMatch(q, kindFilter)}</Muted>
            ) : (
              <>
                {shown.slice(0, entWin).map((e: any, i: number) => (
                  <EntityRow key={e.id || i} entity={e} onChanged={reload} />
                ))}
                {shown.length > WORLD_ROW_WINDOW && (
                  <LoadMoreFooter
                    hasMore={entWin < shown.length}
                    loadingMore={false}
                    onLoadMore={() => setEntWin((w) => w + WORLD_ROW_WINDOW)}
                    pageSize={Math.min(WORLD_ROW_WINDOW, Math.max(1, shown.length - entWin))}
                    label="entities"
                  />
                )}
              </>
            )}
          </>
        );
            })()
          )}
          <LogHistoryPanel
            icon={History}
            title="Operations log"
            rows={opsRows}
            loading={opsLoading}
            loadMore={loadMoreOps}
            loadingMore={loadingMoreOps}
            moreError={opsError}
            hasMore={hasMoreOps}
            pageSize={50}
            renderRow={(r) => (
              <>
                <Badge variant="default">{String(r.op || "")}</Badge>
                <span className="font-mono text-foreground">
                  {String(r.entity_type || "")}:{String(r.entity_id || "")}
                </span>
                <span className="min-w-0 flex-1 truncate text-muted">{String(r.field || "")}</span>
              </>
            )}
          />
        </CardBody>
      </Card>
    </Page>
  );
}

// EntityRow renders one world entity with its forget control and an Edit (pencil)
// that opens the SHARED aliases/attrs dialog (M730, V2-3f-2) — one Radix dialog
// the V2 World row opens too. Each row owns its own edit state so opening one
// doesn't disturb the others.

function EntityRow({ entity, onChanged }: { entity: WorldEntity; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Row>
        <Badge>{entity.kind || ""}</Badge>
        <span>{entity.name || ""}</span>
        {entity.weight != null ? <Muted>w={entity.weight}</Muted> : null}
        {entity.id ? (
          <span className="ml-auto flex items-center gap-1.5">
            <button
              onClick={() => setEditing((v) => !v)}
              title={editing ? "Close editor" : "Edit aliases & attributes"}
              className={editing ? "text-accent" : "text-muted transition-colors hover:text-accent"}
            >
              <Pencil className="size-3.5" />
            </button>
            <ActionButton
              label="forget"
              variant="danger"
              path="/api/world/forget"
              params={{ id: entity.id }}
              onDone={onChanged}
              confirm={worldForgetEntityConfirm(entity.name)}
              success="Entity forgotten"
            />
          </span>
        ) : null}
      </Row>
      <WorldEditDialog
        open={editing}
        onOpenChange={setEditing}
        entity={entity}
        onSaved={() => {
          setEditing(false);
          onChanged();
        }}
      />
    </>
  );
}
