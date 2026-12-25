// The filters the Live Stream and the Timeline share: which part of a run, which words,
// which run.
import * as React from "react";
import { Pause, Play, X } from "lucide-react";
import { cn } from "@/app/utils";
import type { AgentEvent } from "@/app/events";
import { Button } from "@/components/ui/v2/button";
import { SearchInput } from "@/components/ui/v2/search";
import { LANES, laneCounts, laneOf, shortRunId, summarize, type Lane } from "./kinds";

export interface EventFilters {
  /** The lanes that are on. None means every lane. */
  lanes: Lane[];
  query: string;
  /** The one run that is read, or null for all of them. */
  correlation: string | null;
}

export const NO_FILTERS: EventFilters = { lanes: [], query: "", correlation: null };

/** Whether an event survives the filters. The words are looked for in the summary too,
 *  so what only the payload says is found. */
export function matchesFilters(e: AgentEvent, filters: EventFilters): boolean {
  if (filters.correlation && (e.correlation_id || "") !== filters.correlation) return false;
  if (filters.lanes.length > 0 && !filters.lanes.includes(laneOf(e))) return false;
  const q = filters.query.trim().toLowerCase();
  if (!q) return true;
  return [e.kind, e.subject, e.actor, e.correlation_id, summarize(e)].join(" ").toLowerCase().includes(q);
}

export function filterEvents(events: AgentEvent[], filters: EventFilters): AgentEvent[] {
  return events.filter((e) => matchesFilters(e, filters));
}

export function useEventFilters(initial?: Partial<EventFilters>) {
  const [filters, setFilters] = React.useState<EventFilters>({ ...NO_FILTERS, ...initial });

  const toggleLane = React.useCallback((lane: Lane) => {
    setFilters((prev) => ({
      ...prev,
      lanes: prev.lanes.includes(lane) ? prev.lanes.filter((l) => l !== lane) : [...prev.lanes, lane],
    }));
  }, []);
  const setQuery = React.useCallback((query: string) => setFilters((prev) => ({ ...prev, query })), []);
  const focusRun = React.useCallback(
    (correlation: string | null) => setFilters((prev) => ({ ...prev, correlation })),
    [],
  );
  const clear = React.useCallback(() => setFilters(NO_FILTERS), []);

  return { filters, setFilters, toggleLane, setQuery, focusRun, clear };
}

/** The counts are of all events, not of the filtered ones: a chip that counted only what
 *  its own filter left would never change. */
export function FilterBar({
  filters,
  events,
  onToggleLane,
  onQuery,
  onFocusRun,
  onClear,
  paused,
  onTogglePause,
}: {
  filters: EventFilters;
  events: AgentEvent[];
  onToggleLane: (lane: Lane) => void;
  onQuery: (query: string) => void;
  onFocusRun: (correlation: string | null) => void;
  onClear: () => void;
  paused?: boolean;
  onTogglePause?: () => void;
}) {
  const counts = laneCounts(events);
  const narrowed = filters.lanes.length > 0 || filters.query.trim() !== "" || filters.correlation !== null;
  return (
    <div className="flex flex-wrap items-center gap-field-gap">
      <SearchInput label="Search the event stream" value={filters.query} onChange={(e) => onQuery(e.target.value)} />
      <div role="group" aria-label="Filter by phase" className="flex flex-wrap items-center gap-field-gap">
        {LANES.map((lane) => {
          const on = filters.lanes.includes(lane.id);
          return (
            <button
              key={lane.id}
              type="button"
              aria-pressed={on}
              title={lane.hint}
              onClick={() => onToggleLane(lane.id)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-inline text-sm transition-colors",
                "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                on ? "bg-ink-primary font-medium text-ink-inverted" : "bg-surface-inset text-ink-secondary hover:text-ink-primary",
              )}
            >
              {lane.label}
              <span className="tabular-nums opacity-70">{counts[lane.id]}</span>
            </button>
          );
        })}
      </div>
      {filters.correlation && (
        <Button size="sm" onClick={() => onFocusRun(null)} title={`Stop showing only run ${filters.correlation}`}>
          Only run {shortRunId(filters.correlation)}
          <X className="size-3.5" />
        </Button>
      )}
      {narrowed && (
        <Button size="sm" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      )}
      {onTogglePause && (
        <Button size="sm" onClick={onTogglePause} aria-pressed={paused} title={paused ? "Show new events again" : "Hold the list still while you read"}>
          {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          {paused ? "Go on" : "Pause"}
        </Button>
      )}
    </div>
  );
}
