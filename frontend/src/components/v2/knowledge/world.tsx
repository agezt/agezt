// V2 World — Knowledge › World (V2-3f-2).
//
// WHY THIS EXISTS
//
// The World row is the agents' shared model of entities and how they relate:
// `/api/world` returns the whole graph in one fetch and `/api/world_log` pages
// the operations behind it. The legacy page answered with a stack of
// hand-styled `Row`s, a hand-rolled `role="dialog"` for its three forms, and a
// `SkeletonList` / `ErrorText` pair — none of which the V2 layer may reuse.
//
// This is the same contract on the V2 layer:
//
//   - the whole graph is one V2 `Table` of entities (kind · entity · weight ·
//     actions) and one V2 `Table` of relations (from · verb · to · actions),
//     each windowed at the shared `WORLD_ROW_WINDOW` and each saying what it
//     hid;
//   - the breakdown by kind is a V2 stacked bar, and the kind filter is the
//     shared `FilterChips` row — the same primitive the relation pickers use;
//   - a failed read is an `ErrorState` with a retry, and the first load is the
//     shared `LoadingState`, instead of a skeleton over a red text line;
//   - the operations log is a V2 `Table` on the daemon's own cursor. The
//     legacy list rendered `entity_type:entity_id` and `field` — fields the
//     daemon never sends (the row is `op` · `what` · `label` · `seq` ·
//     `ts_unix_ms`), so every legacy row was a bare badge over empty text.
//     The V2 table reads the real fields;
//   - the three writes (add, relate, edit) are the shared dialogs in
//     `components/v2/knowledge/world-dialogs.tsx`, which the legacy page opens
//     too, and forgetting an entity or a relation asks the shared confirmation
//     from `lib/world.ts`;
//   - Import/Export are the same exported document the legacy page writes
//     (`worldExportJSON` / `importWorldText`), so a file exported here
//     re-imports cleanly there.
//
// The rules and the wire views moved UP to `lib/world.ts` (R2) and the legacy
// page reads the same copy.
import * as React from "react";
import { Download, Globe, History, Pencil, Plus, RefreshCw, Upload } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { downloadText } from "@/app/export";
import { cn, fmtDateTime } from "@/app/utils";
import { useWorldLogPager, type CursorPagerResult, type LogRow } from "@/app/cursor-pager";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { Field } from "@/components/ui/v2/field";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { WorldGraph } from "@/components/WorldGraph";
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
  worldLogOp,
  worldRelationCount,
  type WorldEdge,
  type WorldEntity,
} from "@/lib/world";
import type { WorldListResponse } from "@/app/api/types.generated";
import { WorldAddDialog, WorldEditDialog, WorldRelateDialog } from "./world-dialogs";

const LOG_PAGE = 50;

/** The accent at decreasing opacity — the legacy bar's shade ladder, in V2 tokens. */
const SEG_SHADE = ["bg-accent", "bg-accent/70", "bg-accent/55", "bg-accent/40", "bg-accent/20", "bg-accent/20"];

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

