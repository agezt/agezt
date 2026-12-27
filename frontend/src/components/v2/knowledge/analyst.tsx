// Analyst: the journal, everything the daemon wrote down, newest first.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Field } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/v2/select";
import { journalRows } from "@/components/v2/knowledge/journal-rows";
import {
  JOURNAL_LIMIT,
  boundedCount,
  journalActors,
  journalFilter,
  journalKinds,
  type JournalEvent,
} from "@/lib/knowledge";
import { Bars } from "./bars";
import { JournalList } from "./journal-list";
import { Who, useAgentNames } from "./who";
import { actorSlug, count, kindWords } from "./words";

/** How many kinds the ranking names; the list above it offers all of them. */
const TOP_KINDS = 8;

export function AnalystV2() {
  const names = useAgentNames();
  const [events, setEvents] = React.useState<JournalEvent[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [filterKind, setFilterKind] = React.useState("all");
  const [filterText, setFilterText] = React.useState("");
  const [limit, setLimit] = React.useState<number>(JOURNAL_LIMIT.initial);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setEvents(journalRows(await getJSON("/api/journal", { limit: String(limit) })));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [limit]);

  React.useEffect(() => {
    void refresh();
    // Read on arrival and on request only: a number being typed must not ask the
    // daemon at every digit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const all = React.useMemo(() => events ?? [], [events]);
  const kinds = React.useMemo(() => journalKinds(all), [all]);
  const actors = React.useMemo(() => journalActors(all.map((e) => ({ ...e, actor: actorSlug(e.actor) }))), [all]);
  const filtered = React.useMemo(() => journalFilter(all, filterKind, filterText), [all, filterKind, filterText]);

  return (
    <Page
      title="Analyst"
      description="Everything that happened here, newest first."
      className="gap-section"
      actions={
        <Button
          variant="ghost"
          size="icon"
          onClick={() => void refresh()}
          disabled={loading}
          title="Refresh"
          aria-label={loading ? "Refreshing…" : "Refresh"}
        >
          <RefreshCw className={cn(loading && "animate-spin")} />
        </Button>
      }
    >
      {error && <ErrorState title="The journal could not be read" message={error} onRetry={() => void refresh()} />}

      {!events ? (
        !error && <LoadingState label="journal" />
      ) : all.length === 0 ? (
        !error && (
          <EmptyState
            title="Nothing has happened yet"
            description="Every piece of work, every decision and every problem is written down here as it happens."
          />
        )
      ) : (
        <div className="grid gap-section lg:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="flex min-w-0 flex-col gap-block">
            <div className="flex flex-wrap gap-field-gap">
              <SearchInput
                label="Search the journal"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                className="sm:min-w-56 sm:w-auto sm:flex-1"
              />
              <Select value={filterKind} onValueChange={setFilterKind}>
                <SelectTrigger aria-label="What happened" className="w-full sm:w-60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Everything</SelectItem>
                  {kinds.map(([k, n]) => (
                    <SelectItem key={k} value={k}>
                      {`${kindWords(k)} (${n})`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {filtered.length === 0 ? (
              <p className="text-sm text-ink-muted">
                Nothing matches in the newest {count(all.length, "entry", "entries")}.
              </p>
            ) : (
              <JournalList label="Journal" events={filtered} names={names} />
            )}
          </div>

          <aside aria-label="In numbers" className="flex min-w-0 flex-col gap-section">
            <Bars
              title="What happens most"
              entries={kinds.slice(0, TOP_KINDS).map(([k, n]) => ({ key: k, label: kindWords(k), count: n }))}
            />
            <Bars
              title="Who does most"
              entries={actors.map(([a, n]) => ({ key: a, label: <Who actor={a} names={names} />, count: n }))}
            />
            <Disclosure summary={`From the newest ${count(all.length, "entry", "entries")}`}>
              <div className="flex items-end gap-field-gap px-field-gap pb-field-gap">
                <Field id="analyst-limit" label="Entries to read" className="flex-1">
                  <Input
                    type="number"
                    min={JOURNAL_LIMIT.min}
                    max={JOURNAL_LIMIT.max}
                    value={limit}
                    onChange={(e) => setLimit(boundedCount(e.target.value, limit, JOURNAL_LIMIT.min, JOURNAL_LIMIT.max))}
                  />
                </Field>
                <Button onClick={() => void refresh()} disabled={loading}>
                  Read again
                </Button>
              </div>
            </Disclosure>
          </aside>
        </div>
      )}
    </Page>
  );
}
