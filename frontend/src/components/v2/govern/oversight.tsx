// The live view of everybody: who asks for help, who works, what just happened, and a switch
// for each agent. A part that could not be read says so; the others still answer.
import * as React from "react";
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  GitBranch,
  LifeBuoy,
  Megaphone,
  RefreshCw,
  Scale,
  Stethoscope,
  XCircle,
} from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { useEvents } from "@/app/events";
import { fmtDateTime } from "@/app/utils";
import { AgentAvatar } from "@/components/AgentAvatar";
import { Face } from "@/components/Face";
import { useUI } from "@/components/feedback";
import { Badge, Button, ButtonLink } from "@/components/ui/v2/button";
import { Switch } from "@/components/ui/v2/controls";
import { FilterChips, type FilterChip } from "@/components/ui/v2/filter-chips";
import { ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { ActionsMenu, ReloadButton } from "@/components/v2/fleet/parts";
import { count, plain, whenPast } from "@/components/v2/fleet/words";
import { buildLiveRunContexts } from "@/lib/liveruncontext";
import { openRun } from "@/lib/runnav";
import {
  oversightActiveRuns,
  oversightAgentState,
  oversightEventLine,
  oversightRecentEvents,
  oversightRetirable,
  oversightRetireConfirm,
  oversightRetireReport,
  oversightReviveReport,
  oversightRoster,
  oversightRunView,
  useOverseerReload,
  type OversightAgent,
  type OversightHelp,
  type OversightIcon,
  type OversightRun,
  type OversightTone,
} from "@/lib/oversight";

const ICONS: Record<OversightIcon, React.ComponentType<{ className?: string }>> = {
  "run-started": CircleDot,
  "run-completed": CheckCircle2,
  "run-failed": XCircle,
  "run-continued": ArrowRight,
  subagent: GitBranch,
  council: Scale,
  help: LifeBuoy,
  board: Megaphone,
  retry: RefreshCw,
  incident: Stethoscope,
  event: CircleDot,
};

const TONE_CLASS: Record<OversightTone, string> = {
  neutral: "text-ink-muted",
  accent: "text-accent",
  good: "text-status-good",
  warn: "text-status-warn",
  bad: "text-status-bad",
  info: "text-status-info",
};

type FleetFilter = "all" | "enabled" | "paused" | "retired";

type OversightState = {
  runs: OversightRun[];
  runsError: string | null;
  agents: OversightAgent[];
  agentsError: string | null;
  agentsTotal: number;
  help: OversightHelp[];
  helpError: string | null;
};

const EMPTY_STATE: OversightState = {
  runs: [],
  runsError: null,
  agents: [],
  agentsError: null,
  agentsTotal: 0,
  help: [],
  helpError: null,
};

function message(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export function OverseerV2() {
  const ui = useUI();
  const { connected, events } = useEvents();
  const [state, setState] = React.useState<OversightState>(EMPTY_STATE);
  const [loading, setLoading] = React.useState(false);
  const [firstLoad, setFirstLoad] = React.useState(true);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<FleetFilter>("all");

  const reload = React.useCallback(async () => {
    setLoading(true);
    // One read that fails must not blank the two that answered.
    const [runsRes, agentsRes, helpRes] = await Promise.allSettled([
      getJSON("/api/runs", { limit: "200" }),
      getJSON("/api/agents", { limit: "200" }),
      getJSON("/api/board/help"),
    ]);
    setState({
      runs: runsRes.status === "fulfilled" ? runsRes.value.runs ?? [] : [],
      runsError: runsRes.status === "rejected" ? message(runsRes.reason) : null,
      agents: agentsRes.status === "fulfilled" ? agentsRes.value.profiles ?? [] : [],
      agentsError: agentsRes.status === "rejected" ? message(agentsRes.reason) : null,
      agentsTotal: agentsRes.status === "fulfilled" ? agentsRes.value.total ?? 0 : 0,
      help: helpRes.status === "fulfilled" ? helpRes.value.open_help ?? [] : [],
      helpError: helpRes.status === "rejected" ? message(helpRes.reason) : null,
    });
    setLoading(false);
    setFirstLoad(false);
  }, []);

  useOverseerReload(reload);

  const liveRunContext = React.useMemo(() => buildLiveRunContexts(events), [events]);
  const active = React.useMemo(() => oversightActiveRuns(state.runs), [state.runs]);
  const roster = React.useMemo(() => oversightRoster(state.agents), [state.agents]);
  const recent = React.useMemo(() => oversightRecentEvents(events), [events]);

  const fleet = React.useMemo(
    () =>
      state.agents.filter((a) => (filter === "all" ? true : oversightAgentState(a) === filter)),
    [state.agents, filter],
  );

  const nameOf = (slug: string) => state.agents.find((a) => a.slug === slug)?.name || slug;

  const chips: FilterChip<FleetFilter>[] = [
    { id: "all", label: "All", count: state.agents.length },
    { id: "enabled", label: "On duty", count: roster.enabled },
    { id: "paused", label: "Paused", count: roster.paused },
    { id: "retired", label: "Retired", count: roster.retired },
  ];

  async function toggleEnabled(slug: string, enabled: boolean) {
    setBusy(slug);
    try {
      await postAction("/api/agents/enable", { ref: slug, enabled: String(enabled) });
      await reload();
    } catch (e) {
      ui.toast(`Could not ${enabled ? "resume" : "pause"} ${nameOf(slug)}: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  }

  async function toggleRetired(slug: string, retired: boolean) {
    if (retired && !(await ui.confirm(oversightRetireConfirm(nameOf(slug))))) return;
    setBusy(slug);
    try {
      if (retired) {
        const res = await postAction("/api/agents/retire", { ref: slug });
        ui.toast(oversightRetireReport(nameOf(slug), res), "success");
      } else {
        const res = await postAction("/api/agents/revive", { ref: slug });
        ui.toast(oversightReviveReport(nameOf(slug), res), "success");
      }
      await reload();
    } catch (e) {
      ui.toast(`Could not ${retired ? "retire" : "bring back"} ${nameOf(slug)}: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  }

  const retry = () => void reload();
  const truncated = state.agentsTotal > state.agents.length;

  return (
    <Page
      title="Overseer"
      description="Who works, who asks for help, and what just happened."
      actions={
        <>
          {!connected && <Badge title="The live connection is down, so this page reads again every 15 seconds">Offline</Badge>}
          <ReloadButton onClick={retry} loading={loading} />
        </>
      }
    >
      {firstLoad ? (
        <LoadingState label="your agents" />
      ) : (
        <>
          <Section
            title="Asking for help"
            aside={
              state.help.length > 0 && (
                <ButtonLink size="sm" href="#board">
                  Open the board
                </ButtonLink>
              )
            }
          >
            {state.helpError ? (
              <ErrorState title="The calls for help could not be read" message={state.helpError} onRetry={retry} />
            ) : state.help.length === 0 ? (
              <p className="text-sm text-ink-muted">Nobody needs help.</p>
            ) : (
              <ul aria-label="Asking for help" className="divide-y divide-line-subtle">
                {state.help.map((m, i) => (
                  <li key={m.id || `help-${i}`} className="flex items-start gap-inline py-inline">
                    <Face slug={m.from || "nobody"} mood="asking" size={40} />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink-primary">{m.from ? nameOf(m.from) : "An agent"}</p>
                      <p className="whitespace-pre-wrap break-words text-ink-secondary">{m.text || "It did not say what it needs."}</p>
                      <p className="text-sm text-ink-muted">
                        {[
                          `Asked ${m.to && m.to !== "*" ? nameOf(m.to) : "everyone"}`,
                          m.topic && `about ${m.topic}`,
                          m.ts_unix_ms && whenPast(m.ts_unix_ms),
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Working now">
            {state.runsError ? (
              <ErrorState title="The runs could not be read" message={state.runsError} onRetry={retry} />
            ) : active.length === 0 ? (
              <p className="text-sm text-ink-muted">Nobody works right now.</p>
            ) : (
              <ul aria-label="Working now" className="divide-y divide-line-subtle">
                {active.map((r, i) => {
                  const corr = r.correlation_id || "";
                  const view = oversightRunView(r, corr ? liveRunContext[corr] : undefined);
                  const task = r.intent || corr || "A run without a name";
                  return (
                    <li key={corr || `run-${i}`} className="flex items-start gap-inline py-inline">
                      <Face slug={view.agent || "agezt"} mood="working" size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-ink-primary">{view.agent ? nameOf(view.agent) : "agezt"}</p>
                        <p className="line-clamp-2 break-words text-ink-secondary" title={task}>
                          {task}
                        </p>
                        <p className="text-sm text-ink-muted">
                          {plain(
                            [
                              view.tool ? `using ${view.tool}` : view.phase.replace(/_/g, " "),
                              r.started_unix_ms && `started ${whenPast(r.started_unix_ms)}`,
                              view.lastEventMs > 0 && `last sign of life ${whenPast(view.lastEventMs)}`,
                              view.model && `model ${view.model}`,
                              r.parent_correlation && "helps with another run",
                              view.wake && `woken by ${view.wake}`,
                            ]
                              .filter(Boolean)
                              .join(", "),
                          )}
                        </p>
                      </div>
                      {corr && (
                        <Button size="sm" onClick={() => openRun(corr)} aria-label={`See the run ${task}`}>
                          See the run
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section title="Just now">
            {recent.length === 0 ? (
              <p className="text-sm text-ink-muted">Nothing happened since you opened agezt.</p>
            ) : (
              <ul aria-label="Just now" className="divide-y divide-line-subtle">
                {recent.map((e, i) => {
                  const line = oversightEventLine(e);
                  const Icon = ICONS[line.icon];
                  return (
                    <li key={e.id || `${e.seq}-${i}`} className="flex items-start gap-inline py-field-gap text-sm">
                      <Icon className={`mt-0.5 size-4 shrink-0 ${TONE_CLASS[line.tone]}`} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-ink-primary">{plain(line.label)}</span>
                        {e.actor && <span className="block text-ink-muted">{nameOf(e.actor)}</span>}
                      </span>
                      {e.ts_unix_ms ? (
                        <time className="shrink-0 text-xs text-ink-muted" title={fmtDateTime(e.ts_unix_ms)}>
                          {whenPast(e.ts_unix_ms)}
                        </time>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section title="Everybody">
            {state.agentsError ? (
              <ErrorState title="The agents could not be read" message={state.agentsError} onRetry={retry} />
            ) : state.agents.length === 0 ? (
              <p className="text-sm text-ink-muted">
                There are no agents yet. Make one on the <a className="font-medium text-accent hover:underline" href="#roster">Roster</a> page.
              </p>
            ) : (
              <>
                {(roster.paused > 0 || roster.retired > 0) && (
                  <FilterChips items={chips} value={filter} onChange={setFilter} ariaLabel="Show agents" />
                )}
                {truncated && (
                  <p className="text-sm text-ink-muted">
                    These are the first {state.agents.length} of {count(state.agentsTotal, "agent")}. The Roster page has them all.
                  </p>
                )}
                {fleet.length === 0 ? (
                  <p className="text-sm text-ink-muted">No agent is like that.</p>
                ) : (
                  <ul aria-label="Everybody" className="divide-y divide-line-subtle">
                    {fleet.map((a) => (
                      <AgentRow
                        key={a.slug}
                        agent={a}
                        busy={busy === a.slug}
                        onEnabled={(v) => void toggleEnabled(a.slug || "", v)}
                        onRetired={(v) => void toggleRetired(a.slug || "", v)}
                      />
                    ))}
                  </ul>
                )}
              </>
            )}
          </Section>
        </>
      )}
    </Page>
  );
}

function AgentRow({
  agent: a,
  busy,
  onEnabled,
  onRetired,
}: {
  agent: OversightAgent;
  busy: boolean;
  onEnabled: (on: boolean) => void;
  onRetired: (retired: boolean) => void;
}) {
  const slug = a.slug || "";
  const name = a.name || slug;
  const agentState = oversightAgentState(a);
  const says = [a.task_type && `works on ${a.task_type}`, a.model && `model ${a.model}`].filter(Boolean).join(", ");
  return (
    <li className="flex items-center gap-inline py-field-gap">
      <AgentAvatar slug={slug} size={36} status={agentState === "enabled" ? undefined : agentState} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
          <a
            href={`#agent/${encodeURIComponent(slug)}`}
            title={slug}
            className="min-w-0 break-words rounded font-medium text-ink-primary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {name}
          </a>
          {agentState !== "enabled" && <Badge>{agentState === "retired" ? "Retired" : "Paused"}</Badge>}
        </p>
        {agentState === "retired" && a.retired_reason ? (
          <p className="break-words text-sm text-ink-muted">{a.retired_reason}</p>
        ) : (
          says && <p className="break-words text-sm text-ink-muted">{plain(says)}</p>
        )}
      </div>
      {agentState === "retired" ? (
        <Button size="sm" disabled={busy} onClick={() => onRetired(false)} aria-label={`Bring ${name} back`}>
          Bring back
        </Button>
      ) : (
        <>
          <Switch
            checked={agentState === "enabled"}
            disabled={busy}
            onCheckedChange={onEnabled}
            aria-label={`${agentState === "enabled" ? "Pause" : "Resume"} ${name}`}
          />
          <ActionsMenu
            of={name}
            actions={[
              {
                label: "Retire",
                icon: Archive,
                danger: true,
                disabled: busy || !oversightRetirable(slug),
                why: oversightRetirable(slug) ? undefined : "The others report to it, so it stays.",
                onSelect: () => onRetired(true),
              },
            ]}
          />
        </>
      )}
    </li>
  );
}
