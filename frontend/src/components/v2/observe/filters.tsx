// V2 Observe filters — the bar the Live Stream and the Timeline share.
//
// WHY THIS EXISTS
//
// Two surfaces read the same event stream and both need the same three
// controls: a MEANING filter (which lanes), a TEXT filter (which events) and
// a SCOPE filter (which run). The legacy Live Stream has its own version of
// all three, written against the legacy category list; the Timeline would
// have needed a fourth copy, written against the V2 lanes.
//
// So the filter state and the filter bar live here, ONCE. The two surfaces
// differ in what they do with the result: the Live Stream prints a flat list,
// the Timeline prints a story grouped by run. The selection is the same
// selection.
//
// The text filter reads the SUMMARY as well as the event's own fields. That
// is deliberate: the summary is assembled from the payload, so "approval" in
// a payload's `reason` finds the event — where the legacy filter, which only
// read kind/subject/actor/correlation, did not.
import * as React from "react";
import { Pause, Play, Search, X } from "lucide-react";
import { cn } from "@/app/utils";
import type { AgentEvent } from "@/app/events";
import { LANES, laneCounts, laneOf, shortRunId, summarize, type Lane } from "./kinds";

/** The three selections a reader can make over the event stream. */
export interface EventFilters {
  /** The lanes that are ON. An empty list means every lane. */
  lanes: Lane[];
  /** The free-text query. */
  query: string;
  /** The focused run (a correlation id), or null for the whole stream. */
  correlation: string | null;
}

export const NO_FILTERS: EventFilters = { lanes: [], query: "", correlation: null };

/** Whether an event survives the filters. */
export function matchesFilters(e: AgentEvent, filters: EventFilters): boolean {
  if (filters.correlation && (e.correlation_id || "") !== filters.correlation) return false;
  if (filters.lanes.length > 0 && !filters.lanes.includes(laneOf(e))) return false;
  const q = filters.query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    e.kind || "",
    e.subject || "",
    e.actor || "",
    e.correlation_id || "",
    summarize(e),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

/** The events that survive the filters, in the order they were given. */
export function filterEvents(events: AgentEvent[], filters: EventFilters): AgentEvent[] {
  return events.filter((e) => matchesFilters(e, filters));
}

/** Whether any filter is narrowing the stream. */
function hasActiveFilters(filters: EventFilters): boolean {
  return filters.lanes.length > 0 || filters.query.trim() !== "" || filters.correlation !== null;
}

/**
 * The filter state, as a hook.
 *
 * The state is ONE object so a surface can reset it in one call and so the
 * "filters are active" question has one answer.
 */
export function useEventFilters(initial?: Partial<EventFilters>) {
  const [filters, setFilters] = React.useState<EventFilters>({ ...NO_FILTERS, ...initial });

  const toggleLane = React.useCallback((lane: Lane) => {
    setFilters((prev) => ({
      ...prev,
      lanes: prev.lanes.includes(lane) ? prev.lanes.filter((l) => l !== lane) : [...prev.lanes, lane],
    }));
  }, []);

  const setQuery = React.useCallback((query: string) => {
    setFilters((prev) => ({ ...prev, query }));
  }, []);

  const focusRun = React.useCallback((correlation: string | null) => {
    setFilters((prev) => ({ ...prev, correlation }));
  }, []);

  const clear = React.useCallback(() => {
    setFilters(NO_FILTERS);
  }, []);

  return { filters, setFilters, toggleLane, setQuery, focusRun, clear };
}

/**
 * The filter bar.
 *
 * The lane chips are TOGGLES with `aria-pressed` — a set of independent
 * switches, not a listbox and not a radio group. The counts come from the
 * WHOLE stream, not from the filtered view: a chip that counted only what
 * survived its own filter would read zero while it was switched on.
 */
export function FilterBar({
  filters,
  events,
  onToggleLane,
  onQuery,
  onFocusRun,
  onClear,
  paused,
  onTogglePause,
  className,
}: {
  filters: EventFilters;
  /** The events the counts are computed over — the whole stream. */
  events: AgentEvent[];
  onToggleLane: (lane: Lane) => void;
  onQuery: (query: string) => void;
  onFocusRun: (correlation: string | null) => void;
  onClear: () => void;
  paused?: boolean;
  onTogglePause?: () => void;
  className?: string;
}) {
  const counts = laneCounts(events);
  const inputId = "observe-filter-query";

  return (
    <div className={cn("flex flex-wrap items-center gap-field-gap", className)}>
      <div
        role="group"
        aria-label="Filter by phase"
        className="flex flex-wrap items-center gap-field-gap"
      >
        {LANES.map((lane) => {
          const on = filters.lanes.includes(lane.id);
          const count = counts[lane.id];
          return (
            <button
              key={lane.id}
              type="button"
              aria-pressed={on}
              title={lane.hint}
              onClick={() => onToggleLane(lane.id)}
              className={cn(
                "inline-flex h-7 items-center gap-field-gap rounded-control border px-row-gap text-xs transition-colors",
                "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                on
                  ? "border-accent bg-accent/10 font-semibold text-accent"
                  : "border-line-default text-ink-muted hover:border-line-control hover:text-ink-primary",
              )}
            >
              {lane.label}
              <span className="tabular-nums opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="relative min-w-[12rem] flex-1">
        <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
        <label htmlFor={inputId} className="sr-only">
          Search the event stream
        </label>
        <input
          id={inputId}
          type="search"
          value={filters.query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="search kind, subject, actor, summary…"
          className={cn(
            "h-7 w-full rounded-control border border-line-default bg-surface-raised pl-7 pr-2 text-xs text-ink-primary",
            "outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring",
          )}
        />
      </div>

      {filters.correlation && (
        <button
          type="button"
          onClick={() => onFocusRun(null)}
          className={cn(
            "inline-flex h-7 items-center gap-field-gap rounded-control border border-accent/40 bg-accent/10 px-row-gap text-xs text-accent",
            "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
          )}
          title={`Stop focusing on run ${filters.correlation}`}
        >
          <span className="font-mono">run {shortRunId(filters.correlation)}</span>
          <X className="size-3" />
        </button>
      )}

      {hasActiveFilters(filters) && (
        <button
          type="button"
          onClick={onClear}
          className={cn(
            "inline-flex h-7 items-center rounded-control px-row-gap text-xs text-ink-muted",
            "outline-none hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring",
          )}
        >
          Clear
        </button>
      )}

      {onTogglePause && (
        <button
          type="button"
          onClick={onTogglePause}
          aria-pressed={paused}
          className={cn(
            "inline-flex h-7 items-center gap-field-gap rounded-control border px-row-gap text-xs transition-colors",
            "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
            paused
              ? "border-status-warn/50 bg-status-warn/10 text-status-warn"
              : "border-line-default text-ink-muted hover:border-line-control hover:text-ink-primary",
          )}
          title={paused ? "Resume the live stream" : "Freeze the stream where it is"}
        >
          {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          {paused ? "Paused" : "Pause"}
        </button>
      )}
    </div>
  );
}
