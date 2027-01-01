// What an agent did: its story from the journal, its runs, and the live events. It reads
// again shortly after any event that belongs to this agent. A run opened from elsewhere is
// shown once, at the top, and never a second time inside a list.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { getJSON } from "@/app/api";
import { cn, fmtDateTime, fmtWhen } from "@/app/utils";
import { money } from "@/app/format";
import { useEvents } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { ViewTabPanel, ViewTabs, type TabItem } from "@/components/ui/v2/tabs";
import { count, plain, whenPast } from "@/components/v2/fleet/words";
import { RunDetailLoader } from "@/components/RunDetail";
import { IncidentBadges } from "@/components/IncidentBadges";
import {
  agentActivityEventMatches,
  agentActivityOperationalState,
  agentActivityPulse,
  agentRunCorrelations,
  filterAgentLogEvents,
} from "@/lib/agentactivity";
import {
  incidentBadgeItem,
  incidentEventSummary,
  isIncidentFamilyEvent,
} from "@/lib/incidentevents";
import type {
  AgentActivityResponseActivityItem,
  RunsListResponseRunsItem,
} from "@/app/api/types.generated";

type ActivityItem = {
  seq: AgentActivityResponseActivityItem["seq"];
  kind: AgentActivityResponseActivityItem["kind"];
  ts_unix_ms?: AgentActivityResponseActivityItem["ts_unix_ms"];
  correlation_id?: AgentActivityResponseActivityItem["correlation_id"];
  summary: AgentActivityResponseActivityItem["summary"];
};

// RunLite is the subset of /api/runs we need to list an agent's own runs and
// derive its spend/last-active summary. Mirrors ApiRun in Agents.tsx.
interface RunLite {
  correlation_id?: RunsListResponseRunsItem["correlation_id"];
  status?: RunsListResponseRunsItem["status"];
  model?: RunsListResponseRunsItem["model"];
  spent_mc?: RunsListResponseRunsItem["spent_mc"];
  iters?: RunsListResponseRunsItem["iters"];
  intent?: RunsListResponseRunsItem["intent"];
  agent?: RunsListResponseRunsItem["agent"];
  started_unix_ms?: RunsListResponseRunsItem["started_unix_ms"];
}

type DrillTab = "activity" | "runs" | "logs";

function runStatusBadge(status?: string): { label: string; tone: BadgeTone } | null {
  const s = (status || "").toLowerCase();
  if (s === "completed") return null;
  if (s === "failed" || s === "abandoned") return { label: plain(s), tone: "bad" };
  if (s === "running") return { label: "Running", tone: "accent" };
  return { label: plain(s) || "Not known", tone: "neutral" };
}

/** One line of a list. It opens the run behind it, when there is one. */
function Line({ open, onToggle, children }: { open: boolean; onToggle?: () => void; children: ReactNode }) {
  const cls = "-mx-2 flex w-[calc(100%+1rem)] items-start gap-inline rounded-lg px-2 py-field-gap text-left text-sm";
  if (!onToggle) return <div className={cls}>{children}</div>;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={cn(cls, "outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring")}
    >
      {children}
    </button>
  );
}

function When({ ms }: { ms?: number }) {
  return (
    <time className="shrink-0 text-xs text-ink-muted" title={fmtDateTime(ms)}>
      {fmtWhen(ms)}
    </time>
  );
}

