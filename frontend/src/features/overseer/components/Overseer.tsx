import { useMemo, useState, type ReactNode } from "react";
import {
  Eye,
  RefreshCw,
  Activity as ActivityIcon,
  Users,
  LifeBuoy,
  ArrowRight,
  CircleDot,
  Megaphone,
  CheckCircle2,
  XCircle,
  GitBranch,
  Scale,
  Radio,
  Stethoscope,
  Pause,
  Play,
  Archive,
  ArchiveRestore,
} from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { focusRun } from "@/lib/runfocus";
import { cn, fmtTime } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { ErrorText } from "@/components/JsonView";
import { SkeletonList } from "@/components/ui/skeleton";
import { useEvents } from "@/app/events";
import { buildLiveRunContexts } from "@/lib/liveruncontext";
import { AgentAvatar } from "@/components/AgentAvatar";
import { Page } from "@/components/ui/page";
import { Advanced } from "@/components/ui/disclosure";
import { useUI } from "@/components/ui/feedback";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { StatTile } from "@/components/ui/metric-widget";
import {
  oversightActiveRuns,
  oversightAgentState,
  oversightEventLine,
  oversightRecentEvents,
  oversightRetirable,
  oversightRetireConfirm,
  oversightRoster,
  oversightRunView,
  useOverseerReload,
  type OversightAgent,
  type OversightHelp,
  type OversightIcon,
  type OversightRun,
  type OversightTone,
} from "@/lib/oversight";

interface OverseerData {
  runs: OversightRun[];
  agents: OversightAgent[];
  help: OversightHelp[];
}

const EMPTY: OverseerData = { runs: [], agents: [], help: [] };

// FLEET_WINDOW is how many fleet rows render at once inside the Advanced
// disclosure. The /api/agents fetch is bounded at 200; the window keeps the
// disclosure from ballooning the DOM on a big roster — a Load-more footer
// grows it client-side. The roster counters up top stay computed over the
// FULL fetched set.
const FLEET_WINDOW = 60;

// The glyph each event family wears on THIS surface. The rule that says which
// family an event belongs to is `oversightEventLine`'s, in lib/oversight.ts.
const ICONS: Record<OversightIcon, ReactNode> = {
  "run-started": <CircleDot className="size-3.5" />,
  "run-completed": <CheckCircle2 className="size-3.5" />,
  "run-failed": <XCircle className="size-3.5" />,
  "run-continued": <ArrowRight className="size-3.5" />,
  subagent: <GitBranch className="size-3.5" />,
  council: <Scale className="size-3.5" />,
  help: <LifeBuoy className="size-3.5" />,
  board: <Megaphone className="size-3.5" />,
  retry: <RefreshCw className="size-3.5" />,
  incident: <Stethoscope className="size-3.5" />,
  event: <CircleDot className="size-3.5" />,
};

// How each severity paints on THIS surface, in the legacy flat vocabulary.
const TONE_CLASS: Record<OversightTone, string> = {
  neutral: "text-muted",
  accent: "text-accent",
  good: "text-emerald-400",
  warn: "text-amber-400",
  bad: "text-rose-400",
  info: "text-sky-400",
};

