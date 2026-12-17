// page.tsx — data page + sub-components (extracted from Data.tsx). Day 23 god file split.
//
// V2-3f-3 moved the rules and the wire views UP to `lib/data.ts` (R2 — the V2
// layer may not import a feature), the date helpers to `lib/datalakedate.ts`,
// and the record editor to `components/v2/knowledge/data-dialogs.tsx` — the
// shared Radix dialog the V2 Data row opens too. What is left here is the
// legacy page's chrome, which the legacy console still serves while the V2
// flag is off.

import { useEffect, useMemo, useState } from "react";
import {
  Database,
  RefreshCw,
  Plus,
  Trash2,
  Pencil,
  Search,
  Lock,
  Wallet,
  CheckCircle2,
  Circle,
  CalendarDays,
  Flame,
  StickyNote,
  Bookmark,
  User,
  Mail,
  Phone,
  ExternalLink,
} from "lucide-react";
import { getJSON, postJSON, postAction } from "@/app/api";
import { cn } from "@/app/utils";
import { safeHref } from "@/lib/markdown";
import { Button } from "@/components/ui/button";
import { Page } from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { MetricWidget, MetricGrid } from "@/components/ui/metric-widget";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { ErrorText } from "@/components/JsonView";
import { useUI } from "@/components/ui/feedback";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { DataRecordDialog } from "@/components/v2/knowledge/data-dialogs";
import {
  DATA_RECORD_WINDOW,
  calendarAgenda,
  contactRows,
  dataDeleteConfirm,
  dataLakeAgents,
  dataRecordAttribution,
  dataRecordEditTitle,
  dataRecordWriter,
  expenseSummary,
  fieldDefsFor,
  filterDataRecordsByAgent,
  fmtCell,
  fmtMoney,
  habitRows,
  num,
  str,
  tagList,
  tasksSplit,
  truthy,
  windowSplit,
} from "@/lib/data";
import type { Collection, DataRecord } from "@/lib/data";

// Data view (M836): the human window onto the Personal Data Lake (kernel/modules/artifacts/datalake,
// M834/M835) — the structured collections agents build and fill via the `db` tool.
// Pick a collection on the left, browse/search its records on the right, and add /
// edit / delete rows by hand. Reads /api/data/collections + /api/data/records;
// mutates via /api/data/{insert,update,delete}. A generic table for now; bespoke
// per-collection app views (expense/calendar/…) layer on top in a later milestone,
// keyed off each schema's `view`.

