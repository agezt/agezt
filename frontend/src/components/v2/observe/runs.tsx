// V2 Runs — the history, as a table you can read.
//
// WHY THIS EXISTS
//
// The legacy Runs view was a LIST OF EXPANDABLE ROWS: every row carried a
// chevron, and clicking it opened the entire run detail — the phase timeline,
// the tool calls, the steer controls, the rollback drawer — IN PLACE, under
// the row.
//
// That shape has three costs:
//
//   1. **The list stops being a list.** A row that grows to 800 pixels means
//      the operator has lost their place in the history. There is no "back to
//      the list" — the only way out is to collapse it again, and the collapse
//      chevron is now 800 pixels above.
//   2. **Only one run is inspectable at a time.** To compare two runs — "the
//      one that failed and the one that worked" — the operator must open one,
//      read it, collapse it, scroll, open the other, and hold the first in
//      their head.
//   3. **The detail has no address.** The legacy detail was a row state, not a
//      page: it could not be bookmarked, shared, or linked from the Timeline.
//
// The V2 Runs view is a TABLE with a separate DETAIL PAGE:
//
//   - the table is a table — one row per run, with the columns an operator
//     scans (status, intent, phase, duration, when);
//   - clicking a row navigates to `#runs/<correlation_id>`, a PERMANENT
//     address for that run (see `lib/runnav.ts`);
//   - the detail is its own surface, so the list is still a list behind it.
//
// WHAT THE TABLE SHOWS
//
// The columns are the ones the legacy row already had, and they are the ones
// an operator actually scans: the STATUS (as a word, not a colour), the
// INTENT (humanized — see `lib/intent.ts`), the LIVE PHASE for a run that is
// still going, the DURATION and WHEN it started. The row also carries the
// action that ends a run (Stop), because a run that is stuck is the one thing
// an operator wants to act on from the list.
//
// THE COUNTS
//
// The bucket counts (All / Running / Completed / Failed) are computed over the
// rows the pager has loaded, and they are printed on the FILTER chips rather
// than as a second row of tiles — the legacy page printed the same four
// numbers twice (once as tab counts, once as a metric row it had already
// deleted for that reason).
import * as React from "react";
import { CircleDot, CircleStop, ListTree, RefreshCw, Search } from "lucide-react";
import { postAction } from "@/app/api";
import { useEvents } from "@/app/events";
import { useCursorPager } from "@/app/cursor-pager";
import { cn, fmtTime } from "@/app/utils";
import { humanizeIntent } from "@/lib/intent";
import { buildLiveRunContexts } from "@/lib/liveruncontext";
import { useUI } from "@/components/ui/feedback";
import { Page, EmptyState, LoadingState } from "@/components/ui/v2/page";
import { Button, Badge, type BadgeTone } from "@/components/ui/v2/button";
import type { RunsListResponseRunsItem } from "@/app/api/types.generated";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";

/** How many runs a page holds. The legacy pager used 50; so does this one. */
const RUN_PAGE_SIZE = 50;

/**
 * The run row, as the daemon's list answers it.
 *
 * The row is a NARROWING of the daemon's own run row
 * (`RunsListResponseRunsItem`) — the seven fields this table prints, taken
 * from the generated catalog — not a hand-written copy of them. A renamed
 * daemon field is then a compile error here, instead of a column that silently
 * goes blank: the browser's view type is a narrower window on the daemon's
 * row, never a second contract.
 */
type RunRow = Pick<
  RunsListResponseRunsItem,
  "correlation_id" | "status" | "intent" | "duration_ms" | "started_unix_ms" | "phase" | "tool"
>;

/** The four buckets a run can be in. */
type Bucket = "all" | "running" | "completed" | "failed";

/** The status word, and the tone it reads as. */
function statusTone(status: string): BadgeTone {
  switch ((status || "").toLowerCase()) {
    case "running":
      return "accent";
    case "completed":
      return "good";
    case "failed":
    case "abandoned":
      return "bad";
    default:
      return "neutral";
  }
}

/** Which bucket a status belongs to. */
function bucketOf(status: string): Bucket {
  switch ((status || "").toLowerCase()) {
    case "running":
      return "running";
    case "completed":
      return "completed";
    case "failed":
    case "abandoned":
      return "failed";
    default:
      return "all";
  }
}

