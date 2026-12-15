// V2-3e-7h — the Activity panel, the sixth and LAST panel, moved up out of
// `features/agents/components/AgentActivity.tsx`.
//
// WHY THIS TAB MOVES WHOLE
//
// The Activity tab is the per-agent drill-in (M941): a summary band (the
// operational state, the live pulse, the run count, the spend and the last
// activity) over three views — the journal-derived activity timeline, the
// agent's own runs with inline run detail, and a live raw-log tail filtered
// from the SSE stream. It re-fetches on any event attributable to the agent.
//
// THE FEED IS BORROWED, NOT MOVED
//
// 7f left this slice a question: `activity` shares the Roster surface's live
// feed, so does the feed move or is it borrowed? The feed is an app context
// (`useEvents`), not a file, and the rules that read it already live in the
// shared layer (`lib/agentactivity.ts`, V2-3e-4). So nothing moves but the
// panel itself: it reads the same context the legacy file read.
//
// TWO CALLERS, ONE IMPLEMENTATION
//
// It was never a child of `agentdetail/`: M953 extracted it from the Roster
// page so the Roster inline drill-in and the Command Center share one copy.
// Both callers remain — the shell (`components/v2/fleet/agent-detail.tsx`,
// which now imports the panel directly) and the legacy Roster page, which
// imports this file from the V2 layer. R2 only forbids shared → feature, so a
// feature importing a shared component is the allowed direction.
//
// WHAT DID NOT COME UP
//
// `components/RunDetail.tsx` (`RunDetailLoader`) and `components/IncidentBadges.tsx`
// are root-shared components with other callers, so they keep their homes and
// this file imports them from there — the same division 7g made for
// `AgentRepair`.
//
// WHAT CHANGED
//
// The vocabulary. The legacy file borrowed `SkeletonList`, the legacy `Badge`
// + `statusVariant`, `ErrorText` and a hand-rolled strip of `<button>`s; here
// the states are the V2 `LoadingState`/`EmptyState`/`ErrorState`, a status is
// the V2 `Badge`, the three views are one Radix `ViewTabs` root (so the
// trigger and the panel are paired and an inactive view is not in the DOM),
// and a clickable row is a real `<button aria-expanded>` rather than a `<div>`
// with an `onClick`.
//
// WHAT DID NOT CHANGE
//
// The endpoints (`/api/agents/activity` with `{ ref, limit: "60" }` and
// `/api/runs`), every label and sentence, the 700 ms debounce, the summary
// rules (`lib/agentactivity.ts`) and the focus/inline semantics: a focused run
// stays in ONE top panel and is never duplicated inline.
import { useEffect, useMemo, useState } from "react";
import { Activity, ListTree, ScrollText } from "lucide-react";
import { getJSON } from "@/app/api";
import { fmtTime } from "@/app/utils";
import { money } from "@/app/format";
import { useEvents } from "@/app/events";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { ViewTabPanel, ViewTabs, type TabItem } from "@/components/ui/v2/tabs";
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

/**
 * The V2 badge tone for the fold's tone name.
 *
 * The activity rules (`lib/agentactivity.ts`) return a NAME — this map is the
 * panel's own vocabulary, the same division the Mind and Diagnostics panels
 * made for their tones. "muted" is the neutral badge; every other tone has a
 * V2 badge tone of the same name.
 */
function activityTone(tone: "accent" | "good" | "warn" | "muted"): BadgeTone {
  return tone === "muted" ? "neutral" : tone;
}

/**
 * The V2 badge tone for a run status.
 *
 * The legacy file asked `statusVariant` in the primitive layer; a V2 panel
 * may not import that layer, so the same four answers are spelled here.
 */
