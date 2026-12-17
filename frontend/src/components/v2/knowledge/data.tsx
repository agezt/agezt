// V2 Data — Knowledge › Data & Files › Data Lake (V2-3f-3).
//
// WHY THIS EXISTS
//
// Data Lake is the human window onto the Personal Data Lake: the structured
// collections agents build and fill, their records, and the insert/update/
// delete writes the operator does by hand. The legacy page answered with
// hand-styled rows, a hand-rolled `role="dialog"` for its record editor, and
// a `SkeletonList` / `ErrorText` pair — none of which the V2 layer may reuse.
//
// This is the same contract on the V2 layer:
//
//   - the collection rail is a list of real buttons with the active collection
//     marked; the records panel is the collection's header (title, view badge,
//     description), a search box, the writer `FilterChips` row and Add;
//   - the default view is a V2 `Table` with a caption and real headers, while
//     the seven bespoke views (expense, tasks, calendar, habits, notes,
//     bookmarks, contacts) keep their app-like layouts on V2 primitives;
//   - every view is windowed at the shared `DATA_RECORD_WINDOW` (60) and ends
//     with the "what did the window hide?" control; aggregates keep the full
//     record set;
//   - a failed collections or records read is an `ErrorState` with a retry,
//     and the first load is the shared `LoadingState`;
//   - the record editor is the shared Radix dialog in
//     `components/v2/knowledge/data-dialogs.tsx`, which the legacy page opens
//     too, and deleting asks the shared confirmation from `lib/data.ts`.
//
// The rules and the wire views moved UP to `lib/data.ts` (R2) and the legacy
// page reads the same copy.
import * as React from "react";
import {
  Bookmark,
  CalendarDays,
  CheckCircle2,
  Circle,
  Database,
  ExternalLink,
  Flame,
  Lock,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  StickyNote,
  Trash2,
  User,
  Wallet,
} from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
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
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import { safeHref } from "@/lib/markdown";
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
  type Collection,
  type DataRecord,
} from "@/lib/data";
import { DataRecordDialog } from "./data-dialogs";

const INPUT_CLASS =
  "rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

