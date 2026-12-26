// Data Lake: the lists the agents keep, such as expenses, contacts and tasks. A shelf of
// collections stands beside the records of the open one.
//
// A few kinds of collection are drawn in their own way; every other one is a table.
import * as React from "react";
import { CheckCircle2, Circle, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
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
  dataRecordName,
  expenseSummary,
  fieldDefsFor,
  filterDataRecordsByAgent,
  fmtCell,
  fmtDay,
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
  type FieldDef,
} from "@/lib/data";
import { Bars } from "./bars";
import { DataRecordDialog } from "./data-dialogs";
import { More } from "./more";
import { Who, useAgentNames, whoName, type AgentNames } from "./who";
import { capital } from "./words";

export function DataV2() {
  const ui = useUI();
  const names = useAgentNames();
  const [cols, setCols] = React.useState<Collection[]>([]);
  const [active, setActive] = React.useState<string | null>(null);
  // null until the records of the open collection were read.
  const [records, setRecords] = React.useState<DataRecord[] | null>(null);
  const [search, setSearch] = React.useState("");
  const [agentFilter, setAgentFilter] = React.useState("");
  const [colsError, setColsError] = React.useState<string | null>(null);
  const [recsError, setRecsError] = React.useState<string | null>(null);
  const [loadingCols, setLoadingCols] = React.useState(false);
  const [loadingRecs, setLoadingRecs] = React.useState(false);
  const [editing, setEditing] = React.useState<DataRecord | "new" | null>(null);
  const [win, setWin] = React.useState(DATA_RECORD_WINDOW);

  // Another collection or filter starts from the top of its own result.
  React.useEffect(() => {
    setWin(DATA_RECORD_WINDOW);
  }, [active, search, agentFilter]);

  const activeCol = React.useMemo(
    () => cols.find((c) => c.name === active) ?? null,
    [cols, active],
  );
  const agentOptions = React.useMemo(() => dataLakeAgents(records ?? []), [records]);
  const visibleRecords = React.useMemo(
    () => filterDataRecordsByAgent(records ?? [], agentFilter),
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

  // Only the answer to the last question counts: a slow one for the collection that was
  // open before must not land in the one that is open now.
  const asked = React.useRef(0);
  async function loadRecords(name: string, q: string) {
    const mine = ++asked.current;
    setLoadingRecs(true);
    try {
      const params: Record<string, string> = { collection: name, limit: "500" };
      if (q.trim()) params.search = q.trim();
      const d = await getJSON("/api/data/records", params);
      if (mine !== asked.current) return;
      setRecords(d.records ?? []);
      setRecsError(null);
    } catch (e) {
      if (mine === asked.current) setRecsError((e as Error).message);
    } finally {
      if (mine === asked.current) setLoadingRecs(false);
    }
  }

  React.useEffect(() => {
    void loadCollections();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The collection that is open now, for a write that ends after the person moved on.
  const activeNow = React.useRef(active);
  activeNow.current = active;
  const searchNow = React.useRef(search);
  searchNow.current = search;
  // Reads a collection again after a write, unless another one was opened meanwhile.
  function reread(name: string) {
    if (name === activeNow.current) void loadRecords(name, searchNow.current);
    void loadCollections();
  }

  function open(name: string) {
    if (name === active) return;
    setActive(name);
    setRecords(null);
    setRecsError(null);
    setAgentFilter("");
  }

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
  }, [active, search]);

  async function delRecord(r: DataRecord) {
    if (!active) return;
    const ok = await ui.confirm(dataDeleteConfirm(r));
    if (!ok) return;
    try {
      await postAction("/api/data/delete", { collection: active, id: r.id });
      ui.toast("Deleted", "success");
      reread(active);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  async function saveRecord(fields: Record<string, unknown>, id?: string) {
    if (!active) return;
    try {
      if (id) await postJSON("/api/data/update", { collection: active, id, record: fields });
      else await postJSON("/api/data/insert", { collection: active, record: fields });
      ui.toast(id ? "Saved" : "Added", "success");
      setEditing(null);
      reread(active);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  const fieldDefs = fieldDefsFor(activeCol, visibleRecords);

  const view = { records: visibleRecords, limit: win, onEdit: setEditing, onDelete: (r: DataRecord) => void delRecord(r) };

  return (
    <Page
      title="Data"
      description="The lists your agents keep for you, such as expenses, contacts and tasks."
      className="gap-section"
      actions={
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            void loadCollections();
            if (active) void loadRecords(active, search);
          }}
          disabled={loadingCols}
          title="Refresh"
          aria-label="Reload collections"
        >
          <RefreshCw className={cn(loadingCols && "animate-spin")} />
        </Button>
      }
    >
      {colsError && (
        <ErrorState title="The lists could not be read" message={colsError} onRetry={() => void loadCollections()} />
      )}

      {!activeCol ? (
        colsError ? null : loadingCols ? (
          <LoadingState label="lists" />
        ) : (
          <EmptyState
            title="No lists yet"
            description="A few come with agezt when it starts, and your agents make new ones when they have something to keep track of."
          />
        )
      ) : (
        <div className="grid gap-block md:grid-cols-[13rem_minmax(0,1fr)] md:gap-section">
          <aside aria-label="Collections" className="min-w-0">
            <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 py-1 md:flex-col md:overflow-visible">
              {cols.map((c) => {
                const on = active === c.name;
                return (
                  <li key={c.name} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => open(c.name)}
                      aria-current={on ? "true" : undefined}
                      className={cn(
                        "flex w-full items-center justify-between gap-inline rounded-lg px-inline py-field-gap text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring",
                        on ? "bg-surface-inset font-medium text-ink-primary" : "text-ink-secondary hover:bg-surface-sunken",
                      )}
                    >
                      <span className="max-w-40 truncate">{c.title || c.name}</span>
                      <span className="text-xs font-normal tabular-nums text-ink-muted">{c.count ?? 0}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <div className="flex min-w-0 flex-col gap-block">
            <div className="flex flex-wrap items-start justify-between gap-inline">
              <div className="min-w-0">
                <h2 className="break-words text-xl font-semibold text-ink-primary">{activeCol.title || activeCol.name}</h2>
                <p className="mt-1 text-sm text-ink-muted">
                  {[activeCol.desc, !activeCol.builtin && "Made by an agent."].filter(Boolean).join(" ")}
                </p>
              </div>
              <Button variant="primary" onClick={() => setEditing("new")}>
                <Plus className="size-4" /> Add
              </Button>
            </div>

            {(search !== "" || (records?.length ?? 0) > 0) && (
              <div className="flex flex-wrap items-center gap-inline">
                <SearchInput
                  label={`Search ${activeCol.title || activeCol.name}`}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {agentOptions.length > 1 && (
                  <FilterChips
                    ariaLabel="Filter records by agent"
                    items={[
                      { id: "", label: "From anyone" },
                      ...agentOptions.map((a) => ({ id: a, label: capital(whoName(a, names)) })),
                    ]}
                    value={agentFilter}
                    onChange={setAgentFilter}
                  />
                )}
              </div>
            )}

            {recsError && (
              <ErrorState
                title="The records could not be read"
                message={recsError}
                onRetry={() => void loadRecords(activeCol.name, search)}
              />
            )}
            {records === null ? (
              loadingRecs && <LoadingState label="records" />
            ) : records.length === 0 ? (
              recsError ? null : search.trim() ? (
                <p className="text-sm text-ink-muted">Nothing here matches “{search.trim()}”.</p>
              ) : (
                <EmptyState
                  title="Nothing in this list yet"
                  description="Add the first one yourself, or ask an agent in Chat to keep track of it for you."
                  action={<Button onClick={() => setEditing("new")}>Add the first one</Button>}
                />
              )
            ) : visibleRecords.length === 0 ? (
              <p className="text-sm text-ink-muted">
                Nothing here is from {whoName(agentFilter, names)}.{" "}
                <button
                  type="button"
                  onClick={() => setAgentFilter("")}
                  className="font-medium text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  Show everything
                </button>
              </p>
            ) : (
              <>
                {activeCol.view === "expense" ? (
                  <ExpenseView {...view} />
                ) : activeCol.view === "tasks" ? (
                  <TasksView {...view} onToggle={(r) => void saveRecord({ done: !truthy(r.fields?.done) }, r.id)} />
                ) : activeCol.view === "calendar" ? (
                  <CalendarView {...view} />
                ) : activeCol.view === "habits" ? (
                  <HabitsView {...view} />
                ) : activeCol.view === "notes" ? (
                  <NotesView {...view} />
                ) : activeCol.view === "bookmarks" ? (
                  <BookmarksView {...view} />
                ) : activeCol.view === "contacts" ? (
                  <ContactsView {...view} />
                ) : (
                  <PlainTable {...view} title={activeCol.title || activeCol.name} fields={fieldDefs} names={names} />
                )}
                {visibleRecords.length > win && (
                  <More
                    label={`Show ${Math.min(DATA_RECORD_WINDOW, visibleRecords.length - win)} more`}
                    onMore={() => setWin((w) => w + DATA_RECORD_WINDOW)}
                  />
                )}
              </>
            )}
          </div>
        </div>
      )}

      <DataRecordDialog
        open={editing !== null && activeCol !== null}
        collection={activeCol}
        record={editing && editing !== "new" ? editing : null}
        attribution={editing && editing !== "new" ? dataRecordAttribution(editing, (a) => whoName(a, names)) : ""}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
        onSave={(fields, id) => void saveRecord(fields, id)}
      />
    </Page>
  );
}

interface ViewProps {
  records: DataRecord[];
  /** How many of them to draw; sums and headings count them all. */
  limit: number;
  onEdit: (r: DataRecord) => void;
  onDelete: (r: DataRecord) => void;
}

function RowActions({ r, onEdit, onDelete }: { r: DataRecord } & Pick<ViewProps, "onEdit" | "onDelete">) {
  const name = dataRecordName(r);
  return (
    <span className="-my-1 flex shrink-0 items-center">
      <Button variant="ghost" size="icon" onClick={() => onEdit(r)} title="Change" aria-label={`Change ${name}`}>
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="hover:text-status-bad"
        onClick={() => onDelete(r)}
        title="Delete"
        aria-label={`Delete ${name}`}
      >
        <Trash2 />
      </Button>
    </span>
  );
}

const LIST = "divide-y divide-line-subtle";
const ROW = "flex items-start gap-inline py-inline text-sm";
const CARD = "flex min-w-0 flex-col gap-field-gap rounded-xl border border-line-subtle bg-surface-raised p-block";

/** Room for each kind of value, in rem; a wide list scrolls inside its own frame. */
const WIDTH: Record<string, number> = { number: 4.5, money: 6.5, bool: 5, date: 5.5, note: 11, tags: 10 };
const widthOf = (f: FieldDef) => WIDTH[f.type ?? ""] ?? 8;

/** The buttons stay in reach while the rest of a wide row scrolls under them. */
const PINNED = "sticky right-0 bg-surface-canvas";

function PlainTable({
  records,
  limit,
  onEdit,
  onDelete,
  title,
  fields,
  names,
}: ViewProps & { title: string; fields: FieldDef[]; names: AgentNames }) {
  const signed = records.some((r) => r.updated_by || r.created_by);
  const isNumber = (f: FieldDef) => f.type === "number" || f.type === "money";
  return (
    <Table caption={`Records in ${title}`}>
      <colgroup>
        {fields.map((f) => (
          <col key={f.name} style={{ width: `${widthOf(f)}rem` }} />
        ))}
        {signed && <col style={{ width: "10rem" }} />}
        <col style={{ width: "6rem" }} />
      </colgroup>
      <TableHead>
        <TableHeaderRow>
          {fields.map((f) => (
            <TableHeaderCell key={f.name} align={isNumber(f) ? "right" : "left"}>
              {f.label || f.name}
            </TableHeaderCell>
          ))}
          {signed && <TableHeaderCell>From</TableHeaderCell>}
          <TableHeaderCell className={PINNED}>
            <span className="sr-only">Actions</span>
          </TableHeaderCell>
        </TableHeaderRow>
      </TableHead>
      <TableBody>
        {records.slice(0, limit).map((r) => (
          <TableRow key={r.id}>
            {fields.map((f, i) => {
              const value = f.type === "date" ? fmtDay(r.fields?.[f.name]) : fmtCell(r.fields?.[f.name]);
              return (
                <TableCell key={f.name} align={isNumber(f) ? "right" : "left"} className={cn("align-top", i === 0 && "font-medium")}>
                  <span className={cn("line-clamp-3 break-words", isNumber(f) && "tabular-nums")} title={value}>
                    {value}
                  </span>
                </TableCell>
              );
            })}
            {signed && (
              <TableCell className="align-top">
                <span title={dataRecordAttribution(r, (a) => whoName(a, names))}>
                  <Who actor={r.updated_by || r.created_by} names={names} />
                </span>
              </TableCell>
            )}
            <TableCell align="right" className={cn("align-top", PINNED)}>
              <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function ExpenseView({ records, limit, onEdit, onDelete }: ViewProps) {
  const { total, thisMonth, categories, recent } = expenseSummary(records, new Date());
  return (
    <div className="flex flex-col gap-section">
      <StatGrid>
        <StatTile label="This month" value={fmtMoney(thisMonth)} />
        <StatTile label="In total" value={fmtMoney(total)} />
      </StatGrid>
      <Bars
        title="Where it went"
        entries={categories.slice(0, 8).map((c) => ({
          key: c.category,
          label: capital(c.category),
          count: c.amount,
          shown: fmtMoney(c.amount),
        }))}
      />
      <Section title="Newest first">
        <ul className={LIST}>
          {recent.slice(0, limit).map((r) => (
            <li key={r.id} className={ROW}>
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium text-ink-primary">{str(r.fields?.item) || "No description"}</p>
                <p className="text-xs text-ink-muted">
                  {[fmtDay(r.fields?.date), str(r.fields?.category)].filter(Boolean).join(", ")}
                </p>
              </div>
              <span className="shrink-0 tabular-nums text-ink-primary">{fmtMoney(num(r.fields?.amount))}</span>
              <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function TasksView({ records, limit, onEdit, onDelete, onToggle }: ViewProps & { onToggle: (r: DataRecord) => void }) {
  const { pending, done } = tasksSplit(records);
  const [shownPending, shownDone] = windowSplit(pending, done, limit);

  const row = (r: DataRecord) => {
    const isDone = truthy(r.fields?.done);
    const title = str(r.fields?.title) || "No title";
    const priority = str(r.fields?.priority);
    const urgent = !isDone && /^(high|urgent|critical)$/i.test(priority);
    return (
      <li key={r.id} className={ROW}>
        <button
          type="button"
          onClick={() => onToggle(r)}
          title={isDone ? "Not done after all" : "Done"}
          aria-label={isDone ? `Mark ${title} not done` : `Mark ${title} done`}
          className="shrink-0 rounded-full text-ink-muted outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          {isDone ? <CheckCircle2 className="size-5 text-status-good" /> : <Circle className="size-5" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className={cn("break-words font-medium text-ink-primary", isDone && "font-normal text-ink-muted line-through")}>{title}</p>
          <p className="text-xs text-ink-muted">
            {[str(r.fields?.due) && `due ${fmtDay(r.fields?.due)}`, priority && !urgent && `${priority} priority`]
              .filter(Boolean)
              .join(", ")}
          </p>
        </div>
        {urgent && <Badge tone="warn">{capital(priority)}</Badge>}
        <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-section">
      <Section title="To do" aside={pending.length}>
        {pending.length === 0 ? (
          <p className="text-sm text-ink-muted">Everything is done.</p>
        ) : (
          <ul className={LIST}>{shownPending.map(row)}</ul>
        )}
      </Section>
      {done.length > 0 && (
        <Section title="Done" aside={done.length}>
          <ul className={LIST}>{shownDone.map(row)}</ul>
        </Section>
      )}
    </div>
  );
}

function CalendarView({ records, limit, onEdit, onDelete }: ViewProps) {
  const { upcoming, past } = calendarAgenda(records, new Date());
  const [shownUpcoming, shownPast] = windowSplit(upcoming, past, limit);
  const row = (r: DataRecord) => (
    <li key={r.id} className={ROW}>
      <span className="w-20 shrink-0 text-ink-secondary">{fmtDay(r.fields?.date) || "No date"}</span>
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium text-ink-primary">{str(r.fields?.title) || "No title"}</p>
        <p className="text-xs text-ink-muted">{[str(r.fields?.time), str(r.fields?.location)].filter(Boolean).join(", ")}</p>
      </div>
      <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
    </li>
  );
  return (
    <div className="flex flex-col gap-section">
      <Section title="Coming up" aside={upcoming.length}>
        {upcoming.length === 0 ? (
          <p className="text-sm text-ink-muted">Nothing is planned.</p>
        ) : (
          <ul className={LIST}>{shownUpcoming.map(row)}</ul>
        )}
      </Section>
      {past.length > 0 && (
        <Section title="Past" aside={past.length}>
          <ul className={LIST}>{shownPast.map(row)}</ul>
        </Section>
      )}
    </div>
  );
}

function HabitsView({ records, limit, onEdit, onDelete }: ViewProps) {
  return (
    <ul className="grid gap-field-gap sm:grid-cols-2 lg:grid-cols-3">
      {habitRows(records)
        .slice(0, limit)
        .map((r) => {
          const streak = num(r.fields?.streak);
          return (
            <li key={r.id} className={CARD}>
              <div className="flex items-start justify-between gap-field-gap">
                <p className="min-w-0 break-words font-medium text-ink-primary">{str(r.fields?.name) || "No name"}</p>
                <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
              </div>
              <p className="text-sm text-ink-secondary">
                <span className="font-display text-xl font-semibold tabular-nums text-ink-primary">{streak}</span>{" "}
                {streak === 1 ? "day" : "days"} in a row
              </p>
              <p className="text-xs text-ink-muted">
                {[str(r.fields?.cadence), str(r.fields?.last) && `last on ${fmtDay(r.fields?.last)}`].filter(Boolean).join(", ")}
              </p>
            </li>
          );
        })}
    </ul>
  );
}

function NotesView({ records, limit, onEdit, onDelete }: ViewProps) {
  return (
    <ul className="grid gap-field-gap sm:grid-cols-2">
      {records.slice(0, limit).map((r) => (
        <li key={r.id} className={CARD}>
          <div className="flex items-start justify-between gap-field-gap">
            <p className="min-w-0 break-words font-medium text-ink-primary">{str(r.fields?.title) || "Untitled"}</p>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </div>
          {str(r.fields?.body) && (
            <p className="line-clamp-6 whitespace-pre-wrap break-words text-sm text-ink-secondary">{str(r.fields?.body)}</p>
          )}
          <Tags value={r.fields?.tags} />
        </li>
      ))}
    </ul>
  );
}

function Tags({ value }: { value: unknown }) {
  const tags = tagList(value);
  if (tags.length === 0) return null;
  return (
    <div className="mt-auto flex flex-wrap gap-1 pt-1">
      {tags.map((t) => (
        <Badge key={t}>{t}</Badge>
      ))}
    </div>
  );
}

function BookmarksView({ records, limit, onEdit, onDelete }: ViewProps) {
  return (
    <ul className={LIST}>
      {records.slice(0, limit).map((r) => {
        const url = str(r.fields?.url);
        // A stored address can be anything, also "javascript:…"; only one that merely
        // opens a page becomes a link.
        const href = safeHref(url);
        const title = str(r.fields?.title) || url || "No title";
        return (
          <li key={r.id} className={ROW}>
            <div className="min-w-0 flex-1">
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="break-words font-medium text-ink-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  {title}
                </a>
              ) : (
                <p className="break-words font-medium text-ink-primary">{title}</p>
              )}
              {url && (
                <p className="truncate text-xs text-ink-muted" title={href ? url : "This address cannot be opened safely"}>
                  {url}
                </p>
              )}
              <Tags value={r.fields?.tags} />
            </div>
            <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
          </li>
        );
      })}
    </ul>
  );
}

function ContactsView({ records, limit, onEdit, onDelete }: ViewProps) {
  return (
    <ul className={LIST}>
      {contactRows(records)
        .slice(0, limit)
        .map((r) => {
          const email = str(r.fields?.email);
          const phone = str(r.fields?.phone);
          return (
            <li key={r.id} className={ROW}>
              <div className="grid min-w-0 flex-1 gap-x-block gap-y-1 sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="break-words font-medium text-ink-primary">{str(r.fields?.name) || "No name"}</p>
                  <p className="break-words text-xs text-ink-muted">{str(r.fields?.company)}</p>
                </div>
                <div className="min-w-0 text-ink-secondary">
                  {email && (
                    <a
                      href={`mailto:${email}`}
                      className="block break-all underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
                    >
                      {email}
                    </a>
                  )}
                  {phone && <p className="tabular-nums">{phone}</p>}
                </div>
              </div>
              <RowActions r={r} onEdit={onEdit} onDelete={onDelete} />
            </li>
          );
        })}
    </ul>
  );
}
