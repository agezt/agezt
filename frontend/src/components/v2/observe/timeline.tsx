// The Timeline: what happened, one story for each run, the latest first.
//
// The browser only keeps the events it received itself, so the page also reads the end of
// the journal: without it, a console opened just now would say that nothing ever happened.
// Asking for the whole story of one run reads that run's own events, however old.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON } from "@/app/api";
import type { RunsListResponseRunsItem } from "@/app/api/types.generated";
import { useEvents, type AgentEvent } from "@/app/events";
import { cn } from "@/app/utils";
import { Face } from "@/components/Face";
import { Badge, Button, ButtonLink } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { humanizeIntent } from "@/lib/intent";
import { RUN_EVENTS_LIMIT, mergeEvents } from "@/lib/rundetail";
import { FilterBar, filterEvents, useEventFilters } from "./filters";
import { groupByRun, type RunGroup } from "./groups";
import { useAgents, useNow, type Agents } from "./people";
import { usePolled } from "./poll";
import { Steps } from "./steps";
import { runIdOf } from "./kinds";
import { inOrder, plainly, runBadge, stepOf, tell, type Step } from "./story";
import { moment, plural, took } from "./words";

const RUNS_MS = 15_000;
/** How far back the page reads by itself. */
const TAIL = "1000";
/** The steps of a story that show before it is asked for. */
const GLIMPSE = 5;
const STORIES = 20;
/** The daemon's own events: the heartbeat alone adds one a minute. */
const LOOSE = 50;

/** What the run list says about a run. */
type RunLabel = Pick<RunsListResponseRunsItem, "intent" | "status" | "agent" | "duration_ms">;

export function TimelineV2() {
  const { events } = useEvents();
  const { filters, toggleLane, setQuery, focusRun, clear } = useEventFilters();
  const agents = useAgents();
  const now = useNow();
  const [room, setRoom] = React.useState(STORIES);

  const runs = usePolled("runs", () => getJSON("/api/runs", { limit: "100" }), RUNS_MS);
  const labels = React.useMemo(
    () =>
      new Map<string, RunLabel>(
        (runs.data?.runs ?? []).map((r) => [r.correlation_id, r]),
      ),
    [runs.data],
  );

  const [tail, setTail] = React.useState<AgentEvent[] | null>(null);
  const [tailError, setTailError] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);
  React.useEffect(() => {
    let stopped = false;
    getJSON("/api/journal", { limit: TAIL })
      .then((d) => {
        if (stopped) return;
        setTail(d.events ?? []);
        setTailError(null);
      })
      .catch((e: Error) => !stopped && setTailError(e.message));
    return () => {
      stopped = true;
    };
  }, [nonce]);

  const focused = filters.correlation;
  const [arc, setArc] = React.useState<AgentEvent[] | null>(null);
  const [arcError, setArcError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setArc(null);
    setArcError(null);
    if (!focused) return;
    let stopped = false;
    getJSON("/api/journal", { correlation_id: focused, limit: RUN_EVENTS_LIMIT })
      .then((d) => !stopped && setArc(d.events ?? []))
      .catch((e: Error) => !stopped && setArcError(e.message));
    return () => {
      stopped = true;
    };
  }, [focused]);

  const all = React.useMemo(() => mergeEvents(arc ?? [], mergeEvents(events, tail ?? [])), [arc, events, tail]);
  const shown = React.useMemo(() => filterEvents(all, filters), [all, filters]);
  const groups = React.useMemo(() => groupByRun(shown).reverse(), [shown]);
  // Every look of the heartbeat has an ID too, and nothing to tell. Those are not stories.
  const told = React.useMemo(() => new Set(all.filter((e) => tell(e)).map(runIdOf)), [all]);
  const isStory = (g: RunGroup) => !!g.runId && (g.runId === focused || labels.has(g.runId) || told.has(g.runId));
  const stories = groups.filter(isStory);
  const loose = inOrder(groups.filter((g) => !isStory(g)).flatMap((g) => g.events));
  // A person who filters looks for certain events, so then every one of them is told.
  const searching = filters.lanes.length > 0 || filters.query.trim() !== "";
  const loading = !tail && !tailError;

  return (
    <Page
      title="Timeline"
      description="What happened, one story for each run."
      actions={
        <Button size="icon" variant="ghost" onClick={() => setNonce((n) => n + 1)} title="Refresh" aria-label="Refresh">
          <RefreshCw />
        </Button>
      }
    >
      <FilterBar
        filters={filters}
        events={all}
        onToggleLane={toggleLane}
        onQuery={setQuery}
        onFocusRun={focusRun}
        onClear={clear}
      />

      {arcError && (
        <p role="alert" className="rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
          The whole story of this run could not be read ({arcError}). Below is only the part that was already here.
        </p>
      )}
      {tailError && all.length > 0 && (
        <p role="alert" className="rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
          What happened earlier could not be read ({tailError}). Below is only what happened since you opened the console.
        </p>
      )}

      {groups.length === 0 ? (
        loading ? (
          <LoadingState label="what happened" />
        ) : all.length > 0 ? (
          <EmptyState
            title="Nothing matches"
            description="Things happened, but none that fit the filters."
            action={<Button onClick={clear}>Clear the filters</Button>}
          />
        ) : tailError ? (
          <ErrorState title="What happened could not be read" message={tailError} onRetry={() => setNonce((n) => n + 1)} />
        ) : (
          <EmptyState
            title="Nothing has happened yet"
            description="Every run becomes a story here: why it began, what it did and how it ended."
            action={
              <ButtonLink href="#chat" variant="secondary">
                Ask for something
              </ButtonLink>
            }
          />
        )
      ) : (
        <>
          <ul className="flex flex-col gap-section pt-field-gap" aria-label="Stories">
            {stories.slice(0, room).map((g) => (
              <Story
                key={g.runId}
                group={g}
                label={labels.get(g.runId)}
                agents={agents}
                now={now}
                whole={focused === g.runId}
                every={searching}
                onWhole={() => focusRun(g.runId)}
              />
            ))}
          </ul>
          {stories.length > room && (
            <Button className="self-start" onClick={() => setRoom((n) => n + STORIES)}>
              Show older stories
            </Button>
          )}
          {!focused && stories.length <= room && (
            <p className="text-sm text-ink-muted">
              What is older is among{" "}
              <a href="#runs" className="font-medium text-accent hover:underline">
                all runs
              </a>
              .
            </p>
          )}
          {loose.length > 0 && (
            <Disclosure summary={`Not part of any run (${plural(loose.length, "event")})`}>
              <Steps
                className="max-w-prose px-field-gap pt-field-gap"
                steps={loose
                  .slice(-LOOSE)
                  .reverse()
                  .map((e, i) => stepOf(e, i, plainly(e)))}
              />
              {loose.length > LOOSE && (
                <p className="px-field-gap pt-row-gap text-sm text-ink-muted">These are the latest {LOOSE}.</p>
              )}
            </Disclosure>
          )}
        </>
      )}
    </Page>
  );
}

