// Runs: every piece of work, the latest first. A row links to the run's own page
// (`#runs/<id>`), so it can be copied and opened in a new tab.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { postAction } from "@/app/api";
import type { RunsListResponseRunsItem } from "@/app/api/types.generated";
import { useCursorPager } from "@/app/cursor-pager";
import { useEvents } from "@/app/events";
import { cn } from "@/app/utils";
import { Face } from "@/components/Face";
import { useUI } from "@/components/feedback";
import { Badge, Button, ButtonLink } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { humanizeIntent } from "@/lib/intent";
import { buildLiveRunContexts } from "@/lib/liveruncontext";
import { useAgents, useNow } from "./people";
import { runBadge } from "./story";
import { moment, sentence, took } from "./words";

const RUN_PAGE_SIZE = 50;

type RunRow = Pick<
  RunsListResponseRunsItem,
  "correlation_id" | "status" | "intent" | "duration_ms" | "started_unix_ms" | "phase" | "tool" | "agent" | "answer_preview" | "reason" | "error"
>;

type Bucket = "all" | "running" | "completed" | "failed";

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

const BUCKETS: { id: Bucket; label: string }[] = [
  { id: "all", label: "All" },
  { id: "running", label: "Running" },
  { id: "completed", label: "Done" },
  { id: "failed", label: "Failed" },
];

/** What a run is doing right now. */
function doing(phase?: string, tool?: string): string {
  switch (phase) {
    case undefined:
    case "":
      return "";
    case "using tool":
      return tool ? `Using ${tool}` : "Using a tool";
    case "observing tool":
      return tool ? `Reading what ${tool} answered` : "Reading an answer";
    default:
      return sentence(phase);
  }
}