function runStatusTone(status?: string): BadgeTone {
  const s = (status || "").toLowerCase();
  if (s === "completed") return "good";
  if (s === "failed" || s === "abandoned") return "bad";
  if (s === "running") return "accent";
  return "neutral";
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

  // A count rides the strip only when it is a positive number: `undefined` is
  // "not loaded yet" and zero is "nothing to show", and neither is a reason to
  // open a view.
  const countBadge = (count: number | undefined) =>
    count !== undefined && count > 0 ? (
      <Badge tone="neutral" className="ml-0.5 px-1 py-0 font-mono">
        {count}
      </Badge>
    ) : undefined;

  const views: TabItem[] = [
    { id: "activity", label: "Activity", icon: Activity, badge: countBadge(items?.length) },
    { id: "runs", label: "Runs", icon: ListTree, badge: countBadge(runs?.length) },
    { id: "logs", label: "Logs", icon: ScrollText, badge: countBadge(logs.length) },
  ];

  return (
    <div className="flex flex-col gap-row-gap rounded-control border border-line-subtle bg-surface-sunken/40 p-inline">
      {/* summary band */}
      <div className="flex flex-wrap items-center gap-x-row-gap gap-y-field-gap text-[11px] text-ink-muted">
        <Badge tone={activityTone(operationalState.tone)} title={operationalState.detail}>
          {operationalState.value}
        </Badge>
        <Badge tone={activityTone(pulse.tone)} title={pulse.detail}>
          {pulse.value}
        </Badge>
        <span>
          <span className="font-mono text-ink-primary">{runCount}</span> runs
        </span>
        <span>
          <span className="font-mono text-ink-primary">{money(totalSpent)}</span> spent
        </span>
        <span>
          last active{" "}
          <span className="font-mono text-ink-secondary">
            {lastActive ? fmtTime(lastActive) : "—"}
          </span>
        </span>
        {(pulse.doctorEvents > 0 || pulse.delegations > 0 || pulse.mailboxEvents > 0) && (
          <span className="truncate" title={pulse.detail}>
            {pulse.detail}
          </span>
        )}
      </div>

      {err && (
        <ErrorState
          title="This agent's activity could not be read"
          message={err}
          onRetry={() => setBump((b) => b + 1)}
        />
      )}

      {focusedRun && (
        <div className="rounded-control border border-line-subtle bg-surface-raised p-inline">
          <div className="mb-field-gap flex items-center gap-row-gap text-xs uppercase tracking-normal text-ink-muted">
            <span>focused run</span>
            <span className="font-mono normal-case text-ink-secondary">{focusedRun}</span>
            <Button
              className="ml-auto"
              size="sm"
              variant="ghost"
              onClick={() => setFocusedRun(null)}
              title="Close focused run"
            >
              close
            </Button>
          </div>
          <RunDetailLoader correlationId={focusedRun} status="running" />
        </div>
      )}

      {/* tabs */}
      <ViewTabs
        value={tab}
        items={views}
        onValueChange={(id) => setTab(id as DrillTab)}
        label="Activity views"
      >
        <ViewTabPanel value="activity">
          {!items ? (
            <LoadingState label="activity" />
          ) : items.length === 0 ? (
            <EmptyState icon={Activity} title="no recorded activity yet" />
          ) : (
            <ul className="flex flex-col gap-field-gap">
              {items.map((a) => {
                const focused = !!a.correlation_id && focusedRun === a.correlation_id;
                const open = !!a.correlation_id && inlineRun === a.correlation_id && !focused;
                const body = (
                  <>
                    <span className="shrink-0 rounded-control bg-surface-inset px-field-gap py-0.5 font-mono text-xs text-accent">
                      {a.kind}
                    </span>
                    <span className="min-w-0 text-ink-secondary">{a.summary}</span>
                    {focused && <Badge tone="accent">focused</Badge>}
                    <span className="ml-auto shrink-0 font-mono text-xs text-ink-muted">
                      {fmtTime(a.ts_unix_ms)}
                    </span>
                  </>
                );
                return (
                  <li key={a.seq}>
                    {a.correlation_id ? (
                      <button
                        type="button"
                        aria-expanded={focused || open}
                        onClick={() => {
                          if (focused) {
                            setFocusedRun(null);
                            return;
                          }
                          setInlineRun(open ? null : (a.correlation_id ?? null));
                        }}
                        className="flex w-full items-start gap-row-gap rounded-control text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                      >
                        {body}
                      </button>
                    ) : (
                      <div className="flex items-start gap-row-gap rounded-control text-xs">
                        {body}
                      </div>
                    )}
                    {open && (
                      <div className="mt-field-gap pl-inline">
                        <RunDetailLoader correlationId={a.correlation_id} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </ViewTabPanel>

        <ViewTabPanel value="runs">
          {!runs ? (
            <LoadingState label="runs" />
          ) : runs.length === 0 ? (
            <EmptyState icon={ListTree} title="this agent has no runs yet" />
          ) : (
            <ul className="flex flex-col gap-field-gap">
              {runs.map((r, i) => {
                const focused = !!r.correlation_id && focusedRun === r.correlation_id;
                const open = inlineRun === r.correlation_id && !focused;
                const body = (
                  <>
                    <Badge tone={runStatusTone(r.status)}>{r.status || "?"}</Badge>
                    <span className="min-w-0 truncate text-ink-secondary">
                      {r.intent || r.correlation_id || "run"}
                    </span>
                    {focused && <Badge tone="accent">focused</Badge>}
                    <span className="ml-auto shrink-0 font-mono text-xs text-ink-muted">
                      {r.spent_mc ? money(r.spent_mc) + " · " : ""}
                      {fmtTime(r.started_unix_ms)}
                    </span>
                  </>
                );
                return (
                  <li key={r.correlation_id || i}>
                    {r.correlation_id ? (
                      <button
                        type="button"
                        aria-expanded={focused || open}
                        onClick={() => {
                          if (focused) {
                            setFocusedRun(null);
                            return;
                          }
                          setInlineRun(open ? null : (r.correlation_id ?? null));
                        }}
                        className="flex w-full items-center gap-row-gap rounded-control text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                      >
                        {body}
                      </button>
                    ) : (
                      <div className="flex items-center gap-row-gap rounded-control text-xs">
                        {body}
                      </div>
                    )}
                    {open && (
                      <div className="mt-field-gap pl-inline">
                        <RunDetailLoader correlationId={r.correlation_id} status={r.status} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </ViewTabPanel>

        <ViewTabPanel value="logs">
          {logs.length === 0 ? (
            <EmptyState icon={ScrollText} title="no live events from this agent yet" />
          ) : (
            <ul className="flex flex-col gap-field-gap">
              {logs.map((e, i) => (
                <li key={e.id || e.seq || i} className="flex items-start gap-row-gap text-xs">
                  <span className="shrink-0 rounded-control bg-surface-inset px-field-gap py-0.5 font-mono text-xs text-accent">
                    {e.kind}
                  </span>
                  {isIncidentFamilyEvent(e) && <IncidentBadges item={incidentBadgeItem(e)} mono />}
                  <span className="min-w-0 truncate text-ink-secondary">
                    {incidentEventSummary(e) || e.subject || ""}
                  </span>
                  <span className="ml-auto shrink-0 font-mono text-xs text-ink-muted">
                    {fmtTime(e.ts_unix_ms)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ViewTabPanel>
      </ViewTabs>
    </div>
  );
}