// Overseer is the supervisory dashboard — the "brain that watches" surface
// (M850/M862, live in M867). It folds three existing read routes into one screen
// — what is running now, who is on the roster, who has raised an unanswered call
// for help — and rides the live event stream so it updates as things happen.
// Supervisory quick actions are explicit and guarded; retirement shows its
// wake/delegation blast radius before changing durable agent state.
//
// The RULES this page draws live in `lib/oversight.ts`: which events are worth
// a refetch, what one event is called, how the roster adds up, and the words a
// retirement is confirmed with. The V2 surface (`components/v2/govern/
// oversight.tsx`) reads the same copy, so the two cannot drift.
export function Overseer() {
  const [data, setData] = useState<OverseerData>(EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [firstLoad, setFirstLoad] = useState(true);
  const { connected, events } = useEvents();

  const [busySet, setBusy] = useState<Set<string>>(new Set());
  const [fleetWin, setFleetWin] = useState(FLEET_WINDOW);
  const ui = useUI();

  async function toggleEnabled(ref: string, enabled: boolean) {
    setBusy((prev) => new Set(prev).add(ref));
    try {
      await postAction("/api/agents/enable", { ref, enabled: String(enabled) });
      await reload();
    } catch (e) {
      ui.toast(`Failed to ${enabled ? "resume" : "pause"} ${ref}: ${(e as Error).message}`);
    } finally {
      setBusy((prev) => { const next = new Set(prev); next.delete(ref); return next; });
    }
  }

  async function toggleRetired(ref: string, retired: boolean) {
    if (retired && !(await ui.confirm(oversightRetireConfirm(ref)))) {
      return;
    }
    setBusy((prev) => new Set(prev).add(ref));
    try {
      if (retired) {
        await postAction("/api/agents/retire", { ref });
      } else {
        await postAction("/api/agents/revive", { ref });
      }
      await reload();
    } catch (e) {
      ui.toast(`Failed to ${retired ? "retire" : "revive"} ${ref}: ${(e as Error).message}`);
    } finally {
      setBusy((prev) => { const next = new Set(prev); next.delete(ref); return next; });
    }
  }

  async function reload() {
    setLoading(true);
    try {
      const [runsRes, agentsRes, helpRes] = await Promise.all([
        getJSON("/api/runs", { limit: "200" }).catch(() => ({ runs: [] })),
        getJSON("/api/agents", { limit: "200" }).catch(() => ({ profiles: [] })),
        getJSON("/api/board/help").catch(() => ({ open_help: [] })),
      ]);
      setData({
        runs: runsRes.runs || [],
        agents: agentsRes.profiles || [],
        help: helpRes.open_help || [],
      });
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
      setFirstLoad(false);
    }
  }

  // Live: refetch (debounced) on any state-changing event, plus a slow fallback
  // poll so the view still self-heals if the stream drops or an event is missed.
  useOverseerReload(reload);

  const active = useMemo(() => oversightActiveRuns(data.runs), [data.runs]);
  // corr → responsible agent, learned from the live stream: task.received carries
  // the agent slug in `actor`. Lets each active-run card name WHO is running it,
  // and `oversightRunView` falls back to the run row's own `agent` for the runs
  // that started before the page loaded.
  const liveRunContext = useMemo(() => buildLiveRunContexts(events), [events]);
  const live = useMemo(() => oversightRoster(data.agents), [data.agents]);
  // Recent significant events for the "what just happened" ticker, newest first.
  const recent = useMemo(() => oversightRecentEvents(events), [events]);

  return (
    <Page
      icon={Eye}
      title="Overseer"
      description="The supervisory dashboard — what is running, who is on the roster, who needs help."
      width="wide"
      actions={
        <>
          <span
            className={cn(
              "flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
              connected ? "bg-good/10 text-good" : "bg-muted/20 text-muted",
            )}
            title={connected ? "Live event stream connected" : "Stream disconnected — polling"}
          >
            <CircleDot className={cn("size-3", connected && "animate-pulse")} />
            {connected ? "live" : "offline"}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={reload}
            disabled={loading}
            title="Refresh now"
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          </Button>
        </>
      }
    >
      {err && <ErrorText>{err}</ErrorText>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile
          icon={ActivityIcon}
          label="Active runs"
          value={active.length}
          tone={active.length > 0 ? "accent" : "muted"}
        />
        <StatTile icon={Users} label="Agents (enabled / total)" value={`${live.enabled} / ${live.total}`} />
        <StatTile
          icon={LifeBuoy}
          label="Open help requests"
          value={data.help.length}
          tone={data.help.length > 0 ? "warn" : "muted"}
        />
      </div>

      {firstLoad ? (
        <SkeletonList count={4} />
      ) : (
        <>
        {/* Each panel is the LIST behind a tile above it. When the list is
            empty the tile already said so — "0 active runs" and "Nothing
            running right now." are the same sentence, stacked. The panel
            appears when it has something to list. */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {active.length > 0 && (
            <Panel title="Active runs" icon={<ActivityIcon className="size-4 text-accent" />}>
                <ul className="flex flex-col gap-1.5">
                  {active.map((r) => {
                    const corr = r.correlation_id || "";
                    const view = oversightRunView(r, corr ? liveRunContext[corr] : undefined);
                    return (
                    <li key={r.correlation_id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (corr) focusRun(corr);
                          location.hash = "runs";
                        }}
                        className="w-full rounded-md border border-border bg-panel/50 px-2.5 py-1.5 text-left shadow-e1 transition-[background-color,border-color,box-shadow] hover:border-accent/40 hover:bg-panel hover:shadow-e2"
                        title="Open this run in Runs"
                      >
                        <div className="flex items-center gap-2">
                          <CircleDot className="size-3.5 shrink-0 animate-pulse text-accent" />
                          <span className="truncate text-xs font-medium" title={r.intent}>
                            {r.intent || r.correlation_id}
                          </span>
                          {r.parent_correlation && (
                            <span className="shrink-0 rounded bg-panel px-1 text-xs text-muted">
                              sub-agent
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                          {view.agent && (
                            <span className="inline-flex items-center gap-1 rounded bg-accent/10 py-0.5 pl-0.5 pr-1.5 text-accent">
                              <AgentAvatar slug={view.agent} size={14} status="running" />
                              {view.agent}
                            </span>
                          )}
                          {view.phase && (
                            <span className="rounded bg-panel px-1 text-xs text-foreground/85">
                              {view.phase}
                            </span>
                          )}
                          {view.tool && (
                            <span className="font-mono">tool {view.tool}</span>
                          )}
                          {view.wake && (
                            <span>
                              · {view.wake}
                            </span>
                          )}
                          {view.model && (
                            <span className="truncate">
                              {view.model}
                            </span>
                          )}
                          {typeof r.iters === "number" && <span>· {r.iters} iters</span>}
                          {view.lastEventMs > 0 ? (
                            <span>· event {fmtTime(view.lastEventMs)}</span>
                          ) : null}
                          {r.started_unix_ms ? <span>· started {fmtTime(r.started_unix_ms)}</span> : null}
                        </div>
                      </button>
                    </li>
                    );
                  })}
                </ul>
            </Panel>
            )}

            {data.help.length > 0 && (
            <Panel title="Needs attention" icon={<LifeBuoy className="size-4 text-amber-400" />}>
                <ul className="flex flex-col gap-1.5">
                  {data.help.map((m, i) => (
                    <li
                      key={m.id || i}
                      className="rounded-md border border-amber-500/30 bg-amber-500/5 px-2.5 py-1.5"
                    >
                      <div className="flex items-center gap-1.5 text-xs text-muted">
                        {m.to === "*" ? (
                          <Megaphone className="size-3 text-amber-400" />
                        ) : (
                          <LifeBuoy className="size-3 text-amber-400" />
                        )}
                        <span className="font-medium text-foreground">{m.from || "agent"}</span>
                        {m.to && m.to !== "*" && (
                          <>
                            <ArrowRight className="size-3" />
                            <span>{m.to}</span>
                          </>
                        )}
                        {m.topic && <span className="ml-auto">#{m.topic}</span>}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs">{m.text}</p>
                    </li>
                  ))}
                </ul>
            </Panel>
            )}
        </div>

        <Advanced label="Agent fleet & quick actions">
          <Panel title="Agent fleet" icon={<Users className="size-4 text-accent" />}>
            {data.agents.length === 0 ? (
              <span className="text-xs text-muted">No agents configured.</span>
            ) : (
              <ul className="flex flex-col gap-1">
                {data.agents.slice(0, fleetWin).map((a) => {
                  const slug = a.slug || "";
                  const state = oversightAgentState(a);
                  const retired = state === "retired";
                  const enabled = state === "enabled";
                  const busy = busySet.has(slug);
                  return (
                    <li key={slug} className="flex items-center gap-2 rounded-md border border-border/50 bg-panel/30 px-2.5 py-1.5">
                      <AgentAvatar slug={slug} size={20} status={retired ? "retired" : enabled ? "running" : "paused"} />
                      <div className="min-w-0 flex-1 leading-tight">
                        <span className="text-xs font-medium">{slug}</span>
                        {a.model && <span className="ml-1.5 text-xs text-muted">{a.model}</span>}
                        <span className={"ml-1.5 inline-flex items-center rounded px-1 text-[10px] font-medium " +
                          (retired ? "bg-muted/20 text-muted" : enabled ? "bg-good/10 text-good" : "bg-amber-400/10 text-amber-400")}>
                          {state}
                        </span>
                      </div>
                      <div className="flex shrink-0 gap-0.5">
                        {!retired && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => toggleEnabled(slug, !enabled)}
                            className="rounded p-1 text-muted transition-colors hover:bg-panel hover:text-foreground disabled:opacity-40"
                            title={enabled ? "Pause agent" : "Resume agent"}
                          >
                            {enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                          </button>
                        )}
                        {retired ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => toggleRetired(slug, false)}
                            className="rounded p-1 text-muted transition-colors hover:bg-panel hover:text-foreground disabled:opacity-40"
                            title="Revive agent"
                          >
                            <ArchiveRestore className="size-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || !oversightRetirable(slug)}
                            onClick={() => toggleRetired(slug, true)}
                            className="rounded p-1 text-muted transition-colors hover:bg-panel hover:text-foreground disabled:opacity-40"
                            title="Retire agent"
                          >
                            <Archive className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
                {data.agents.length > FLEET_WINDOW && (
                  <li>
                    <LoadMoreFooter
                      hasMore={fleetWin < data.agents.length}
                      loadingMore={false}
                      onLoadMore={() => setFleetWin((w) => w + FLEET_WINDOW)}
                      pageSize={Math.min(FLEET_WINDOW, Math.max(1, data.agents.length - fleetWin))}
                      label="fleet"
                    />
                  </li>
                )}
              </ul>
            )}
          </Panel>
        </Advanced>

        <Advanced label="Recent activity feed">
          <Panel title="Recent activity" icon={<Radio className="size-4 text-accent" />}>
            {recent.length === 0 ? (
              <span className="text-xs text-muted">Waiting for events…</span>
            ) : (
              <ul className="flex flex-col">
                {recent.map((e, i) => {
                  const line = oversightEventLine(e);
                  return (
                    <li
                      key={e.id || `${e.seq}-${i}`}
                      className="flex items-start gap-2 border-b border-border/40 py-1.5 last:border-0"
                    >
                      <span className={cn("mt-0.5 shrink-0", TONE_CLASS[line.tone])}>{ICONS[line.icon]}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className="truncate text-xs">{line.label}</span>
                          <span className="ml-auto shrink-0 text-xs text-muted">
                            {fmtTime(e.ts_unix_ms)}
                          </span>
                        </div>
                        {e.actor && <div className="truncate text-xs text-muted">{e.actor}</div>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </Advanced>
        </>
      )}
    </Page>
  );
}

function Panel({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="glass flex min-h-0 flex-col gap-2 overflow-hidden rounded-xl p-3">
      <h3 className="flex items-center gap-2 text-xs font-semibold">
        {icon} {title}
      </h3>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </div>
  );
}