function Story({
  group: g,
  label,
  agents,
  now,
  whole,
  every,
  onWhole,
}: {
  group: RunGroup;
  label?: RunLabel;
  agents: Agents;
  now: number;
  whole: boolean;
  every: boolean;
  onWhole: () => void;
}) {
  const steps: Step[] = g.events.flatMap((e, i) => {
    const said = tell(e) ?? (every ? plainly(e) : null);
    return said ? [stepOf(e, i, said)] : [];
  });
  const kinds = new Set(g.events.map((e) => e.kind));
  // The run list may not reach this far back; then the events say how it stands.
  const status = label?.status || (kinds.has("task.failed") ? "failed" : kinds.has("task.abandoned") ? "abandoned" : "");
  const intent = label?.intent || String(g.events.find((e) => e.kind === "task.received")?.payload?.intent ?? "");
  const badge = runBadge(status);
  const visible = whole ? steps : steps.slice(-GLIMPSE);
  const slug = label?.agent ?? "";
  return (
    <li className="flex items-start gap-inline">
      <Face slug={slug || "agezt"} mood={status === "running" ? "working" : badge?.tone === "bad" ? "trouble" : "idle"} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-inline">
          <h2 className="min-w-0 text-base font-semibold">
            <a href={`#runs/${encodeURIComponent(g.runId)}`} title="Open the run" className="line-clamp-2 break-words text-ink-primary hover:underline">
              {humanizeIntent(intent) || "A run without a description"}
            </a>
          </h2>
          {badge && <Badge tone={badge.tone}>{badge.word}</Badge>}
        </div>
        <p className="text-sm text-ink-muted">
          {label ? `${agents.name(slug)}, ` : ""}
          {moment(g.startedAt, now)}
          {label && label.duration_ms > 0 ? `, took ${took(label.duration_ms)}` : ""}
        </p>
        <Steps steps={visible} className={cn("mt-row-gap max-w-prose", visible.length === 0 && "hidden")} />
        {!whole && (
          <Button size="sm" variant="ghost" onClick={onWhole} className="-ml-row-gap mt-field-gap">
            {steps.length > visible.length ? `Read the whole story, ${plural(steps.length - visible.length, "earlier step")}` : "Read the whole story"}
          </Button>
        )}
      </div>
    </li>
  );
}
