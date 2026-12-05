// V2 Overseer — the supervisory dashboard, as tables an operator can scan.
//
// WHY THIS EXISTS
//
// The legacy page stacked three tiles over four panels, and the two panels that
// carry the page's only mutations — the agent fleet and its pause/retire/revive
// controls — sat inside `<Advanced>` disclosures. An operator who wanted to know
// who is on the roster had to expand a fold to find out, and the fleet's own
// counters excluded retired agents, so "3 / 3" said nothing about the five in
// the graveyard.
//
// Three things were missing rather than merely ugly:
//
//   - a retired agent said nothing about WHY it was retired, and the roster
//     counters did not count it at all. This surface counts them, and prints
//     the daemon's own `retired_reason`;
//   - the retire control was disabled for one agent with no explanation. The
//     cell where the button would be now says what is true: this console's
//     quick action never retires the identity the others report to;
//   - a read that failed rendered as an EMPTY list. "0 active runs" and "the
//     daemon did not answer" are not the same sentence, so each section
//     reports its own failure and offers the retry.
//
// WHAT CHANGED, AND WHAT DID NOT
//
//   - the daemon's contract is untouched: `/api/runs`, `/api/agents`,
//     `/api/board/help`, `/api/agents/enable`, `/api/agents/retire`,
//     `/api/agents/revive`;
//   - the rules are shared with the legacy page through `lib/oversight.ts`
//     (R2: the V2 layer may not import a feature);
//   - the retirement is still confirmed with the same words — and the answer
//     now reports what the daemon says it paused, instead of saying nothing;
//   - the roster is still read in one bounded page, and a roster bigger than
//     that page is now SAID rather than silently truncated.
import * as React from "react";
import {
  Activity as ActivityIcon,
  Archive,
  ArchiveRestore,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  Eye,
  GitBranch,
  LifeBuoy,
  Megaphone,
  Radio,
  RefreshCw,
  Scale,
  Stethoscope,
  Users,
  XCircle,
} from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { useEvents } from "@/app/events";
import { fmtAgo, fmtTime } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { AgentAvatar } from "@/components/AgentAvatar";
import { Badge, Button } from "@/components/ui/v2/button";
import { Switch } from "@/components/ui/v2/controls";
import { FilterChips, type FilterChip } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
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

/** The section heading every block on this page wears. */
const SECTION_TITLE = "text-xs font-semibold uppercase tracking-wider text-ink-muted";

/** Which glyph draws each event family — this surface's own business. */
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

/** How each severity paints an icon. */
const TONE_CLASS: Record<OversightTone, string> = {
  neutral: "text-ink-muted",
  accent: "text-accent",
  good: "text-status-good",
  warn: "text-status-warn",
  bad: "text-status-bad",
  info: "text-status-info",
};

/** The fleet buckets an operator filters by. */
type FleetFilter = "all" | "enabled" | "paused" | "retired";

/** What the three reads answered, and what each of them failed with. */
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