export function AgentActivityPanel({
  slug,
  initialOpenRun,
  initialTab = "activity",
}: {
  slug: string;
  initialOpenRun?: string;
  initialTab?: DrillTab;
}) {
  const { events, subscribe } = useEvents();
  const [tab, setTab] = useState<DrillTab>(initialTab);
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [runs, setRuns] = useState<RunLite[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [focusedRun, setFocusedRun] = useState<string | null>(initialOpenRun || null);
  const [inlineRun, setInlineRun] = useState<string | null>(null);
  const [bump, setBump] = useState(0);

  useEffect(() => {
    if (!initialOpenRun) return;
    setFocusedRun(initialOpenRun);
    setInlineRun(null);
    setTab(initialTab);
  }, [initialOpenRun, initialTab]);

  // Re-load the digested timeline + run list whenever the agent changes or a
  // fresh event for this agent lands (debounced via the bump counter below).
  useEffect(() => {
    let alive = true;
    setErr(null);
    Promise.all([
      getJSON("/api/agents/activity", { ref: slug, limit: "60" }),
      getJSON("/api/runs"),
    ])
      .then(([a, r]) => {
        if (!alive) return;
        setItems(a.activity || []);
        setRuns((r.runs || []).filter((x) => x.agent === slug));
      })
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [slug, bump]);
  useCaughtUp(() => setBump((b) => b + 1));
  const runCorrs = useMemo(() => agentRunCorrelations(runs), [runs]);

  // Live: any event attributable to this agent (direct actor, one of its run
  // correlations, or a targeted doctor/roster event) triggers a debounced
  // refetch so the timeline/runs track it without a manual reload.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe((e) => {
      if (!agentActivityEventMatches(e, slug, runCorrs)) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => setBump((b) => b + 1), 700);
    });
    return () => {
      if (t) clearTimeout(t);
      off();
    };
  }, [slug, subscribe, runCorrs]);

  // Live raw-log tail: the rolling SSE buffer filtered to this agent. No fetch —
  // it updates as events arrive.
  const logs = filterAgentLogEvents(events, slug, runCorrs);
  const pulse = agentActivityPulse(runs, logs);
  const operationalState = agentActivityOperationalState(pulse);

  const runCount = runs?.length ?? 0;
  const totalSpent = (runs || []).reduce((s, r) => s + (r.spent_mc || 0), 0);
  const lastActive = items && items.length > 0 ? items[0].ts_unix_ms : undefined;

  // Not loaded and empty both carry no number: neither is a reason to look.
  const countBadge = (n: number | undefined) =>
    n ? <span className="text-xs tabular-nums text-ink-muted">{n}</span> : undefined;

  const views: TabItem[] = [
    { id: "activity", label: "Activity", badge: countBadge(items?.length) },
    { id: "runs", label: "Runs", badge: countBadge(runs?.length) },
    { id: "logs", label: "Logs", badge: countBadge(logs.length) },
  ];

  const toggle = (corr: string | undefined, focused: boolean, open: boolean) =>
    corr
      ? () => {
          if (focused) setFocusedRun(null);
          else setInlineRun(open ? null : corr);
        }
      : undefined;

  return (
    <div className="flex flex-col gap-block">
      {(runs || !err) && <p className="text-sm text-ink-secondary" title={pulse.detail}>
        {plain(operationalState.value)}, {pulse.value}. {runs ? `${count(runCount, "run")}, ${money(totalSpent)} spent.` : ""}{" "}
        {lastActive ? `Last active ${whenPast(lastActive)}.` : ""}{" "}
        {pulse.doctorEvents > 0 || pulse.delegations > 0 || pulse.mailboxEvents > 0 ? `${plain(pulse.detail)}.` : ""}
      </p>}

      {err && (
        <ErrorState
          title="This agent's activity could not be read"
          message={err}
          onRetry={() => setBump((b) => b + 1)}
        />
      )}

      {focusedRun && (
        <section aria-label="The run you opened" className="rounded-xl border border-line-subtle bg-surface-raised p-block">
          <div className="mb-inline flex items-center justify-between gap-inline">
            <p className="min-w-0 truncate text-sm font-medium text-ink-primary">
              {runs?.find((r) => r.correlation_id === focusedRun)?.intent || "The run you opened"}
            </p>
            <Button size="sm" variant="ghost" onClick={() => setFocusedRun(null)} aria-label="Close focused run">
              Close
            </Button>
          </div>
          <RunDetailLoader correlationId={focusedRun} status="running" />
        </section>
      )}

      <ViewTabs value={tab} items={views} onValueChange={(id) => setTab(id as DrillTab)} label="Activity views">
        <ViewTabPanel value="activity" className="pt-inline">
          {!items ? (
            err ? null : <LoadingState label="activity" />
          ) : items.length === 0 ? (
            <EmptyState title="Nothing yet" description="What this agent does shows up here, newest first." />
          ) : (
            <ul className="divide-y divide-line-subtle">
              {items.map((a) => {
                const focused = !!a.correlation_id && focusedRun === a.correlation_id;
                const open = !!a.correlation_id && inlineRun === a.correlation_id && !focused;
                return (
                  <li key={a.seq}>
                    <Line open={focused || open} onToggle={toggle(a.correlation_id, focused, open)}>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-ink-primary" title={a.kind}>
                          {a.summary || a.kind}
                        </span>
                      </span>
                      {focused && <Badge tone="accent">Open above</Badge>}
                      <When ms={a.ts_unix_ms} />
                    </Line>
                    {open && <RunDetailLoader correlationId={a.correlation_id} />}
                  </li>
                );
              })}
            </ul>
          )}
        </ViewTabPanel>

        <ViewTabPanel value="runs" className="pt-inline">
          {!runs ? (
            err ? null : <LoadingState label="runs" />
          ) : runs.length === 0 ? (
            <EmptyState title="No runs yet" description="Every time this agent wakes, that run is listed here." />
          ) : (
            <ul className="divide-y divide-line-subtle">
              {runs.map((r, i) => {
                const focused = !!r.correlation_id && focusedRun === r.correlation_id;
                const open = !!r.correlation_id && inlineRun === r.correlation_id && !focused;
                const badge = runStatusBadge(r.status);
                return (
                  <li key={r.correlation_id || i}>
                    <Line open={focused || open} onToggle={toggle(r.correlation_id, focused, open)}>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-ink-primary">{r.intent || r.correlation_id || "Untitled run"}</span>
                        {!!r.spent_mc && <span className="block text-xs text-ink-muted">{money(r.spent_mc)}</span>}
                      </span>
                      {focused && <Badge tone="accent">Open above</Badge>}
                      {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
                      <When ms={r.started_unix_ms} />
                    </Line>
                    {open && <RunDetailLoader correlationId={r.correlation_id} status={r.status} />}
                  </li>
                );
              })}
            </ul>
          )}
        </ViewTabPanel>

        <ViewTabPanel value="logs" className="pt-inline">
          {logs.length === 0 ? (
            <EmptyState title="No live events yet" description="The raw events of this agent stream in here while it works." />
          ) : (
            <ul className="divide-y divide-line-subtle">
              {logs.map((e, i) => (
                <li key={e.id || e.seq || i}>
                  <Line open={false}>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-ink-primary">{incidentEventSummary(e) || e.subject || e.kind}</span>
                      {(incidentEventSummary(e) || e.subject) && <span className="block font-mono text-xs text-ink-muted">{e.kind}</span>}
                    </span>
                    {isIncidentFamilyEvent(e) && <IncidentBadges item={incidentBadgeItem(e)} />}
                    <When ms={e.ts_unix_ms} />
                  </Line>
                </li>
              ))}
            </ul>
          )}
        </ViewTabPanel>
      </ViewTabs>
    </div>
  );
}
