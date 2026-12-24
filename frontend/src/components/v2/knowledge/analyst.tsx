// V2 Analyst — the second Thinking Partner.
//
// WHY THIS EXISTS
//
// Analyst is the read-only view of the journal: the immutable event log the
// daemon emits for every policy decision, provider fallback, run lifecycle and
// so on. It answers "what is the shape of what is happening?" — the top event
// kinds, the actors that emit them, and the entries themselves.
//
// The legacy page already read `/api/journal` and filtered it, but it was
// built from the legacy vocabulary — a hand-styled native `<table>`, a native
// `<select>`, the legacy `Button` and a red error div that left the table
// underneath pretending the journal was empty. This is the same contract on
// the V2 layer:
//
//   - the controls sit in one panel: the pattern field, a Radix `Select` for
//     the kind (the last native select in Knowledge is gone from the V2
//     surface, and the legacy page keeps its own), the limit field and the
//     Refresh button;
//   - a failed read is an `ErrorState` with a retry, not a banner over an
//     empty table;
//   - the first load is the shared `LoadingState`, and the table is the one
//     V2 `Table` with a caption and real column headers;
//   - the kind pill's colour is the shared `journalKindTone` NAME, so the
//     legacy pill maps the same tone to its own classes and the two cannot
//     disagree about what `task.failed` looks like;
//   - the two distributions and the row filter come from `lib/knowledge.ts`
//     (R2), which the legacy page reads too.
import * as React from "react";
import { BarChart3, ChevronRight, Clock, Filter, Layers } from "lucide-react";
import { getJSON } from "@/app/api";
import { fmtAgo, fmtTime } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { Field } from "@/components/ui/v2/field";
import { ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/v2/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { journalRows } from "@/components/v2/knowledge/journal-rows";
import {
  JOURNAL_LIMIT,
  boundedCount,
  journalActors,
  journalFilter,
  journalKindTone,
  journalKinds,
  type JournalEvent,
} from "@/lib/knowledge";

export function AnalystV2() {
  const [events, setEvents] = React.useState<JournalEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [filterKind, setFilterKind] = React.useState("all");
  const [filterText, setFilterText] = React.useState("");
  const [limit, setLimit] = React.useState<number>(JOURNAL_LIMIT.initial);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await getJSON("/api/journal", {
        limit: String(limit),
      });
      setEvents(journalRows(r));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [limit]);

  React.useEffect(() => {
    void refresh();
    // The journal is read on mount and on demand — changing the limit does not
    // silently re-query the daemon behind the operator's back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const kinds = React.useMemo(() => journalKinds(events), [events]);
  const actors = React.useMemo(() => journalActors(events), [events]);
  const filtered = React.useMemo(
    () => journalFilter(events, filterKind, filterText),
    [events, filterKind, filterText],
  );

  return (
    <Page
      icon={BarChart3}
      title="Analyst"
      description="Browse the journal. Filter by event kind or pattern, then drill into individual entries."
      width="wide"
      actions={<Badge tone="accent">Thinking partner</Badge>}
    >
      <div className="flex flex-col gap-block px-gutter pb-section">
        <section className="rounded-control border border-line-subtle bg-surface-raised p-section">
          <div className="flex flex-wrap items-end gap-block">
            <Field
              id="analyst-pattern"
              label={
                <span className="inline-flex items-center gap-1">
                  <Filter className="size-3" /> Pattern
                </span>
              }
              className="min-w-[180px] flex-1"
            >
              <input
                id="analyst-pattern"
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="search kind, actor, subject, correlation_id…"
                className="h-control w-full rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
              />
            </Field>

            <Field
              id="analyst-kind"
              label={
                <span className="inline-flex items-center gap-1">
                  <Layers className="size-3" /> Kind
                </span>
              }
            >
              <KindSelect value={filterKind} onValueChange={setFilterKind}>
                <SelectItem value="all">All kinds</SelectItem>
                {kinds.map(([k]) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </KindSelect>
            </Field>

            <Field
              id="analyst-limit"
              label={
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" /> Limit
                </span>
              }
            >
              <input
                id="analyst-limit"
                type="number"
                min={JOURNAL_LIMIT.min}
                max={JOURNAL_LIMIT.max}
                value={limit}
                onChange={(e) =>
                  setLimit(
                    boundedCount(e.target.value, limit, JOURNAL_LIMIT.min, JOURNAL_LIMIT.max),
                  )
                }
                className="h-control w-28 rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
              />
            </Field>

            <Button onClick={() => void refresh()} disabled={loading}>
              {loading ? "Refreshing…" : "Refresh"}
            </Button>
          </div>
        </section>

        {error ? (
          <ErrorState
            title="The journal could not be read"
            message={error}
            onRetry={() => void refresh()}
          />
        ) : loading && events.length === 0 ? (
          <LoadingState label="journal" />
        ) : (
          <div className="grid gap-block lg:grid-cols-[260px_1fr]">
            <aside className="flex flex-col gap-block">
              <Distribution title="Event kinds" entries={kinds} />
              <Distribution title="Top actors" entries={actors} />
            </aside>

            <section className="overflow-auto rounded-control border border-line-subtle bg-surface-raised">
              <Table caption="Journal events matching the current filter">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell className="w-20">When</TableHeaderCell>
                    <TableHeaderCell className="w-40">Kind</TableHeaderCell>
                    <TableHeaderCell className="w-28">Actor</TableHeaderCell>
                    <TableHeaderCell className="w-28">Subject</TableHeaderCell>
                    <TableHeaderCell>Note</TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {filtered.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-section text-center text-sm text-ink-muted">
                        No events match the filter.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filtered.map((e, i) => (
                      <TableRow key={i}>
                        <TableCell mono className="whitespace-nowrap">
                          {fmtAgo(e.ts)}
                        </TableCell>
                        <TableCell>
                          <Badge tone={journalKindTone(e.kind)}>{e.kind || "—"}</Badge>
                        </TableCell>
                        <TableCell className="truncate text-xs text-ink-primary">
                          <span title={e.actor}>{e.actor || "—"}</span>
                        </TableCell>
                        <TableCell className="truncate text-xs text-ink-primary">
                          <span title={e.subject || e.correlation_id}>
                            {e.subject || e.correlation_id || "—"}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-ink-secondary">
                          <span className="line-clamp-2 break-words" title={e.note}>
                            {e.note || "—"}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </section>
          </div>
        )}
      </div>
    </Page>
  );
}

/**
 * The Radix Select the `Field` can wire to.
 *
 * `Field` passes its ids by cloning its child; Radix's `Select` root does not
 * take an id, so the trigger is the control that carries it, exactly as the
 * schedule form's `FieldSelect` does.
 */
function KindSelect({
  value,
  onValueChange,
  children,
  id,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  "aria-required": required,
}: {
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        className="w-44"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}

/** One counted distribution — the top event kinds or the top actors. */
function Distribution({
  title,
  entries,
}: {
  title: string;
  entries: [string, number][];
}) {
  const max = entries.reduce((m, [, n]) => Math.max(m, n), 1);
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
      <h2 className="text-sm font-semibold text-ink-primary">{title}</h2>
      {entries.length === 0 ? (
        <p className="mt-field-gap text-xs text-ink-muted">No data yet.</p>
      ) : (
        <ul className="mt-field-gap flex flex-col gap-field-gap">
          {entries.map(([label, count]) => (
            <li key={label} className="flex items-center gap-field-gap text-xs">
              <span className="w-24 shrink-0 truncate text-ink-secondary" title={label}>
                {label}
              </span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                <span
                  className="block h-full rounded-full bg-accent"
                  style={{ width: `${Math.max(8, (count / max) * 100)}%` }}
                />
              </span>
              <span className="w-8 shrink-0 text-right text-[10px] text-ink-muted">{count}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-field-gap inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
        <ChevronRight className="size-3" /> {fmtTime(Date.now())} snapshot
      </p>
    </section>
  );
}