export function DataV2() {
  const ui = useUI();
  const [cols, setCols] = React.useState<Collection[]>([]);
  const [active, setActive] = React.useState<string | null>(null);
  const [records, setRecords] = React.useState<DataRecord[]>([]);
  const [search, setSearch] = React.useState("");
  const [agentFilter, setAgentFilter] = React.useState("");
  const [colsError, setColsError] = React.useState<string | null>(null);
  const [recsError, setRecsError] = React.useState<string | null>(null);
  const [loadingCols, setLoadingCols] = React.useState(false);
  const [loadingRecs, setLoadingRecs] = React.useState(false);
  const [editing, setEditing] = React.useState<DataRecord | "new" | null>(null);
  const [win, setWin] = React.useState(DATA_RECORD_WINDOW);

  // Reset the render window whenever the collection, search query, or writer
  // filter changes so the list starts from the top of the new result set.
  React.useEffect(() => {
    setWin(DATA_RECORD_WINDOW);
  }, [active, search, agentFilter]);

  const activeCol = React.useMemo(
    () => cols.find((c) => c.name === active) ?? null,
    [cols, active],
  );
  const agentOptions = React.useMemo(() => dataLakeAgents(records), [records]);
  const visibleRecords = React.useMemo(
    () => filterDataRecordsByAgent(records, agentFilter),
    [records, agentFilter],
  );

  async function loadCollections() {
    setLoadingCols(true);
    try {
      const d = await getJSON("/api/data/collections");
      const list = d.collections ?? [];
      setCols(list);
      setColsError(null);
      setActive((cur) => cur ?? (list[0]?.name ?? null));
    } catch (e) {
      setColsError((e as Error).message);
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
      setRecsError(null);
    } catch (e) {
      setRecsError((e as Error).message);
    } finally {
      setLoadingRecs(false);
    }
  }

  React.useEffect(() => {
    void loadCollections();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (active) void loadRecords(active, search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Debounced search.
  React.useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => void loadRecords(active, search), 250);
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
      void loadRecords(active, search);
      void loadCollections();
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
      void loadRecords(active, search);
      void loadCollections();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  const fieldDefs = fieldDefsFor(activeCol, visibleRecords);

  return (
    <Page
      icon={Database}
      title="Data Lake"
      description="The structured collections agents build and fill"
      width="full"
      mode="fill"
      actions={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void loadCollections()}
          disabled={loadingCols}
          title="Reload"
          aria-label="Reload collections"
        >
          <RefreshCw className={cn("size-3.5", loadingCols && "animate-spin")} />
        </Button>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-block px-gutter pb-section md:flex-row">
        <aside
          aria-label="Collections"
          className="flex max-h-44 w-full shrink-0 flex-col gap-field-gap overflow-y-auto md:max-h-none md:w-56"
        >
          {cols.length > 0 && (
            <ul className="space-y-1">
              {cols.map((c) => (
                <li key={c.name}>
                  <button
                    type="button"
                    onClick={() => setActive(c.name)}
                    aria-current={active === c.name ? "true" : undefined}
                    className={cn(
                      "flex w-full items-center gap-row-gap rounded-control border px-inline py-row-gap text-left text-sm transition-colors",
                      active === c.name
                        ? "border-accent bg-accent/10 text-accent"
                        : "border-line-subtle bg-surface-raised text-ink-primary hover:border-line-control",
                    )}
                  >
                    <Database className="size-3.5 shrink-0 opacity-70" />
                    <span className="min-w-0 flex-1 truncate">{c.title || c.name}</span>
                    {c.builtin && <Lock className="size-3 opacity-40" />}
                    <span className="text-[11px] tabular-nums text-ink-muted">{c.count ?? 0}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-field-gap">
          {colsError && cols.length === 0 && !loadingCols ? (
            <ErrorState
              title="The data lake could not be read"
              message={colsError}
              onRetry={() => void loadCollections()}
            />
          ) : loadingCols && cols.length === 0 ? (
            <LoadingState label="collections" />
          ) : activeCol ? (
            <>
              <div className="flex flex-wrap items-center gap-row-gap">
                <div className="min-w-0">
                  <div className="flex items-center gap-field-gap text-sm font-semibold text-ink-primary">
                    {activeCol.title || activeCol.name}
                    {activeCol.view && activeCol.view !== "table" && (
                      <Badge tone="accent">{activeCol.view}</Badge>
                    )}
                  </div>
                  {activeCol.desc && (
                    <div className="truncate text-[11px] text-ink-muted">{activeCol.desc}</div>
                  )}
                </div>
                <div className="relative ml-auto">
                  <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="search…"
                    aria-label="Search records"
                    className={cn(INPUT_CLASS, "h-8 w-44 pl-7 pr-2")}
                  />
                </div>
                {agentOptions.length > 0 && (
                  <FilterChips
                    ariaLabel="Filter records by agent"
                    items={[
                      { id: "", label: "All writers" },
                      ...agentOptions.map((agent) => ({ id: agent, label: agent })),
                    ]}
                    value={agentFilter}
                    onChange={setAgentFilter}
                  />
                )}
                <Button variant="primary" size="sm" onClick={() => setEditing("new")} title="Add a record">
                  <Plus className="size-3.5" /> Add
                </Button>
              </div>

              {colsError && (
                <ErrorState
                  title="The collections could not be refreshed"
                  message={colsError}
                  onRetry={() => void loadCollections()}
                />
              )}

              {recsError ? (
                <ErrorState
                  title="The records could not be read"
                  message={recsError}
                  onRetry={() => void loadRecords(activeCol.name, search)}
                />
              ) : loadingRecs && records.length === 0 ? (
                <LoadingState label="records" />
              ) : records.length === 0 ? (
                <EmptyState
                  icon={Database}
                  title="No records yet"
                  description={`Add one by hand, or ask an agent to fill "${activeCol.name}" with the db tool.`}
                />
              ) : visibleRecords.length === 0 ? (
                <EmptyState
                  icon={Database}
                  title="No records for this writer"
                  description="Clear the writer filter or pick another agent."
                />
              ) : (
                <>
                  {activeCol.view === "expense" ? (
                    <ExpenseView records={visibleRecords} limit={win} onEdit={setEditing} onDelete={(r) => void delRecord(r)} />
                  ) : activeCol.view === "tasks" ? (
                    <TasksView
                      records={visibleRecords}
                      limit={win}
                      onEdit={setEditing}
                      onDelete={(r) => void delRecord(r)}
                      onToggle={(r) => void saveRecord({ done: !truthy(r.fields?.done) }, r.id)}
                    />
                  ) : activeCol.view === "calendar" ? (
                    <CalendarView records={visibleRecords} limit={win} onEdit={setEditing} onDelete={(r) => void delRecord(r)} />
                  ) : activeCol.view === "habits" ? (
                    <HabitsView records={visibleRecords} limit={win} onEdit={setEditing} onDelete={(r) => void delRecord(r)} />
                  ) : activeCol.view === "notes" ? (
                    <NotesView records={visibleRecords} limit={win} onEdit={setEditing} onDelete={(r) => void delRecord(r)} />
                  ) : activeCol.view === "bookmarks" ? (
                    <BookmarksView records={visibleRecords} limit={win} onEdit={setEditing} onDelete={(r) => void delRecord(r)} />
                  ) : activeCol.view === "contacts" ? (
                    <ContactsView records={visibleRecords} limit={win} onEdit={setEditing} onDelete={(r) => void delRecord(r)} />
                  ) : (
                    <div className="min-h-0 flex-1 overflow-auto rounded-control border border-line-subtle bg-surface-raised">
                      <Table caption={`Records in ${activeCol.title || activeCol.name}`}>
                        <TableHead>
                          <TableHeaderRow>
                            {fieldDefs.map((f) => (
                              <TableHeaderCell key={f.name}>{f.label || f.name}</TableHeaderCell>
                            ))}
                            <TableHeaderCell align="right" className="w-40">
                              Actions
                            </TableHeaderCell>
                          </TableHeaderRow>
                        </TableHead>
                        <TableBody>
                          {visibleRecords.slice(0, win).map((r) => (
                            <TableRow key={r.id}>
                              {fieldDefs.map((f) => (
                                <TableCell key={f.name} className="max-w-[22ch] truncate">
                                  <span className="block truncate" title={fmtCell(r.fields?.[f.name])}>
                                    {fmtCell(r.fields?.[f.name])}
                                  </span>
                                </TableCell>
                              ))}
                              <TableCell align="right">
                                <div className="flex items-center justify-end gap-field-gap">
                                  <span
                                    className="hidden rounded-control bg-surface-sunken px-1.5 py-0.5 font-mono text-xs text-ink-muted sm:inline-flex"
                                    title={dataRecordAttribution(r)}
                                  >
                                    {dataRecordWriter(r)}
                                  </span>
                                  <RowActions
                                    r={r}
                                    onEdit={(row) => setEditing(row)}
                                    onDelete={(row) => void delRecord(row)}
                                    editTitle={dataRecordEditTitle(r)}
                                  />
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                  <WindowMore
                    total={visibleRecords.length}
                    shown={Math.min(win, visibleRecords.length)}
                    onMore={() => setWin((w) => w + DATA_RECORD_WINDOW)}
                  />
                </>
              )}
            </>
          ) : (
            <EmptyState
              icon={Database}
              title="No collections"
              description="Built-in collections seed at startup; agents can create more with the db tool."
            />
          )}
        </div>
      </div>

      <DataRecordDialog
        open={editing !== null && activeCol !== null}
        collection={activeCol}
        record={editing && editing !== "new" ? editing : null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        onSave={(fields, id) => void saveRecord(fields, id)}
      />
    </Page>
  );
}

/** The "what did the window hide?" footer a windowed list ends with. */
function WindowMore({
  total,
  shown,
  onMore,
}: {
  total: number;
  shown: number;
  onMore: () => void;
}) {
  if (total <= DATA_RECORD_WINDOW) return null;
  const remaining = total - shown;
  if (remaining <= 0) {
    return <p className="text-[11px] text-ink-muted">— end of records —</p>;
  }
  return (
    <Button variant="secondary" size="sm" className="w-fit" onClick={onMore}>
      Load {Math.min(DATA_RECORD_WINDOW, remaining)} more records
    </Button>
  );
}

function RowActions({
  r,
  onEdit,
  onDelete,
  editTitle,
}: {
  r: DataRecord;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
  editTitle?: string;
}) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <Button
        variant="ghost"
        size="sm"
        className="h-7 w-7 px-0"
        onClick={() => onEdit(r)}
        title={editTitle ?? "edit"}
        aria-label="edit record"
      >
        <Pencil className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 w-7 px-0 text-status-bad hover:text-status-bad"
        onClick={() => onDelete(r)}
        title="delete record"
        aria-label="delete record"
      >
        <Trash2 className="size-3.5" />
      </Button>
    </span>
  );
}

function ExpenseView({
  records,
  limit,
  onEdit,
  onDelete,
}: {
  records: DataRecord[];
  limit: number;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
}) {
  const { total, thisMonth, categories, recent } = expenseSummary(records, new Date());
  const maxCat = categories.length ? categories[0].amount : 0;

  return (
    <div className="min-h-0 flex-1 space-y-block overflow-auto">
      <StatGrid>
        <StatTile icon={Wallet} label="Total" value={fmtMoney(total)} tone="muted" />
        <StatTile icon={CalendarDays} label="This month" value={fmtMoney(thisMonth)} tone="muted" />
        <StatTile icon={Database} label="Records" value={records.length} tone="muted" />
      </StatGrid>

      {categories.length > 0 && (
        <section
          aria-label="Expenses by category"
          className="rounded-control border border-line-subtle bg-surface-raised p-inline"
        >
          <ul className="space-y-1.5">
            {categories.slice(0, 8).map(({ category, amount }) => (
              <li key={category} className="flex items-center gap-row-gap text-xs">
                <span className="w-28 shrink-0 truncate text-ink-secondary">{category}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                  <div
                    className="h-full rounded-full bg-accent/70"
                    style={{ width: `${maxCat ? (amount / maxCat) * 100 : 0}%` }}
                  />
                </div>
                <span className="w-20 shrink-0 text-right font-mono text-ink-secondary">
                  {fmtMoney(amount)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ul className="space-y-1">
        {recent.slice(0, limit).map((r) => (
          <li
            key={r.id}
            className="flex items-center gap-inline rounded-control border border-line-subtle bg-surface-raised px-inline py-row-gap text-sm"
          >
            <span className="w-24 shrink-0 font-mono text-[11px] text-ink-muted">
              {str(r.fields?.date)}
            </span>
            <span className="min-w-0 flex-1 truncate text-ink-primary">
              {str(r.fields?.item) || "—"}
            </span>
            {r.fields?.category != null && String(r.fields.category) !== "" && (
              <Badge>{String(r.fields.category)}</Badge>
            )}
            <span className="w-24 shrink-0 text-right font-mono font-semibold text-ink-primary">
              {fmtMoney(num(r.fields?.amount))}
            </span>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function TasksView({
  records,
  limit,
  onEdit,
  onDelete,
  onToggle,
}: {
  records: DataRecord[];
  limit: number;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
  onToggle: (r: DataRecord) => void;
}) {
  const { pending, done } = tasksSplit(records);
  const [shownPending, shownDone] = windowSplit(pending, done, limit);

  const Row = (r: DataRecord) => {
    const isDone = truthy(r.fields?.done);
    return (
      <li
        key={r.id}
        className="flex items-center gap-field-gap rounded-control border border-line-subtle bg-surface-raised px-inline py-row-gap text-sm"
      >
        <button
          type="button"
          onClick={() => onToggle(r)}
          title={isDone ? "mark not done" : "mark done"}
          aria-label={isDone ? "mark not done" : "mark done"}
          className="shrink-0 text-ink-muted hover:text-accent"
        >
          {isDone ? (
            <CheckCircle2 className="size-4 text-status-good" />
          ) : (
            <Circle className="size-4" />
          )}
        </button>
        <span className={cn("min-w-0 flex-1 truncate text-ink-primary", isDone && "text-ink-muted line-through")}>
          {str(r.fields?.title) || "—"}
        </span>
        {r.fields?.priority != null && String(r.fields.priority) !== "" && (
          <Badge>{String(r.fields.priority)}</Badge>
        )}
        {r.fields?.due != null && String(r.fields.due) !== "" && (
          <span className="shrink-0 font-mono text-[11px] text-ink-muted">
            {String(r.fields.due)}
          </span>
        )}
        <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
      </li>
    );
  };

  return (
    <div className="min-h-0 flex-1 space-y-block overflow-auto">
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-normal text-ink-muted">
          To do · {pending.length}
        </div>
        <ul className="space-y-1">{shownPending.map(Row)}</ul>
      </div>
      {done.length > 0 && (
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-normal text-ink-muted">
            Done · {done.length}
          </div>
          <ul className="space-y-1 opacity-80">{shownDone.map(Row)}</ul>
        </div>
      )}
    </div>
  );
}

function CalendarView({
  records,
  limit,
  onEdit,
  onDelete,
}: {
  records: DataRecord[];
  limit: number;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
}) {
  const { upcoming, past } = calendarAgenda(records, new Date());
  const [shownUpcoming, shownPast] = windowSplit(upcoming, past, limit);
  const Item = (r: DataRecord) => (
    <li
      key={r.id}
      className="flex items-start gap-inline rounded-control border border-line-subtle bg-surface-raised px-inline py-row-gap text-sm"
    >
      <div className="flex w-16 shrink-0 flex-col items-center rounded-control bg-surface-sunken py-1">
        <CalendarDays className="size-3.5 text-accent" />
        <span className="mt-0.5 font-mono text-xs text-ink-muted">
          {str(r.fields?.date).slice(5) || "—"}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-ink-primary">
          {str(r.fields?.title) || "—"}
        </div>
        <div className="flex flex-wrap gap-x-3 text-[11px] text-ink-muted">
          {str(r.fields?.time) && <span>{str(r.fields?.time)}</span>}
          {str(r.fields?.location) && <span>· {str(r.fields?.location)}</span>}
        </div>
      </div>
      <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
    </li>
  );
  return (
    <div className="min-h-0 flex-1 space-y-block overflow-auto">
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-normal text-ink-muted">
          Upcoming · {upcoming.length}
        </div>
        <ul className="space-y-1">{shownUpcoming.map(Item)}</ul>
      </div>
      {past.length > 0 && (
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-normal text-ink-muted">
            Past · {past.length}
          </div>
          <ul className="space-y-1 opacity-70">{shownPast.map(Item)}</ul>
        </div>
      )}
    </div>
  );
}

function HabitsView({
  records,
  limit,
  onEdit,
  onDelete,
}: {
  records: DataRecord[];
  limit: number;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
}) {
  const sorted = habitRows(records);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-2 gap-field-gap overflow-auto md:grid-cols-3">
      {sorted.slice(0, limit).map((r) => (
        <div
          key={r.id}
          className="flex flex-col rounded-control border border-line-subtle bg-surface-raised p-inline"
        >
          <div className="flex items-center gap-field-gap">
            <span className="min-w-0 flex-1 truncate font-medium text-ink-primary">
              {str(r.fields?.name) || "—"}
            </span>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <Flame
              className={cn(
                "size-5",
                num(r.fields?.streak) > 0 ? "text-status-warn" : "text-ink-muted",
              )}
            />
            <span className="font-mono text-xl font-semibold text-ink-primary">
              {num(r.fields?.streak)}
            </span>
            <span className="text-[11px] text-ink-muted">day streak</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-ink-muted">
            {str(r.fields?.cadence) && <span>{str(r.fields?.cadence)}</span>}
            {str(r.fields?.last) && <span>· last {str(r.fields?.last)}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

function NotesView({
  records,
  limit,
  onEdit,
  onDelete,
}: {
  records: DataRecord[];
  limit: number;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
}) {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-field-gap overflow-auto md:grid-cols-2 xl:grid-cols-3">
      {records.slice(0, limit).map((r) => (
        <div
          key={r.id}
          className="flex flex-col rounded-control border border-line-subtle bg-surface-raised p-inline"
        >
          <div className="flex items-center gap-field-gap">
            <StickyNote className="size-3.5 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate font-medium text-ink-primary">
              {str(r.fields?.title) || "untitled"}
            </span>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </div>
          {str(r.fields?.body) && (
            <p className="mt-1.5 line-clamp-5 whitespace-pre-wrap text-xs text-ink-secondary">
              {str(r.fields?.body)}
            </p>
          )}
          <div className="mt-auto flex flex-wrap gap-1 pt-2">
            {tagList(r.fields?.tags).map((t) => (
              <Badge key={t}>{t}</Badge>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function BookmarksView({
  records,
  limit,
  onEdit,
  onDelete,
}: {
  records: DataRecord[];
  limit: number;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
}) {
  return (
    <ul className="min-h-0 flex-1 space-y-1 overflow-auto">
      {records.slice(0, limit).map((r) => {
        const url = str(r.fields?.url);
        // Only link when the scheme is navigable (http/https/mailto/…); a
        // stored url like "javascript:alert(1)" would otherwise execute on
        // click (XSS).
        const href = safeHref(url);
        return (
          <li
            key={r.id}
            className="flex items-center gap-inline rounded-control border border-line-subtle bg-surface-raised px-inline py-row-gap text-sm"
          >
            <Bookmark className="size-3.5 shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium text-ink-primary">
                {str(r.fields?.title) || url || "—"}
              </div>
              {url &&
                (href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 truncate text-[11px] text-accent hover:underline"
                  >
                    <ExternalLink className="size-3" /> {url}
                  </a>
                ) : (
                  <span
                    className="inline-flex items-center gap-1 truncate text-[11px] text-ink-muted"
                    title="blocked non-navigable URL"
                  >
                    <ExternalLink className="size-3" /> {url}
                  </span>
                ))}
            </div>
            <div className="hidden shrink-0 flex-wrap gap-1 sm:flex">
              {tagList(r.fields?.tags).map((t) => (
                <Badge key={t}>{t}</Badge>
              ))}
            </div>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </li>
        );
      })}
    </ul>
  );
}

function ContactsView({
  records,
  limit,
  onEdit,
  onDelete,
}: {
  records: DataRecord[];
  limit: number;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
}) {
  const sorted = contactRows(records);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-field-gap overflow-auto md:grid-cols-2 xl:grid-cols-3">
      {sorted.slice(0, limit).map((r) => (
        <div
          key={r.id}
          className="flex flex-col rounded-control border border-line-subtle bg-surface-raised p-inline"
        >
          <div className="flex items-center gap-field-gap">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-accent">
              <User className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium text-ink-primary">
                {str(r.fields?.name) || "—"}
              </div>
              {str(r.fields?.company) && (
                <div className="truncate text-[11px] text-ink-muted">
                  {str(r.fields?.company)}
                </div>
              )}
            </div>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </div>
          <div className="mt-2 space-y-0.5 text-[11px] text-ink-muted">
            {str(r.fields?.email) && (
              <a
                href={`mailto:${str(r.fields?.email)}`}
                className="flex items-center gap-1.5 hover:text-accent"
              >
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
