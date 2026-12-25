// World: the people, places and things your agents know, and how they connect.
//
// The daemon answers with the whole world at once; the page shows the picture, then
// everything in it by name, then the connections as sentences.
import * as React from "react";
import { MoreHorizontal, Pencil, Plus, RefreshCw } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { downloadText } from "@/app/export";
import { cn, fmtDateTime, fmtWhen } from "@/app/utils";
import { useWorldLogPager, type CursorPagerResult, type LogRow } from "@/app/cursor-pager";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/v2/dropdown-menu";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { WorldGraph } from "@/components/WorldGraph";
import {
  WORLD_GRAPH_MAX,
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
  worldLogWords,
  worldName,
  worldRelationCount,
  worldVerb,
  type WorldEdge,
  type WorldEntity,
} from "@/lib/world";
import type { WorldListResponse } from "@/app/api/types.generated";
import { More } from "./more";
import { capital, count } from "./words";
import { WorldAddDialog, WorldEditDialog, WorldRelateDialog } from "./world-dialogs";

const LOG_PAGE = 50;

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

  // A new filter starts from the top of its own result.
  React.useEffect(() => {
    setEntWin(WORLD_ROW_WINDOW);
  }, [q, kindFilter]);

  const ops = useWorldLogPager(LOG_PAGE);

  const ents: WorldEntity[] = data?.entities || [];
  const edges: WorldEdge[] = React.useMemo(() => data?.edges || [], [data]);
  const rels = data ? worldRelationCount(data) : 0;
  const breakdown = kindBreakdown(ents);
  const shown = filterEntities(ents, q, kindFilter);
  const names = worldEntityNames(ents);
  const graphEnts = React.useMemo(() => (data?.entities ?? []).filter((e) => Boolean(e.id)), [data]);

  function reloadAll() {
    void reload();
    ops.reload();
  }

  async function importWorld(file: File) {
    try {
      const r = await importWorldText(await file.text());
      ui.toast(worldImportSummary(r), worldImportTone(r));
      reloadAll();
    } catch (e) {
      ui.toast(`Could not import the file: ${(e as Error).message}`, "error");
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
      ui.toast(`Forgot “${e.name}”`, "success");
      reloadAll();
    } catch (err) {
      ui.toast((err as Error).message, "error");
    }
  }

  async function forgetRelation(edge: WorldEdge, from: string, to: string) {
    if (!(await ui.confirm(worldForgetRelationConfirm(from, edge.verb, to)))) return;
    try {
      await postAction("/api/world/forget", { id: edge.id });
      ui.toast("Connection forgotten", "success");
      reloadAll();
    } catch (err) {
      ui.toast((err as Error).message, "error");
    }
  }

  const links = React.useMemo(() => {
    const n = new Map<string, number>();
    for (const e of edges) for (const id of new Set([e.from, e.to])) n.set(id, (n.get(id) ?? 0) + 1);
    return n;
  }, [edges]);

  return (
    <Page
      title="World"
      description="The people, places and things your agents know, and how they connect."
      className="gap-section"
      actions={
        <>
          <Button variant="primary" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" /> Add something
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={reloadAll}
            disabled={loading}
            title="Refresh"
            aria-label="Refresh world model"
          >
            <RefreshCw className={cn(loading && "animate-spin")} />
          </Button>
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
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" title="More" aria-label="More actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => fileRef.current?.click()}>Import from a file</DropdownMenuItem>
              <DropdownMenuItem disabled={ents.length === 0} onSelect={exportWorld}>
                Export to a file
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    >
      {error && <ErrorState title="The world could not be read" message={error} onRetry={reloadAll} />}

      {!data ? (
        !error && <LoadingState label="world" />
      ) : ents.length === 0 ? (
        !error && (
          <EmptyState
            title="Nobody and nothing yet"
            description="Your agents add people, projects, devices and places here as they come across them. You can start with someone they should know."
            action={<Button onClick={() => setAddOpen(true)}>Add something</Button>}
          />
        )
      ) : (
        <>
          {graphEnts.length >= 2 && (
            <figure className="flex flex-col gap-field-gap">
              <div
                role="group"
                aria-label="Picture of how they connect"
                className={cn("overflow-hidden rounded-2xl bg-surface-sunken", graphEnts.length > 6 ? "h-80 sm:h-[30rem]" : "h-72")}
              >
                <WorldGraph entities={graphEnts} edges={edges} />
              </div>
              {graphEnts.length > WORLD_GRAPH_MAX && (
                <figcaption className="text-sm text-ink-muted">
                  The {WORLD_GRAPH_MAX} best connected of {graphEnts.length}. The list below has them all.
                </figcaption>
              )}
            </figure>
          )}

          <div className="grid gap-section lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <Section title="People and things" aside={ents.length}>
              {ents.length > 4 && (
                <SearchInput
                  label="Search people and things"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  className="sm:w-full"
                />
              )}
              {breakdown.length > 1 && (
                <FilterChips
                  ariaLabel="Filter entities by kind"
                  items={[
                    { id: "", label: "All", count: ents.length },
                    ...breakdown.map((b) => ({ id: b.label, label: capital(b.label), count: b.count })),
                  ]}
                  value={kindFilter}
                  onChange={setKindFilter}
                />
              )}
              {shown.length === 0 ? (
                <p className="text-sm text-ink-muted">{worldEmptyMatch(q, kindFilter)}</p>
              ) : (
                <ul aria-label="People and things" className="divide-y divide-line-subtle">
                  {shown.slice(0, entWin).map((e, i) => (
                    <Thing
                      key={e.id || i}
                      entity={e}
                      links={links.get(e.id ?? "") ?? 0}
                      onEdit={() => setEditEntity(e)}
                      onForget={() => void forgetEntity(e)}
                    />
                  ))}
                </ul>
              )}
              <Rest total={shown.length} shown={entWin} onMore={() => setEntWin((w) => w + WORLD_ROW_WINDOW)} />
            </Section>

            <Section
              title="How they connect"
              aside={
                <>
                  {rels > 0 && rels}
                  <Button
                    size="sm"
                    onClick={() => setRelateOpen(true)}
                    disabled={ents.length < 2}
                    title={ents.length < 2 ? "This needs two things to connect" : undefined}
                  >
                    Connect two
                  </Button>
                </>
              }
            >
              {edges.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  {rels > 0 ? "The connections did not come with this answer." : "Nothing is connected yet."}
                </p>
              ) : (
                <ul aria-label="Connections" className="divide-y divide-line-subtle">
                  {edges.slice(0, edgeWin).map((r, i) => {
                    const from = worldName(r.from, names);
                    const to = worldName(r.to, names);
                    return (
                      <li key={r.id || i} className="flex items-center gap-inline py-field-gap text-sm">
                        <p className="min-w-0 flex-1 break-words text-ink-primary">
                          <span className="font-medium">{from}</span>{" "}
                          <span className="text-ink-muted">{worldVerb(r.verb)}</span>{" "}
                          <span className="font-medium">{to}</span>
                        </p>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="More"
                              aria-label={`More for ${from} ${worldVerb(r.verb)} ${to}`}
                            >
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem tone="danger" onSelect={() => void forgetRelation(r, from, to)}>
                              Forget this connection
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </li>
                    );
                  })}
                </ul>
              )}
              <Rest total={edges.length} shown={edgeWin} onMore={() => setEdgeWin((w) => w + WORLD_ROW_WINDOW)} />
            </Section>
          </div>
        </>
      )}

      {data && <History pager={ops} names={names} />}

      <WorldAddDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onAdded={() => {
          setAddOpen(false);
          reloadAll();
        }}
      />
      <WorldRelateDialog
        open={relateOpen}
        onOpenChange={setRelateOpen}
        names={ents.map((e) => e.name).filter(Boolean)}
        onRelated={() => {
          setRelateOpen(false);
          reloadAll();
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
          reloadAll();
        }}
      />
    </Page>
  );
}

