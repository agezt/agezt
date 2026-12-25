// The Live Stream: every event this browser has received since it opened, newest first,
// with its payload. It is for finding out what is wrong when nobody knows yet, so it
// leaves nothing out; the Timeline tells the same events as stories.
import * as React from "react";
import { connectionState, useEvents, type AgentEvent } from "@/app/events";
import { cn, fmtTime } from "@/app/utils";
import { Badge, Button, ButtonLink } from "@/components/ui/v2/button";
import { JsonView } from "@/components/ui/v2/json";
import { EmptyState, Page } from "@/components/ui/v2/page";
import { DetailRow } from "@/components/ui/v2/rows";
import { FilterBar, filterEvents, useEventFilters } from "./filters";
import { shortRunId, toneOf } from "./kinds";
import { plainly } from "./story";

const rowKey = (e: AgentEvent, i: number) => (e.seq != null ? `s${e.seq}` : e.id ? `i${e.id}` : `r${i}`);

export function LiveStreamV2() {
  const { events, connected, lastEventAt } = useEvents();
  // State, not a ref: a ref filled by the effect would be one event behind.
  const [snapshot, setSnapshot] = React.useState<AgentEvent[]>([]);
  const [paused, setPaused] = React.useState(false);
  const [open, setOpen] = React.useState<string | null>(null);
  const { filters, toggleLane, setQuery, focusRun, clear } = useEventFilters();

  React.useEffect(() => {
    if (!paused) setSnapshot(events);
  }, [events, paused]);

  const shown = filterEvents(snapshot, filters);
  const link = connectionState({ connected, lastEventAt });

  return (
    <Page
      title="Live Stream"
      description="Every event since you opened the console, newest first."
      width="wide"
      actions={
        !connected ? (
          <Badge tone="bad" title={link.label}>
            Not connected
          </Badge>
        ) : paused ? (
          <Badge tone="warn">Paused</Badge>
        ) : undefined
      }
    >
      <FilterBar
        filters={filters}
        events={snapshot}
        onToggleLane={toggleLane}
        onQuery={setQuery}
        onFocusRun={focusRun}
        onClear={clear}
        paused={paused}
        onTogglePause={() => setPaused((v) => !v)}
      />

      {shown.length === 0 ? (
        snapshot.length === 0 ? (
          <EmptyState
            title="No events yet"
            description={
              connected
                ? "Everything that happens from now on appears here at once. What happened before is on the Timeline."
                : "The console is not connected, so nothing can arrive. It keeps trying."
            }
            action={
              <ButtonLink href="#timeline" variant="secondary">
                Open the Timeline
              </ButtonLink>
            }
          />
        ) : (
          <EmptyState
            title="Nothing matches"
            description="There are events, but none that fit the filters."
            action={<Button onClick={clear}>Clear the filters</Button>}
          />
        )
      ) : (
        <ul className="divide-y divide-line-subtle" aria-label="Events">
          {shown.map((e, i) => {
            const key = rowKey(e, i);
            const isOpen = open === key;
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : key)}
                  aria-expanded={isOpen}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-baseline gap-inline rounded-lg px-2 py-row-gap text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  <span className="w-16 shrink-0 text-xs tabular-nums text-ink-muted">{fmtTime(e.ts_unix_ms)}</span>
                  <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-inline">
                    <span className={cn("block min-w-0 flex-1 truncate text-sm", toneOf(e.kind) === "bad" ? "text-status-bad" : "text-ink-primary")}>
                      {plainly(e).text}
                    </span>
                    <code className="block truncate font-mono text-xs text-ink-muted sm:w-56">{e.kind || "?"}</code>
                  </span>
                </button>
                {isOpen && (
                  <div className="mb-inline grid gap-field-gap rounded-xl bg-surface-sunken p-inline sm:ml-[4.75rem]">
                    <DetailRow label="Event number" value={e.seq} />
                    <DetailRow label="From" value={e.actor} />
                    <DetailRow label="Subject" value={e.subject} />
                    <DetailRow label="Run ID" value={e.correlation_id} />
                    <JsonView data={e.payload} />
                    {e.correlation_id && (
                      <div className="flex flex-wrap gap-field-gap">
                        <Button size="sm" onClick={() => focusRun(e.correlation_id ?? null)}>
                          Show only run {shortRunId(e.correlation_id)}
                        </Button>
                        <ButtonLink size="sm" variant="secondary" href={`#runs/${encodeURIComponent(e.correlation_id)}`}>
                          Open the run
                        </ButtonLink>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