/** The chips, in the order they read. */
const BUCKETS: { id: Bucket; label: string }[] = [
  { id: "all", label: "All" },
  { id: "running", label: "Running" },
  { id: "completed", label: "Completed" },
  { id: "failed", label: "Failed" },
];

export function RunsV2() {
  const { events, connected } = useEvents();
  const ui = useUI();
  const [bucket, setBucket] = React.useState<Bucket>("all");
  const [query, setQuery] = React.useState("");
  const [stopping, setStopping] = React.useState<string | null>(null);

  const { paged, error, loading, loadMore, loadingMore, moreError, hasMore, reload } =
    useCursorPager<RunRow>("/api/runs", "runs", "correlation_id", RUN_PAGE_SIZE);

  // The live phase of each run, folded from the event stream. A run that is
  // still going says what it is doing RIGHT NOW; the daemon's own `phase`
  // field is the fallback for a run whose events this browser never saw.
  const live = React.useMemo(() => buildLiveRunContexts(events), [events]);

  // The counts. They are computed over the LOADED rows, and they are printed
  // on the chips — so a chip that says "Running 2" is a statement about the
  // runs this browser has, not about every run the daemon ever ran.
  //
  // "All" is the TOTAL, not a fourth bucket: a run whose status the daemon
  // reports as something the console has no chip for still belongs in "All",
  // and a chip that counted only the unrecognised ones would read "All 0" on a
  // list that is plainly full.
  const counts = React.useMemo(() => {
    const c = { all: 0, running: 0, completed: 0, failed: 0 };
    for (const r of paged) c[bucketOf(r.status)]++;
    c.all = paged.length;
    return c;
  }, [paged]);

  // The visible rows: the bucket, then the text.
  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return paged.filter((r) => {
      if (bucket !== "all" && bucketOf(r.status) !== bucket) return false;
      if (!q) return true;
      return `${r.intent || ""} ${r.status || ""} ${r.correlation_id || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [paged, bucket, query]);

  // Stop a run from the list: the one action an operator wants from the list
  // rather than from the detail page. It ends real work, so it is confirmed.
  async function stop(run: RunRow) {
    if (!run.correlation_id || stopping) return;
    const ok = await ui.confirm({
      title: "Stop this run?",
      message: `“${humanizeIntent(run.intent) || run.correlation_id}” will be cancelled. Work already done is kept; the run ends now.`,
      confirmLabel: "Stop run",
      danger: true,
    });
    if (!ok) return;
    setStopping(run.correlation_id);
    try {
      await postAction("/api/cancel_run", { correlation: run.correlation_id });
      ui.toast("Run cancelled", "success");
      reload();
    } catch (err) {
      ui.toast(`Couldn't stop the run: ${err}`, "error");
    } finally {
      setStopping(null);
    }
  }

  const searching = query.trim() !== "";

  return (
    <Page
      icon={ListTree}
      title="Runs"
      description="every run the daemon has executed — click one to read it"
      width="wide"
      actions={
        <>
          <span
            className={cn(
              "inline-flex items-center gap-field-gap rounded-control border px-row-gap py-field-gap text-xs",
              connected
                ? "border-status-good/40 text-status-good"
                : "border-line-default text-ink-muted",
            )}
            title={
              connected
                ? "Live event stream connected — runs update automatically"
                : "Stream disconnected — the list still refreshes on demand"
            }
          >
            <span className={cn("size-1.5 rounded-full bg-current", connected && "animate-pulse")} />
            {connected ? "live" : "offline"}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={reload}
            title="Refresh"
            aria-label="Refresh the run list"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-field-gap">
        <div role="group" aria-label="Filter by outcome" className="flex flex-wrap items-center gap-field-gap">
          {BUCKETS.map((b) => {
            const on = bucket === b.id;
            return (
              <button
                key={b.id}
                type="button"
                aria-pressed={on}
                onClick={() => setBucket(b.id)}
                className={cn(
                  "inline-flex h-7 items-center gap-field-gap rounded-control border px-row-gap text-xs transition-colors",
                  "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                  on
                    ? "border-accent bg-accent/10 font-semibold text-accent"
                    : "border-line-default text-ink-muted hover:border-line-control hover:text-ink-primary",
                )}
              >
                {b.label}
                <span className="tabular-nums opacity-70">{counts[b.id]}</span>
              </button>
            );
          })}
        </div>

        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
          <label htmlFor="v2-runs-query" className="sr-only">
            Search the run history
          </label>
          <input
            id="v2-runs-query"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="search intent, status or run id…"
            className={cn(
              "h-7 w-full rounded-control border border-line-default bg-surface-raised pl-7 pr-2 text-xs text-ink-primary",
              "outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring",
            )}
          />
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-control border border-status-bad/40 bg-status-bad/10 px-inline py-field-gap text-xs text-status-bad"
        >
          The run list could not be read: {error}
        </p>
      ) : loading && paged.length === 0 ? (
        <LoadingState label="Runs" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={ListTree}
          title={
            paged.length === 0
              ? "No runs yet"
              : searching
                ? "Nothing matches this search"
                : "No runs in this bucket"
          }
          description={
            paged.length === 0
              ? "Every run the daemon executes shows up here — start one from Chat or the CLI."
              : searching
                ? "The search reads the run's intent, its status and its run id."
                : "The other buckets hold runs — switch the filter to see them."
          }
        />
      ) : (
        <div className="overflow-hidden rounded-control border border-line-subtle bg-surface-raised">
          <Table caption="The runs the daemon has executed. Each row links to that run's own page.">
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell className="w-28">Status</TableHeaderCell>
                <TableHeaderCell>Intent</TableHeaderCell>
                <TableHeaderCell className="w-32">Phase</TableHeaderCell>
                <TableHeaderCell align="right" className="w-24">
                  Duration
                </TableHeaderCell>
                <TableHeaderCell align="right" className="w-24">
                  Started
                </TableHeaderCell>
                <TableHeaderCell align="right" className="w-16">
                  <span className="sr-only">Actions</span>
                </TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {shown.map((run) => {
                const ctx = live[run.correlation_id];
                const phase =
                  run.status === "running" ? (ctx?.phase ?? run.phase) : undefined;
                const tool = ctx?.tool ?? run.tool;
                return (
                  <TableRow key={run.correlation_id}>
                    <TableCell>
                      <Badge tone={statusTone(run.status)}>{run.status || "?"}</Badge>
                    </TableCell>
                    <TableCell>
                      <RunLink run={run} />
                    </TableCell>
                    <TableCell className="text-xs text-ink-muted">
                      {phase ? (
                        <span className="inline-flex items-center gap-field-gap">
                          <CircleDot className="size-3 shrink-0 animate-pulse text-accent" />
                          {tool ? `${phase} · ${tool}` : phase}
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell align="right" mono>
                      {run.duration_ms ? `${run.duration_ms}ms` : "—"}
                    </TableCell>
                    <TableCell align="right" mono className="text-ink-muted">
                      {run.started_unix_ms ? fmtTime(run.started_unix_ms) : "—"}
                    </TableCell>
                    <TableCell align="right">
                      {run.status === "running" && (
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={stopping === run.correlation_id}
                          onClick={() => void stop(run)}
                          title="Stop this run"
                          aria-label={`Stop this run: ${humanizeIntent(run.intent) || run.correlation_id}`}
                        >
                          <CircleStop className="size-3.5" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {hasMore && shown.length > 0 && (
        <div className="flex items-center justify-center gap-field-gap">
          <Button variant="secondary" size="sm" disabled={loadingMore} onClick={() => void loadMore()}>
            {loadingMore ? "Loading…" : "Load more runs"}
          </Button>
          {moreError && <span className="text-xs text-status-bad">{moreError}</span>}
        </div>
      )}
    </Page>
  );
}

/**
 * The link to a run's own page.
 *
 * It is a LINK, not a button: the run's page is an address (`#runs/<id>`), so
 * it can be copied, bookmarked and opened in a new tab. That is the whole
 * reason the detail is a page and not an expanded row.
 */
function RunLink({ run }: { run: RunRow }) {
  const label = humanizeIntent(run.intent) || run.correlation_id || "run";
  return (
    <a
      href={`#runs/${encodeURIComponent(run.correlation_id)}`}
      title={`Open this run — ${run.correlation_id}`}
      className={cn(
        "block truncate text-ink-primary underline-offset-2 hover:underline",
        "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
      )}
    >
      {label}
    </a>
  );
}