export function RunsV2() {
  const { events, connected } = useEvents();
  const ui = useUI();
  const agents = useAgents();
  const now = useNow();
  const uid = React.useId();
  const [bucket, setBucket] = React.useState<Bucket>("all");
  const [query, setQuery] = React.useState("");
  const [stopping, setStopping] = React.useState<string | null>(null);

  const { paged, error, loading, loadMore, loadingMore, moreError, hasMore, reload } = useCursorPager<RunRow>(
    "/api/runs",
    "runs",
    "correlation_id",
    RUN_PAGE_SIZE,
  );

  // From the events, which are fresher; the daemon's own `phase` for a run whose events
  // this browser never saw.
  const live = React.useMemo(() => buildLiveRunContexts(events), [events]);

  // Counts of the loaded rows. "All" is their total: a run with a status that has no chip
  // still belongs there.
  const counts = React.useMemo(() => {
    const c = { all: 0, running: 0, completed: 0, failed: 0 };
    for (const r of paged) c[bucketOf(r.status)]++;
    c.all = paged.length;
    return c;
  }, [paged]);

  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return paged.filter((r) => {
      if (bucket !== "all" && bucketOf(r.status) !== bucket) return false;
      return !q || [r.intent, r.status, r.correlation_id, r.agent, agents.name(r.agent)].join(" ").toLowerCase().includes(q);
    });
  }, [paged, bucket, query, agents]);

  async function stop(run: RunRow) {
    if (!run.correlation_id || stopping) return;
    const ok = await ui.confirm({
      title: "Stop this run?",
      message: `“${humanizeIntent(run.intent) || run.correlation_id}” ends now. Work already done is kept.`,
      confirmLabel: "Stop run",
      danger: true,
    });
    if (!ok) return;
    setStopping(run.correlation_id);
    try {
      await postAction("/api/cancel_run", { correlation: run.correlation_id });
      ui.toast("Run stopped", "success");
      reload();
    } catch (err) {
      ui.toast(`The run could not be stopped: ${err}`, "error");
    } finally {
      setStopping(null);
    }
  }

  return (
    <Page
      title="Runs"
      description="Every piece of work, the latest first."
      actions={
        <>
          {!connected && (
            <Badge tone="warn" title="The console is not connected. The list changes only when you refresh it.">
              Not live
            </Badge>
          )}
          <Button size="icon" variant="ghost" onClick={reload} title="Refresh" aria-label="Refresh">
            <RefreshCw className={cn(loading && "animate-spin")} />
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-row-gap">
        <SearchInput label="Search the run history" value={query} onChange={(e) => setQuery(e.target.value)} />
        <FilterChips
          items={BUCKETS.map((b) => ({ ...b, count: counts[b.id] }))}
          value={bucket}
          onChange={setBucket}
          ariaLabel="Filter by outcome"
        />
      </div>

      {error && paged.length > 0 && (
        <p role="alert" className="rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
          The runs could not be read again ({error}). This is the list from the last time.
        </p>
      )}
      {error && paged.length === 0 ? (
        <ErrorState title="The runs could not be read" message={error} onRetry={reload} />
      ) : loading && paged.length === 0 ? (
        <LoadingState label="runs" />
      ) : paged.length === 0 ? (
        <EmptyState
          title="No runs yet"
          description="Everything your agents do shows up here, with the answer and the way to it."
          action={
            <ButtonLink href="#chat" variant="secondary">
              Ask for something
            </ButtonLink>
          }
        />
      ) : shown.length === 0 ? (
        <EmptyState
          title={query.trim() ? "Nothing matches this search" : "No runs of this kind"}
          description={
            hasMore
              ? "Only the runs that are loaded were looked through. Load more to look further back."
              : "The search looks at what was asked, the agent, the outcome and the run ID."
          }
          action={
            <Button
              onClick={() => {
                setQuery("");
                setBucket("all");
              }}
            >
              Show all runs
            </Button>
          }
        />
      ) : (
        <ul aria-label="Runs" className="divide-y divide-line-subtle">
          {shown.map((run) => {
            const running = run.status === "running";
            const ctx = live[run.correlation_id];
            const badge = runBadge(run.status);
            const title = humanizeIntent(run.intent) || "A run without a description";
            const said = running
              ? doing(ctx?.phase ?? run.phase, ctx?.tool ?? run.tool)
              : (badge?.tone === "bad" && (run.error || run.reason)) || run.answer_preview;
            return (
              <li key={run.correlation_id} className="flex items-start gap-inline">
                <a
                  href={`#runs/${encodeURIComponent(run.correlation_id)}`}
                  aria-labelledby={`${uid}-${run.correlation_id}`}
                  aria-describedby={`${uid}-${run.correlation_id}-more`}
                  className="-ml-2 flex min-w-0 flex-1 items-start gap-inline rounded-lg px-2 py-inline outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  <Face slug={run.agent || "agezt"} mood={running ? "working" : badge?.tone === "bad" ? "trouble" : "idle"} size={32} />
                  <span className="min-w-0 flex-1">
                    <span id={`${uid}-${run.correlation_id}`} className="line-clamp-2 break-words text-sm font-medium text-ink-primary">
                      {title}
                    </span>
                    {said && (
                      <span className={cn("line-clamp-2 break-words text-sm", running ? "text-accent" : "text-ink-muted")}>{said}</span>
                    )}
                    <span id={`${uid}-${run.correlation_id}-more`} className="block text-xs text-ink-muted">
                      {badge && <span className="sr-only">{badge.word}. </span>}
                      {agents.name(run.agent)}, {moment(run.started_unix_ms, now)}
                      {run.duration_ms && !running ? `, took ${took(run.duration_ms)}` : ""}
                    </span>
                  </span>
                  {badge && (
                    <span aria-hidden>
                      <Badge tone={badge.tone}>{badge.word}</Badge>
                    </span>
                  )}
                </a>
                {running && (
                  <Button
                    size="sm"
                    className="mt-row-gap"
                    disabled={stopping === run.correlation_id}
                    onClick={() => void stop(run)}
                    aria-label={`Stop this run: ${title}`}
                  >
                    Stop
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && (
        <div className="flex flex-wrap items-center gap-row-gap">
          <Button disabled={loadingMore} onClick={() => void loadMore()}>
            {loadingMore ? "Loading…" : "Load more runs"}
          </Button>
          {moreError && <span className="text-sm text-status-bad">{moreError}</span>}
        </div>
      )}
    </Page>
  );
}