export function Data() {
  const ui = useUI();
  const [cols, setCols] = useState<Collection[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [records, setRecords] = useState<DataRecord[]>([]);
  const [search, setSearch] = useState("");
  const [agentFilter, setAgentFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loadingCols, setLoadingCols] = useState(false);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [editing, setEditing] = useState<DataRecord | "new" | null>(null);
  const [win, setWin] = useState(DATA_RECORD_WINDOW);

  // Reset the render window whenever the collection, search query, or writer
  // filter changes so the list starts from the top of the new result set.
  useEffect(() => {
    setWin(DATA_RECORD_WINDOW);
  }, [active, search, agentFilter]);

  const activeCol = useMemo(() => cols.find((c) => c.name === active) ?? null, [cols, active]);
  const agentOptions = useMemo(() => dataLakeAgents(records), [records]);
  const visibleRecords = useMemo(() => filterDataRecordsByAgent(records, agentFilter), [records, agentFilter]);

  async function loadCollections() {
    setLoadingCols(true);
    try {
      const d = await getJSON("/api/data/collections");
      const list = d.collections ?? [];
      setCols(list);
      setError(null);
      setActive((cur) => cur ?? (list[0]?.name ?? null));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingCols(false);
    }
  }

  async function loadRecords(name: string, q: string) {
    setLoadingRecs(true);
    try {
      const params: Record<string, string> = { collection: name, limit: "500" };
      if (q.trim()) params.search = q.trim();
      const d = await getJSON("/api/data/records", params);
      setRecords(d.records ?? []);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingRecs(false);
    }
  }

  useEffect(() => {
    loadCollections();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (active) loadRecords(active, search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Debounced search.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => loadRecords(active, search), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  async function delRecord(r: DataRecord) {
    if (!active) return;
    const ok = await ui.confirm(dataDeleteConfirm(r));
    if (!ok) return;
    try {
      await postAction("/api/data/delete", { collection: active, id: r.id });
      ui.toast("record deleted", "success");
      loadRecords(active, search);
      loadCollections();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  async function saveRecord(fields: Record<string, unknown>, id?: string) {
    if (!active) return;
    try {
      if (id) await postJSON("/api/data/update", { collection: active, id, record: fields });
      else await postJSON("/api/data/insert", { collection: active, record: fields });
      ui.toast(id ? "record updated" : "record added", "success");
      setEditing(null);
      loadRecords(active, search);
      loadCollections();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  const fieldDefs = fieldDefsFor(activeCol, visibleRecords);

  return (
    <Page
      icon={Database}
      title="Data Lake"
      mode="fill"
      width="full"
      actions={
        <Button variant="ghost" size="sm" onClick={loadCollections} disabled={loadingCols} title="Reload">
          <RefreshCw className={cn("size-3.5", loadingCols && "animate-spin")} />
        </Button>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
      {/* Collection sidebar — stacks on top (capped, scrollable) on mobile,
          becomes a fixed-width left rail from md up. */}
      <div className="flex max-h-44 w-full shrink-0 flex-col gap-2 overflow-y-auto md:max-h-none md:w-56">
        {loadingCols && cols.length === 0 ? (
          <SkeletonList count={6} lines={1} />
        ) : (
          <ul className="space-y-1">
            {cols.map((c) => (
              <li key={c.name}>
                <button
                  onClick={() => setActive(c.name)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm transition-colors",
                    active === c.name
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-border bg-card text-foreground/90 hover:border-accent/40",
                  )}
                >
                  <Database className="size-3.5 shrink-0 opacity-70" />
                  <span className="min-w-0 flex-1 truncate">{c.title || c.name}</span>
                  {c.builtin && <Lock className="size-3 opacity-40" />}
                  <span className="text-[11px] text-muted">{c.count ?? 0}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Records panel */}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {error && <ErrorText>{error}</ErrorText>}
        {activeCol ? (
          <>
            <div className="flex items-center gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  {activeCol.title || activeCol.name}
                  {activeCol.view && activeCol.view !== "table" && <Badge variant="default">{activeCol.view}</Badge>}
                </div>
                {activeCol.desc && <div className="truncate text-[11px] text-muted">{activeCol.desc}</div>}
              </div>
              <div className="relative ml-auto">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="search…"
                  className="w-44 rounded-md border border-border bg-panel py-1 pl-7 pr-2 text-xs outline-none focus-visible:border-accent"
                />
              </div>
              {agentOptions.length > 0 && (
                <div className="flex max-w-[22rem] flex-wrap gap-1.5" role="group" aria-label="Filter records by agent" title="Filter by the agent/user that created or last updated a record">
                  {["", ...agentOptions].map((agent) => {
                    const selected = agentFilter === agent;
                    return (
                      <button
                        key={agent || "all"}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setAgentFilter(agent)}
                        className={cn(
                          "inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium transition-colors",
                          selected
                            ? "border-accent bg-accent/15 text-accent"
                            : "border-border bg-panel text-muted hover:border-accent/60 hover:text-foreground",
                        )}
                      >
                        {agent || "All writers"}
                      </button>
                    );
                  })}
                </div>
              )}
              <Button size="sm" onClick={() => setEditing("new")}>
                <Plus className="size-3.5" /> Add
              </Button>
            </div>

            {loadingRecs && records.length === 0 ? (
              <SkeletonList count={6} lines={1} />
            ) : records.length === 0 ? (
              <EmptyState
                icon={Database}
                title="No records yet"
                hint={`Add one by hand, or ask an agent to fill "${activeCol.name}" with the db tool.`}
              />
            ) : visibleRecords.length === 0 ? (
              <EmptyState
                icon={Database}
                title="No records for this writer"
                hint="Clear the writer filter or pick another agent."
              />
            ) : activeCol.view === "expense" ? (
              <ExpenseView records={visibleRecords} limit={win} onEdit={(r) => setEditing(r)} onDelete={delRecord} />
            ) : activeCol.view === "tasks" ? (
              <TasksView records={visibleRecords} limit={win} onEdit={(r) => setEditing(r)} onDelete={delRecord} onToggle={(r) => saveRecord({ done: !truthy(r.fields?.done) }, r.id)} />
            ) : activeCol.view === "calendar" ? (
              <CalendarView records={visibleRecords} limit={win} onEdit={(r) => setEditing(r)} onDelete={delRecord} />
            ) : activeCol.view === "habits" ? (
              <HabitsView records={visibleRecords} limit={win} onEdit={(r) => setEditing(r)} onDelete={delRecord} />
            ) : activeCol.view === "notes" ? (
              <NotesView records={visibleRecords} limit={win} onEdit={(r) => setEditing(r)} onDelete={delRecord} />
            ) : activeCol.view === "bookmarks" ? (
              <BookmarksView records={visibleRecords} limit={win} onEdit={(r) => setEditing(r)} onDelete={delRecord} />
            ) : activeCol.view === "contacts" ? (
              <ContactsView records={visibleRecords} limit={win} onEdit={(r) => setEditing(r)} onDelete={delRecord} />
            ) : (
              <div className="min-h-0 flex-1 overflow-auto glass rounded-xl">
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 bg-panel text-left text-[11px] uppercase tracking-normal text-muted">
                    <tr>
                      {fieldDefs.map((f) => (
                        <th key={f.name} className="border-b border-border px-3 py-2 font-semibold">
                          {f.label || f.name}
                        </th>
                      ))}
                      <th className="border-b border-border px-3 py-2 text-right font-semibold">·</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRecords.slice(0, win).map((r) => (
                      <tr key={r.id} className="group hover:bg-panel/50">
                        {fieldDefs.map((f) => (
                          <td
                            key={f.name}
                            className="max-w-[22ch] truncate border-b border-border/60 px-3 py-1.5"
                            title={fmtCell(r.fields?.[f.name])}
                          >
                            {fmtCell(r.fields?.[f.name])}
                          </td>
                        ))}
                        <td className="whitespace-nowrap border-b border-border/60 px-2 py-1.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <span
                              className="hidden rounded bg-panel px-1.5 py-0.5 font-mono text-xs text-muted sm:inline-flex"
                              title={dataRecordAttribution(r)}
                            >
                              {dataRecordWriter(r)}
                            </span>
                            <button
                              onClick={() => setEditing(r)}
                              className="rounded p-1 text-muted transition-colors hover:bg-accent/10 hover:text-accent"
                              title={dataRecordEditTitle(r)}
                              aria-label="edit record"
                            >
                              <Pencil className="size-3.5" />
                            </button>
                            <button
                              onClick={() => delRecord(r)}
                              className="rounded p-1 text-muted transition-colors hover:bg-bad/10 hover:text-bad"
                              title="delete record"
                              aria-label="delete record"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {visibleRecords.length > DATA_RECORD_WINDOW && (
              <LoadMoreFooter
                hasMore={win < visibleRecords.length}
                loadingMore={false}
                onLoadMore={() => setWin((w) => w + DATA_RECORD_WINDOW)}
                pageSize={Math.min(DATA_RECORD_WINDOW, Math.max(1, visibleRecords.length - win))}
                label="records"
              />
            )}
          </>
        ) : (
          !loadingCols && <EmptyState icon={Database} title="No collections" hint="Built-in collections seed at startup; agents can create more with the db tool." />
        )}
      </div>
      </div>

      {editing && activeCol && (
        <DataRecordDialog
          open={editing !== null}
          collection={activeCol}
          record={editing === "new" ? null : editing}
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          onSave={(fields, id) => void saveRecord(fields, id)}
        />
      )}
    </Page>
  );
}

interface BespokeProps {
  records: DataRecord[];
  /** Render window: list at most this many records (aggregates use all). */
  limit: number;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
}

// ExpenseView is the app-like layout for the "expense" collection (M856): summary
// cards (total / this month / count), a by-category breakdown, and the recent
// expenses list — instead of a raw table.
function ExpenseView({ records, limit, onEdit, onDelete }: BespokeProps) {
  // The aggregates live in lib/data.ts so BOTH shells compute the same total,
  // this-month frame and category bars (local month via localMonthKey, and
  // canonical date keys because the lake stores fields verbatim).
  const { total, thisMonth, categories, recent } = expenseSummary(records, new Date());
  const maxCat = categories.length ? categories[0].amount : 0;

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-auto">
      <MetricGrid>
        <MetricWidget icon={Wallet} label="Total" value={fmtMoney(total)} tone="muted" />
        <MetricWidget icon={CalendarDays} label="This month" value={fmtMoney(thisMonth)} tone="muted" />
        <MetricWidget icon={Database} label="Records" value={records.length} tone="muted" />
      </MetricGrid>

      {categories.length > 0 && (
        <div className="glass rounded-xl p-3">
          <ul className="space-y-1.5">
            {categories.slice(0, 8).map(({ category: cat, amount: amt }) => (
              <li key={cat} className="flex items-center gap-2 text-xs">
                <span className="w-28 shrink-0 truncate text-foreground/85">{cat}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-panel">
                  <div className="h-full rounded-full bg-accent/70" style={{ width: `${maxCat ? (amt / maxCat) * 100 : 0}%` }} />
                </div>
                <span className="w-20 shrink-0 text-right font-mono text-foreground/80">{fmtMoney(amt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="space-y-1">
        {recent.slice(0, limit).map((r) => (
          <li key={r.id} className="group flex items-center gap-3 glass rounded-xl px-3 py-2 text-sm">
            <span className="w-24 shrink-0 font-mono text-[11px] text-muted">{String(r.fields?.date ?? "")}</span>
            <span className="min-w-0 flex-1 truncate">{String(r.fields?.item ?? "—")}</span>
            {r.fields?.category != null && String(r.fields.category) !== "" && (
              <Badge variant="default">{String(r.fields.category)}</Badge>
            )}
            <span className="w-24 shrink-0 text-right font-mono font-semibold">{fmtMoney(num(r.fields?.amount))}</span>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </li>
        ))}
      </ul>
    </div>
  );
}

// TasksView is the app-like checklist for the "tasks" collection (M856): toggle a
// task done by clicking its check, pending above done.
function TasksView({ records, limit, onEdit, onDelete, onToggle }: BespokeProps & { onToggle: (r: DataRecord) => void }) {
  const { pending, done } = tasksSplit(records);
  const [shownPending, shownDone] = windowSplit(pending, done, limit);

  const Row = (r: DataRecord) => {
    const isDone = truthy(r.fields?.done);
    return (
      <li key={r.id} className="group flex items-center gap-2.5 glass rounded-xl px-3 py-2 text-sm">
        <button onClick={() => onToggle(r)} title={isDone ? "mark not done" : "mark done"} className="shrink-0 text-muted hover:text-accent">
          {isDone ? <CheckCircle2 className="size-4 text-good" /> : <Circle className="size-4" />}
        </button>
        <span className={cn("min-w-0 flex-1 truncate", isDone && "text-muted line-through")}>{String(r.fields?.title ?? "—")}</span>
        {r.fields?.priority != null && String(r.fields.priority) !== "" && <Badge variant="default">{String(r.fields.priority)}</Badge>}
        {r.fields?.due != null && String(r.fields.due) !== "" && <span className="shrink-0 font-mono text-[11px] text-muted">{String(r.fields.due)}</span>}
        <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
      </li>
    );
  };

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-auto">
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-normal text-muted">To do · {pending.length}</div>
        <ul className="space-y-1">{shownPending.map(Row)}</ul>
      </div>
      {done.length > 0 && (
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-normal text-muted">Done · {done.length}</div>
          <ul className="space-y-1 opacity-80">{shownDone.map(Row)}</ul>
        </div>
      )}
    </div>
  );
}

// CalendarView (M860): an agenda grouped by date, soonest first — upcoming events
// above past ones.
function CalendarView({ records, limit, onEdit, onDelete }: BespokeProps) {
  // The classification and ordering live in lib/data.ts (calendarAgenda):
  // dayKey canonicalizes before any compare and `today` is the operator's
  // local calendar day, so the legacy page and the V2 surface agree.
  const { upcoming, past } = calendarAgenda(records, new Date());
  const [shownUpcoming, shownPast] = windowSplit(upcoming, past, limit);
  const Item = (r: DataRecord) => (
    <li key={r.id} className="group flex items-start gap-3 glass rounded-xl px-3 py-2 text-sm">
      <div className="flex w-16 shrink-0 flex-col items-center rounded-md bg-panel py-1">
        <CalendarDays className="size-3.5 text-accent" />
        <span className="mt-0.5 font-mono text-xs text-muted">{str(r.fields?.date).slice(5) || "—"}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{str(r.fields?.title) || "—"}</div>
        <div className="flex flex-wrap gap-x-3 text-[11px] text-muted">
          {str(r.fields?.time) && <span>{str(r.fields?.time)}</span>}
          {str(r.fields?.location) && <span>· {str(r.fields?.location)}</span>}
        </div>
      </div>
      <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
    </li>
  );
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-auto">
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-normal text-muted">Upcoming · {upcoming.length}</div>
        <ul className="space-y-1">{shownUpcoming.map(Item)}</ul>
      </div>
      {past.length > 0 && (
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-normal text-muted">Past · {past.length}</div>
          <ul className="space-y-1 opacity-70">{shownPast.map(Item)}</ul>
        </div>
      )}
    </div>
  );
}

// HabitsView (M860): streak cards — biggest streak first.
function HabitsView({ records, limit, onEdit, onDelete }: BespokeProps) {
  const sorted = habitRows(records);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 overflow-auto md:grid-cols-3">
      {sorted.slice(0, limit).map((r) => (
        <div key={r.id} className="group flex flex-col glass rounded-xl p-3">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-medium">{str(r.fields?.name) || "—"}</span>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <Flame className={cn("size-5", num(r.fields?.streak) > 0 ? "text-warn" : "text-muted")} />
            <span className="font-mono text-xl font-semibold">{num(r.fields?.streak)}</span>
            <span className="text-[11px] text-muted">day streak</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-muted">
            {str(r.fields?.cadence) && <span>{str(r.fields?.cadence)}</span>}
            {str(r.fields?.last) && <span>· last {str(r.fields?.last)}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

// NotesView (M860): a card grid (title + body + tags).
function NotesView({ records, limit, onEdit, onDelete }: BespokeProps) {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-auto md:grid-cols-2 xl:grid-cols-3">
      {records.slice(0, limit).map((r) => (
        <div key={r.id} className="group flex flex-col glass rounded-xl p-3">
          <div className="flex items-center gap-2">
            <StickyNote className="size-3.5 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate font-medium">{str(r.fields?.title) || "untitled"}</span>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </div>
          {str(r.fields?.body) && <p className="mt-1.5 line-clamp-5 whitespace-pre-wrap text-xs text-foreground/80">{str(r.fields?.body)}</p>}
          <div className="mt-auto flex flex-wrap gap-1 pt-2">
            {tagList(r.fields?.tags).map((t) => (
              <Badge key={t} variant="default">{t}</Badge>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// BookmarksView (M860): a list of links you can open, with tags.
function BookmarksView({ records, limit, onEdit, onDelete }: BespokeProps) {
  return (
    <ul className="min-h-0 flex-1 space-y-1 overflow-auto">
      {records.slice(0, limit).map((r) => {
        const url = str(r.fields?.url);
        // Only link when the scheme is navigable (http/https/mailto/…); a stored
        // url like "javascript:alert(1)" would otherwise execute on click (XSS).
        const href = safeHref(url);
        return (
          <li key={r.id} className="group flex items-center gap-3 glass rounded-xl px-3 py-2 text-sm">
            <Bookmark className="size-3.5 shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{str(r.fields?.title) || url || "—"}</div>
              {url && (
                href ? (
                  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 truncate text-[11px] text-accent hover:underline">
                    <ExternalLink className="size-3" /> {url}
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1 truncate text-[11px] text-muted" title="blocked non-navigable URL">
                    <ExternalLink className="size-3" /> {url}
                  </span>
                )
              )}
            </div>
            <div className="hidden shrink-0 flex-wrap gap-1 sm:flex">
              {tagList(r.fields?.tags).map((t) => (
                <Badge key={t} variant="default">{t}</Badge>
              ))}
            </div>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </li>
        );
      })}
    </ul>
  );
}

// ContactsView (M860): a card grid (name + email + phone + company).
function ContactsView({ records, limit, onEdit, onDelete }: BespokeProps) {
  const sorted = contactRows(records);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-auto md:grid-cols-2 xl:grid-cols-3">
      {sorted.slice(0, limit).map((r) => (
        <div key={r.id} className="group flex flex-col glass rounded-xl p-3">
          <div className="flex items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-panel text-accent">
              <User className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{str(r.fields?.name) || "—"}</div>
              {str(r.fields?.company) && <div className="truncate text-[11px] text-muted">{str(r.fields?.company)}</div>}
            </div>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </div>
          <div className="mt-2 space-y-0.5 text-[11px] text-muted">
            {str(r.fields?.email) && (
              <a href={`mailto:${str(r.fields?.email)}`} className="flex items-center gap-1.5 hover:text-accent">
                <Mail className="size-3" /> <span className="truncate">{str(r.fields?.email)}</span>
              </a>
            )}
            {str(r.fields?.phone) && (
              <div className="flex items-center gap-1.5">
                <Phone className="size-3" /> {str(r.fields?.phone)}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function RowActions({ r, onEdit, onDelete }: { r: DataRecord; onEdit: (r: DataRecord) => void; onDelete: (r: DataRecord) => void }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <button onClick={() => onEdit(r)} className="rounded p-1 text-muted hover:bg-accent/10 hover:text-accent" title="edit" aria-label="edit record">
        <Pencil className="size-3.5" />
      </button>
      <button onClick={() => onDelete(r)} className="rounded p-1 text-muted hover:bg-bad/10 hover:text-bad" title="delete" aria-label="delete record">
        <Trash2 className="size-3.5" />
      </button>
    </span>
  );
}