function Thing({
  entity: e,
  links,
  onEdit,
  onForget,
}: {
  entity: WorldEntity;
  links: number;
  onEdit: () => void;
  onForget: () => void;
}) {
  const facts = Object.entries(e.attrs || {}).map(([k, v]) => `${k}: ${v}`);
  return (
    <li className="flex items-start gap-inline py-inline">
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium text-ink-primary">
          {e.name}
          {(e.aliases?.length ?? 0) > 0 && (
            <span className="font-normal text-ink-muted">, also {e.aliases!.join(", ")}</span>
          )}
        </p>
        {facts.length > 0 && <p className="line-clamp-2 break-words text-sm text-ink-secondary">{facts.join(", ")}</p>}
        <p className="text-xs text-ink-muted">
          {[e.kind && capital(e.kind), links > 0 && count(links, "connection")].filter(Boolean).join(", ")}
        </p>
      </div>
      {e.id && (
        <div className="-mr-2 flex shrink-0">
          <Button variant="ghost" size="icon" onClick={onEdit} title="Change" aria-label={`Change ${e.name}`}>
            <Pencil />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" title="More" aria-label={`More for ${e.name}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem tone="danger" onSelect={onForget}>
                Forget
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </li>
  );
}

/** What a list holds back, and the button that brings it. */
function Rest({ total, shown, onMore }: { total: number; shown: number; onMore: () => void }) {
  const left = total - shown;
  return left > 0 ? <More label={`Show ${Math.min(WORLD_ROW_WINDOW, left)} more`} onMore={onMore} /> : null;
}

/** What was learned and forgotten here, newest first, a page of the journal at a time. */
function History({ pager, names }: { pager: CursorPagerResult<LogRow>; names: Record<string, string> }) {
  const rows = pager.paged.map(worldLogOp);
  return (
    <Disclosure summary="History">
      <div className="flex max-w-3xl flex-col gap-inline px-field-gap pb-inline text-sm">
        {pager.error ? (
          <p role="alert" className="text-status-bad">
            The history could not be read: {pager.error}
          </p>
        ) : pager.loading && rows.length === 0 ? (
          <p className="text-ink-muted">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-ink-muted">
            {pager.hasMore ? "Nothing in the part loaded so far." : "Nothing has been written yet."}
          </p>
        ) : (
          <ul aria-label="History of the world" className="divide-y divide-line-subtle">
            {rows.map((r, i) => (
              <li key={r.seq ?? i} className="flex flex-wrap items-baseline justify-between gap-x-block py-field-gap">
                <span className="min-w-0 break-words text-ink-primary">{worldLogWords(r, names)}</span>
                <time className="text-xs text-ink-muted" title={fmtDateTime(r.ts_unix_ms)}>
                  {fmtWhen(r.ts_unix_ms)}
                </time>
              </li>
            ))}
          </ul>
        )}
        {!pager.error && pager.hasMore && (
          <More
            label={`Load ${LOG_PAGE} more`}
            onMore={() => void pager.loadMore()}
            busy={pager.loadingMore}
            error={pager.moreError}
          />
        )}
      </div>
    </Disclosure>
  );
}