/** The reason a rejected read is reported with. */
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
    // allSettled, not all: one route being down must not blank the two that
    // answered. The legacy page caught each rejection and rendered an empty
    // list, which is how a dead `/api/board/help` read as "nobody needs help".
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

  const chips: FilterChip<FleetFilter>[] = [
    { id: "all", label: "All", count: state.agents.length },
    { id: "enabled", label: "Enabled", count: roster.enabled },
    { id: "paused", label: "Paused", count: roster.paused },
    { id: "retired", label: "Retired", count: roster.retired },
  ];

  async function toggleEnabled(slug: string, enabled: boolean) {
    setBusy(slug);
    try {
      await postAction("/api/agents/enable", { ref: slug, enabled: String(enabled) });
      await reload();
    } catch (e) {
      ui.toast(`Failed to ${enabled ? "resume" : "pause"} ${slug}: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  }

  async function toggleRetired(slug: string, retired: boolean) {
    if (retired && !(await ui.confirm(oversightRetireConfirm(slug)))) return;
    setBusy(slug);
    try {
      if (retired) {
        const res = await postAction("/api/agents/retire", { ref: slug });
        ui.toast(oversightRetireReport(slug, res), "success");
      } else {
        const res = await postAction("/api/agents/revive", { ref: slug });
        ui.toast(oversightReviveReport(slug, res), "success");
      }
      await reload();
    } catch (e) {
      ui.toast(`Failed to ${retired ? "retire" : "revive"} ${slug}: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  }

  const retry = () => void reload();
  const truncated = state.agentsTotal > state.agents.length;

  return (
    <Page
      icon={Eye}
      title="Overseer"
      description="What is running, who is on the roster, and who is asking for help."
      width="full"
      actions={
        <>
          <Badge
            tone={connected ? "good" : "neutral"}
            title={connected ? "Live event stream connected" : "Stream disconnected — polling"}
          >
            <CircleDot className={connected ? "size-3 animate-pulse" : "size-3"} />
            {connected ? "live" : "offline"}
          </Badge>
          <Button variant="ghost" onClick={retry} disabled={loading} aria-label="Reload" title="Reload">
            <RefreshCw className={loading ? "animate-spin" : undefined} />
          </Button>
        </>
      }
    >
      {firstLoad ? (
        <LoadingState label="the fleet" />
      ) : (
        <>
          <StatGrid>
            <StatTile
              icon={ActivityIcon}
              label="active runs"
              tone={active.length > 0 ? "accent" : "muted"}
              value={active.length}
              hint="Runs the daemon reports as running right now"
            />
            <StatTile
              icon={Users}
              label="agents enabled / total"
              tone="muted"
              value={`${roster.enabled} / ${roster.total}`}
              hint="The LIVE roster — agents in the graveyard are counted beside it, not inside it"
            />
            <StatTile
              icon={Archive}
              label="retired"
              tone={roster.retired > 0 ? "warn" : "muted"}
              value={roster.retired}
              hint="Agents in the graveyard; their identity and history are preserved"
            />
            <StatTile
              icon={LifeBuoy}
              label="open help requests"
              tone={state.help.length > 0 ? "warn" : "muted"}
              value={state.help.length}
              hint="Board calls for help that nobody has answered"
            />
          </StatGrid>

          {/* ── Who is asking for a human ───────────────────────────────── */}
          <section className="grid gap-field-gap">
            <div className="flex flex-wrap items-center justify-between gap-field-gap">
              <h2 className={SECTION_TITLE}>Needs attention</h2>
              <Badge tone={state.help.length > 0 ? "warn" : "neutral"}>{state.help.length} open</Badge>
            </div>

            {state.helpError ? (
              <ErrorState
                title="The open help requests could not be read"
                message={`${state.helpError} — an empty list here would mean nobody needs you.`}
                onRetry={retry}
              />
            ) : state.help.length === 0 ? (
              <EmptyState
                icon={LifeBuoy}
                title="Nobody is asking for help"
                description="An agent that needs a human posts a call for help on the board; the unanswered ones appear here."
              />
            ) : (
              <Table caption="The calls for help no agent has answered">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell className="w-40">From</TableHeaderCell>
                    <TableHeaderCell className="w-40">To</TableHeaderCell>
                    <TableHeaderCell className="w-40">Topic</TableHeaderCell>
                    <TableHeaderCell>What they need</TableHeaderCell>
                    <TableHeaderCell className="w-32">Waiting</TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {state.help.map((m, i) => (
                    <TableRow key={m.id || `help-${i}`}>
                      <TableCell className="truncate font-medium">{m.from || "agent"}</TableCell>
                      <TableCell className="truncate text-xs text-ink-secondary">
                        {m.to && m.to !== "*" ? m.to : "everyone"}
                      </TableCell>
                      <TableCell className="truncate text-xs text-ink-muted">
                        {m.topic ? `#${m.topic}` : "—"}
                      </TableCell>
                      <TableCell className="truncate text-xs text-ink-secondary">
                        <span title={m.text || ""}>{m.text || "—"}</span>
                      </TableCell>
                      <TableCell mono>{m.ts_unix_ms ? fmtAgo(m.ts_unix_ms) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          {/* ── What is running ─────────────────────────────────────────── */}
          <section className="grid gap-field-gap">
            <div className="flex flex-wrap items-center justify-between gap-field-gap">
              <h2 className={SECTION_TITLE}>Active runs</h2>
              <Badge tone={active.length > 0 ? "accent" : "neutral"}>{active.length} running</Badge>
            </div>

            {state.runsError ? (
              <ErrorState
                title="The runs could not be read"
                message={`${state.runsError} — an empty list here would mean nothing is running.`}
                onRetry={retry}
              />
            ) : active.length === 0 ? (
              <EmptyState
                icon={ActivityIcon}
                title="Nothing is running right now"
                description="A run appears here the moment the daemon reports it as in flight."
              />
            ) : (
              <Table caption="The runs the daemon reports as in flight">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell>Run</TableHeaderCell>
                    <TableHeaderCell className="w-48">Agent</TableHeaderCell>
                    <TableHeaderCell className="w-32">Doing</TableHeaderCell>
                    <TableHeaderCell className="w-40">Tool</TableHeaderCell>
                    <TableHeaderCell className="w-36">Model</TableHeaderCell>
                    <TableHeaderCell className="w-36">When</TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {active.map((r, i) => {
                    const corr = r.correlation_id || "";
                    const view = oversightRunView(r, corr ? liveRunContext[corr] : undefined);
                    return (
                      <TableRow key={corr || `run-${i}`}>
                        <TableCell className="truncate">
                          <div className="flex items-center gap-field-gap">
                            <CircleDot className="size-3.5 shrink-0 animate-pulse text-accent" />
                            {corr ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openRun(corr)}
                                title={r.intent || corr}
                                aria-label={`Open the run ${r.intent || corr}`}
                              >
                                {r.intent || corr}
                              </Button>
                            ) : (
                              <span className="truncate">{r.intent || "—"}</span>
                            )}
                            {r.parent_correlation && <Badge tone="neutral">sub-agent</Badge>}
                          </div>
                        </TableCell>
                        <TableCell className="truncate">
                          {view.agent ? (
                            <div className="flex items-center gap-field-gap">
                              <AgentAvatar slug={view.agent} size={18} status="running" />
                              <span className="truncate text-xs">{view.agent}</span>
                            </div>
                          ) : (
                            <span className="text-xs text-ink-muted">—</span>
                          )}
                          {view.wake && (
                            <span className="block truncate text-[11px] text-ink-muted">{view.wake}</span>
                          )}
                        </TableCell>
                        <TableCell className="truncate text-xs text-ink-secondary">
                          {view.phase || "—"}
                        </TableCell>
                        <TableCell mono>{view.tool || "—"}</TableCell>
                        <TableCell mono>{view.model || "—"}</TableCell>
                        <TableCell mono>
                          <span>{r.started_unix_ms ? `started ${fmtTime(r.started_unix_ms)}` : "—"}</span>
                          {view.lastEventMs > 0 && (
                            <span className="block text-ink-muted">{`event ${fmtTime(view.lastEventMs)}`}</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </section>

          {/* ── Who is on the roster ────────────────────────────────────── */}
          <section className="grid gap-field-gap">
            <div className="flex flex-wrap items-center justify-between gap-field-gap">
              <h2 className={SECTION_TITLE}>Agent fleet</h2>
              <Badge tone="neutral">{state.agents.length} loaded</Badge>
            </div>

            {state.agentsError ? (
              <ErrorState
                title="The roster could not be read"
                message={`${state.agentsError} — an empty fleet here would mean there are no agents.`}
                onRetry={retry}
              />
            ) : state.agents.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No agents configured"
                description="An agent appears here once the roster knows it."
              />
            ) : (
              <>
                <FilterChips
                  items={chips}
                  value={filter}
                  onChange={setFilter}
                  ariaLabel="Filter the fleet by state"
                />
                {truncated && (
                  <p className="text-xs text-ink-muted">
                    {`Showing the first ${state.agents.length} of ${state.agentsTotal} agents — the roster page lists the rest.`}
                  </p>
                )}
                {fleet.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title="No agent is in that state"
                    description="Pick another bucket to see the rest of the fleet."
                  />
                ) : (
                  <Table caption="The agents on the roster, with the quick actions this console offers">
                    <TableHead>
                      <TableHeaderRow>
                        <TableHeaderCell>Agent</TableHeaderCell>
                        <TableHeaderCell className="w-40">Model</TableHeaderCell>
                        <TableHeaderCell className="w-36">Task type</TableHeaderCell>
                        <TableHeaderCell className="w-28">State</TableHeaderCell>
                        <TableHeaderCell className="w-44" align="right">
                          Actions
                        </TableHeaderCell>
                      </TableHeaderRow>
                    </TableHead>
                    <TableBody>
                      {fleet.map((a) => {
                        const slug = a.slug || "";
                        const agentState = oversightAgentState(a);
                        const rowBusy = busy === slug;
                        return (
                          <TableRow key={slug}>
                            <TableCell className="truncate">
                              <div className="flex items-center gap-field-gap">
                                <AgentAvatar
                                  slug={slug}
                                  size={20}
                                  status={
                                    agentState === "retired"
                                      ? "retired"
                                      : agentState === "enabled"
                                        ? "running"
                                        : "paused"
                                  }
                                />
                                <span className="truncate font-medium">{slug}</span>
                              </div>
                              {a.name && a.name !== slug && (
                                <span className="block truncate text-[11px] text-ink-muted">{a.name}</span>
                              )}
                            </TableCell>
                            <TableCell mono>{a.model || "—"}</TableCell>
                            <TableCell className="truncate text-xs text-ink-secondary">
                              {a.task_type || "—"}
                            </TableCell>
                            <TableCell>
                              <Badge
                                tone={
                                  agentState === "retired"
                                    ? "neutral"
                                    : agentState === "enabled"
                                      ? "good"
                                      : "warn"
                                }
                                title={agentState === "retired" ? a.retired_reason || undefined : undefined}
                              >
                                {agentState}
                              </Badge>
                            </TableCell>
                            <TableCell align="right">
                              <div className="flex items-center justify-end gap-row-gap">
                                {agentState === "retired" ? (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    disabled={rowBusy}
                                    onClick={() => void toggleRetired(slug, false)}
                                    aria-label={`Revive ${slug}`}
                                  >
                                    <ArchiveRestore className="size-3.5" /> Revive
                                  </Button>
                                ) : (
                                  <>
                                    <Switch
                                      checked={agentState === "enabled"}
                                      disabled={rowBusy}
                                      onCheckedChange={(v) => void toggleEnabled(slug, v)}
                                      aria-label={`${agentState === "enabled" ? "Pause" : "Resume"} ${slug}`}
                                    />
                                    {oversightRetirable(slug) ? (
                                      <Button
                                        variant="danger"
                                        size="sm"
                                        disabled={rowBusy}
                                        onClick={() => void toggleRetired(slug, true)}
                                        aria-label={`Retire ${slug}`}
                                      >
                                        <Archive className="size-3.5" /> Retire
                                      </Button>
                                    ) : (
                                      // The silent gap the legacy row drew: a
                                      // control that is not offered, and no
                                      // word about why.
                                      <span
                                        className="text-xs text-ink-muted"
                                        title="Agents name owner as the identity they report to; retiring it would leave them pointing at a retired one."
                                      >
                                        the roster root
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </>
            )}
          </section>

          {/* ── What just happened ──────────────────────────────────────── */}
          <section className="grid gap-field-gap">
            <div className="flex flex-wrap items-center justify-between gap-field-gap">
              <h2 className={SECTION_TITLE}>Recent activity</h2>
              <Badge tone="neutral">{recent.length} shown</Badge>
            </div>

            {recent.length === 0 ? (
              <EmptyState
                icon={Radio}
                title="Waiting for events"
                description="The live stream fills this table with the runs, delegations, repairs and calls for help it delivers."
              />
            ) : (
              <Table caption="The most recent supervisory events the live stream delivered">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell className="w-32">When</TableHeaderCell>
                    <TableHeaderCell>What happened</TableHeaderCell>
                    <TableHeaderCell className="w-48">Who</TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {recent.map((e, i) => {
                    const line = oversightEventLine(e);
                    const Icon = ICONS[line.icon];
                    return (
                      <TableRow key={e.id || `${e.seq}-${i}`}>
                        <TableCell mono>{fmtTime(e.ts_unix_ms) || "—"}</TableCell>
                        <TableCell className="truncate">
                          <div className="flex items-center gap-field-gap">
                            <Icon className={`size-3.5 shrink-0 ${TONE_CLASS[line.tone]}`} />
                            <span className="truncate text-xs" title={line.label}>
                              {line.label}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="truncate text-xs text-ink-secondary">
                          {e.actor || "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </section>
        </>
      )}
    </Page>
  );
}