export function WorldV2() {
  const ui = useUI();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [q, setQ] = React.useState("");
  const [kindFilter, setKindFilter] = React.useState("");
  const [addOpen, setAddOpen] = React.useState(false);
  const [relateOpen, setRelateOpen] = React.useState(false);
  const [editEntity, setEditEntity] = React.useState<WorldEntity | null>(null);
  const [entWin, setEntWin] = React.useState(WORLD_ROW_WINDOW);
  const [edgeWin, setEdgeWin] = React.useState(WORLD_ROW_WINDOW);
  const [data, setData] = React.useState<WorldListResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const reload = React.useCallback(async () => {
    setLoading(true);
    try {
      const d = await getJSON("/api/world");
      setData(d);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  // The entity window restarts whenever the filters change, so a new query
  // always starts from the top of its result set (the legacy reset did this
  // through the same dependency pair).
  React.useEffect(() => {
    setEntWin(WORLD_ROW_WINDOW);
  }, [q, kindFilter]);

  // Cursor-paginated world-model ops log (the journal-backed /api/world_log).
  const ops = useWorldLogPager(LOG_PAGE);

  const ents: WorldEntity[] = data?.entities || [];
  const edges: WorldEdge[] = data?.edges || [];
  const rels = data ? worldRelationCount(data) : 0;
  const query = q.trim().toLowerCase();
  const breakdown = kindBreakdown(ents);
  const shown = filterEntities(ents, query, kindFilter);
  const names = worldEntityNames(ents);
  const graphEnts = ents.filter((e): e is WorldEntity & { id: string } => Boolean(e.id));

  async function importWorld(file: File) {
    try {
      const r = await importWorldText(await file.text());
      ui.toast(worldImportSummary(r), worldImportTone(r));
      void reload();
    } catch (e) {
      ui.toast(`Import failed: ${(e as Error).message}`, "error");
    }
  }

  function exportWorld() {
    downloadText("agezt-world.json", worldExportJSON(ents, edges), "application/json");
  }

  async function forgetEntity(e: WorldEntity) {
    if (!e.id) return;
    if (!(await ui.confirm(worldForgetEntityConfirm(e.name)))) return;
    try {
      await postAction("/api/world/forget", { id: e.id });
      ui.toast("Entity forgotten", "success");
      void reload();
    } catch (err) {
      ui.toast((err as Error).message, "error");
    }
  }

  async function forgetRelation(edge: WorldEdge, from: string, to: string) {
    if (!(await ui.confirm(worldForgetRelationConfirm(from, edge.verb, to)))) return;
    try {
      await postAction("/api/world/forget", { id: edge.id });
      ui.toast("Relation forgotten", "success");
      void reload();
    } catch (err) {
      ui.toast((err as Error).message, "error");
    }
  }

  return (
    <Page
      icon={Globe}
      title="World"
      description="The agents' shared model of entities and how they relate"
      width="wide"
      actions={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void reload()}
          disabled={loading}
          title="Refresh"
          aria-label="Refresh world model"
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
        </Button>
      }
    >
      <div className="flex flex-col gap-block px-gutter pb-section">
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

        {error ? (
          <ErrorState
            title="The world model could not be read"
            message={error}
            onRetry={() => void reload()}
          />
        ) : loading && !data ? (
          <LoadingState label="world model" />
        ) : data ? (
          <>
            <section className="flex flex-col gap-inline rounded-control border border-line-subtle bg-surface-raised p-section">
              <div className="flex flex-wrap items-center gap-row-gap">
                <p className="text-xs text-ink-muted">
                  {ents.length} entities · {rels} relations
                </p>
                <div className="ml-auto flex flex-wrap items-center gap-row-gap">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => fileRef.current?.click()}
                    title="Import a world from a file"
                  >
                    <Upload className="size-3.5" /> Import
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={exportWorld}
                    disabled={ents.length === 0}
                    title="Export the world to a file"
                  >
                    <Download className="size-3.5" /> Export
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-row-gap">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setAddOpen(true)}
                  title="Teach the world model a new entity"
                >
                  <Plus className="size-3.5" /> Add entity
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setRelateOpen(true)}
                  disabled={ents.length < 2}
                  title="Connect two known entities"
                >
                  <Globe className="size-3.5" /> Relate
                </Button>
              </div>
            </section>

            {ents.length > 0 && <Breakdown segments={breakdown} />}

            {breakdown.length > 1 && (
              <FilterChips
                ariaLabel="Filter entities by kind"
                items={[
                  { id: "", label: "all", count: ents.length },
                  ...breakdown.map((b) => ({ id: b.label, label: b.label, count: b.count })),
                ]}
                value={kindFilter}
                onChange={setKindFilter}
              />
            )}

            {ents.length >= 2 && (
              <div className="h-72 overflow-hidden rounded-control border border-line-subtle bg-surface-raised">
                <WorldGraph entities={graphEnts} edges={edges} />
              </div>
            )}

            {edges.length > 0 && (
              <section className="rounded-control border border-line-subtle bg-surface-raised p-block">
                <h2 className="mb-field-gap text-sm font-semibold text-ink-primary">
                  Relations ({edges.length})
                </h2>
                <Table caption="Relations in the world model">
                  <TableHead>
                    <TableHeaderRow>
                      <TableHeaderCell>From</TableHeaderCell>
                      <TableHeaderCell className="w-32">Verb</TableHeaderCell>
                      <TableHeaderCell>To</TableHeaderCell>
                      <TableHeaderCell align="right" className="w-28">
                        Actions
                      </TableHeaderCell>
                    </TableHeaderRow>
                  </TableHead>
                  <TableBody>
                    {edges.slice(0, edgeWin).map((r, i) => {
                      const from = names[r.from] || r.from;
                      const to = names[r.to] || r.to;
                      return (
                        <TableRow key={r.id || i}>
                          <TableCell className="truncate text-xs text-ink-primary">{from}</TableCell>
                          <TableCell className="font-mono text-xs text-accent">{r.verb}</TableCell>
                          <TableCell className="truncate text-xs text-ink-primary">{to}</TableCell>
                          <TableCell align="right">
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => void forgetRelation(r, from, to)}
                              aria-label={`Forget relation ${from} ${r.verb} ${to}`}
                            >
                              Forget
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <WindowMore
                  total={edges.length}
                  shown={Math.min(edgeWin, edges.length)}
                  label="relations"
                  onMore={() => setEdgeWin((w) => w + WORLD_ROW_WINDOW)}
                />
              </section>
            )}

            {ents.length > 4 && (
              <div className="flex flex-wrap items-end gap-block">
                <Field id="world-entity-filter" label="Filter entities" className="min-w-[220px] flex-1">
                  <input
                    id="world-entity-filter"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="filter entities..."
                    className={INPUT_CLASS}
                  />
                </Field>
                {query && (
                  <p className="text-xs text-ink-muted">
                    {shown.length}/{ents.length}
                  </p>
                )}
              </div>
            )}

            {ents.length === 0 ? (
              <EmptyState
                icon={Globe}
                title="No entities yet"
                description="The agent builds its world model as it learns about people, projects and systems — it'll fill in here."
              />
            ) : shown.length === 0 ? (
              <p className="text-xs text-ink-muted">{worldEmptyMatch(q, kindFilter)}</p>
            ) : (
              <section className="rounded-control border border-line-subtle bg-surface-raised p-block">
                <Table caption="World entities matching the current filter">
                  <TableHead>
                    <TableHeaderRow>
                      <TableHeaderCell className="w-28">Kind</TableHeaderCell>
                      <TableHeaderCell>Entity</TableHeaderCell>
                      <TableHeaderCell className="w-20">Weight</TableHeaderCell>
                      <TableHeaderCell align="right" className="w-40">
                        Actions
                      </TableHeaderCell>
                    </TableHeaderRow>
                  </TableHead>
                  <TableBody>
                    {shown.slice(0, entWin).map((e, i) => (
                      <TableRow key={e.id || i}>
                        <TableCell>
                          <Badge>{e.kind || ""}</Badge>
                        </TableCell>
                        <TableCell className="truncate text-xs text-ink-primary">{e.name || ""}</TableCell>
                        <TableCell mono>{e.weight != null ? `w=${e.weight}` : "—"}</TableCell>
                        <TableCell align="right">
                          {e.id ? (
                            <div className="flex items-center justify-end gap-field-gap">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditEntity(e)}
                                title="Edit aliases & attributes"
                                aria-label={`Edit ${e.name || "entity"}`}
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => void forgetEntity(e)}
                                aria-label={`Forget ${e.name || "entity"}`}
                              >
                                Forget
                              </Button>
                            </div>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <WindowMore
                  total={shown.length}
                  shown={Math.min(entWin, shown.length)}
                  label="entities"
                  onMore={() => setEntWin((w) => w + WORLD_ROW_WINDOW)}
                />
              </section>
            )}
          </>
        ) : null}

        <OperationsLog pager={ops} />
      </div>

      <WorldAddDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onAdded={() => {
          setAddOpen(false);
          void reload();
        }}
      />
      <WorldRelateDialog
        open={relateOpen}
        onOpenChange={setRelateOpen}
        names={ents.map((e) => e.name).filter(Boolean)}
        onRelated={() => {
          setRelateOpen(false);
          void reload();
        }}
      />
      <WorldEditDialog
        open={editEntity !== null}
        onOpenChange={(open) => {
          if (!open) setEditEntity(null);
        }}
        entity={editEntity}
        onSaved={() => {
          setEditEntity(null);
          void reload();
        }}
      />
    </Page>
  );
}

/** The kind breakdown — a stacked bar and its legend, ranked largest-first. */
function Breakdown({ segments }: { segments: { label: string; count: number }[] }) {
  const present = segments.filter((s) => s.count > 0).sort((a, b) => b.count - a.count);
  const total = present.reduce((s, x) => s + x.count, 0) || 1;
  if (present.length === 0) return null;
  return (
    <section
      aria-label="Entities by kind"
      className="rounded-control border border-line-subtle bg-surface-raised p-inline"
    >
      <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-sunken">
        {present.map((s, i) => (
          <div
            key={s.label}
            className={SEG_SHADE[i] || "bg-accent/20"}
            style={{ width: `${(s.count / total) * 100}%` }}
            title={`${s.count} ${s.label}`}
          />
        ))}
      </div>
      <div className="mt-field-gap flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {present.map((s, i) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full", SEG_SHADE[i] || "bg-accent/20")} />
            <span className="font-semibold tabular-nums text-ink-primary">{s.count}</span>
            <span className="text-ink-muted">{s.label}</span>
          </span>
        ))}
      </div>
    </section>
  );
}

/**
 * The "what did the window hide?" footer a windowed table ends with.
 *
 * When the table is short enough that nothing was hidden it renders nothing.
 * When rows remain it offers the next page; once every row is on screen it
 * says where the list ends, so the operator knows nothing was cut off.
 */
function WindowMore({
  total,
  shown,
  label,
  onMore,
}: {
  total: number;
  shown: number;
  label: string;
  onMore: () => void;
}) {
  if (total <= WORLD_ROW_WINDOW) return null;
  const remaining = total - shown;
  if (remaining <= 0) {
    return <p className="mt-field-gap text-[11px] text-ink-muted">— end of {label} —</p>;
  }
  return (
    <div className="mt-field-gap">
      <Button variant="secondary" size="sm" onClick={onMore}>
        Load {Math.min(WORLD_ROW_WINDOW, remaining)} more {label}
      </Button>
    </div>
  );
}

/**
 * The world-model operations log, paged on the daemon's cursor.
 *
 * A failed read says so instead of rendering an empty log, and the "nothing
 * in the loaded pages" line keeps the difference between "no rows yet" and
 * "there are more pages behind the cursor".
 */
function OperationsLog({ pager }: { pager: CursorPagerResult<LogRow> }) {
  const rows = pager.paged.map(worldLogOp);
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-block">
      <h2 className="mb-field-gap flex items-center gap-field-gap text-sm font-semibold text-ink-primary">
        <History className="size-4 text-ink-muted" /> Operations log
        {!pager.loading && <span className="text-xs font-normal text-ink-muted">({rows.length})</span>}
      </h2>

      {pager.error ? (
        <p className="text-xs text-status-bad">{pager.error}</p>
      ) : pager.loading && rows.length === 0 ? (
        <p className="text-xs text-ink-muted">loading…</p>
      ) : rows.length === 0 && !pager.hasMore ? (
        <p className="text-xs text-ink-muted">no entries yet</p>
      ) : (
        <>
          {rows.length === 0 && (
            <p className="text-xs text-ink-muted">
              nothing in the loaded pages — load more to search further back
            </p>
          )}
          {rows.length > 0 && (
            <Table caption="World-model operations, newest first">
              <TableHead>
                <TableHeaderRow>
                  <TableHeaderCell className="w-32">Operation</TableHeaderCell>
                  <TableHeaderCell className="w-24">What</TableHeaderCell>
                  <TableHeaderCell>Label</TableHeaderCell>
                  <TableHeaderCell className="w-44">When</TableHeaderCell>
                </TableHeaderRow>
              </TableHead>
              <TableBody>
                {rows.map((r, i) => (
                  <TableRow key={r.seq ?? i}>
                    <TableCell>
                      <Badge tone="neutral">{r.op || "—"}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-ink-secondary">{r.what || "—"}</TableCell>
                    <TableCell className="truncate text-xs text-ink-primary">{r.label || "—"}</TableCell>
                    <TableCell mono>
                      {r.ts_unix_ms != null ? fmtDateTime(r.ts_unix_ms) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {pager.moreError && <p className="mt-field-gap text-xs text-status-bad">{pager.moreError}</p>}
          {pager.hasMore && (
            <Button
              variant="secondary"
              size="sm"
              className="mt-field-gap"
              onClick={() => void pager.loadMore()}
              disabled={pager.loadingMore}
            >
              {pager.loadingMore ? "Loading…" : `Load ${LOG_PAGE} more operations`}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
