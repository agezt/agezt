// An agent's page: who it is, what it is doing or when it wakes next, what it has used, and
// six tabs under that.
//
// All reads happen once, in `use-agent-detail.ts`, and are handed to the panels, so a count
// on a tab and the list under it are the same answer. `#agent/<slug>` renders this in page
// mode; without `page` it is a panel with a close button.
import { type ReactNode } from "react";
import {
  Activity as ActivityIcon,
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  CalendarClock,
  Megaphone,
  Pause,
  Play,
  X,
  Zap,
} from "lucide-react";
import { money } from "@/app/format";
import { cn } from "@/app/utils";
import { Face } from "@/components/Face";
import { Badge, Button } from "@/components/ui/v2/button";
import { ViewTabPanel, ViewTabs, type TabItem } from "@/components/ui/v2/tabs";
import { ModelPicker } from "@/components/v2/model-picker";
import { openAgent } from "@/lib/agentnav";
import { type AgentProfile } from "@/lib/agentshared";
import { PRIMARY_TABS, tabCount, type DetailTab } from "@/lib/agentdetailshared";
import { type ApiOrder, type ApiSchedule, type FleetState, type FleetTrigger } from "@/lib/fleet";
import { type RunLite } from "@/lib/agentdetail";
import { useAgentDetail, type AgentDetailData } from "./use-agent-detail";
import { ActionsMenu } from "./parts";
import { agentSigns, count, plain, whenPast } from "./words";
import { AgentMindPanel } from "./agent-mind-panel";
import { AgentModelPanel } from "./agent-model-panel";
import { AgentOverviewPanel } from "./agent-overview-panel";
import { AgentWiringPanel } from "./agent-wiring-panel";
import { AgentDiagPanel } from "./agent-diag-panel";
import { AgentActivityPanel } from "./agent-activity-panel";

const TAB_LABEL: Record<DetailTab, string> = {
  overview: "Overview",
  activity: "Activity",
  wiring: "Wiring",
  mind: "Mind",
  model: "Model",
  diag: "Diagnostics",
};

/** What the agent works on right now, and the way to that run. */
function NowPanel({
  runtime,
  intent,
  onInspect,
}: {
  runtime: AgentDetailData["runtimeStatus"];
  /** What was asked, when the runs read knows this run. */
  intent?: string;
  onInspect?: () => void;
}) {
  const { activeTool: tool, activeModel: model, activeStartedMs: since, activeLastEventMs: last } = runtime;
  const facts = [
    since && `Started ${whenPast(since)}`,
    last && `last sign of life ${whenPast(last)}`,
    tool && `tool ${tool}`,
    model && `model ${model}`,
    runtime.activeContextDetail,
  ].filter(Boolean);
  return (
    <section aria-label="Working now" className="flex flex-wrap items-center justify-between gap-inline rounded-2xl bg-accent/10 px-gutter py-block">
      <div className="min-w-0 flex-1 basis-72">
        <p className="break-words font-medium text-ink-primary">
          {intent || plain(runtime.liveDetail) || "A run is in progress"}
        </p>
        {facts.length > 0 && <p className="mt-0.5 break-words text-sm text-ink-secondary">{plain(facts.join(", "))}</p>}
      </div>
      {onInspect && (
        <Button size="sm" onClick={onInspect} aria-label="Inspect active run">
          See the run
        </Button>
      )}
    </section>
  );
}

function Fact({ label, value, sub, bad }: { label: string; value: ReactNode; sub?: ReactNode; bad?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd>
        <span className={cn("block break-words font-display text-lg font-semibold tabular-nums", bad ? "text-status-bad" : "text-ink-primary")}>
          {value}
        </span>
        {sub && <span className="block break-words text-sm text-ink-muted">{sub}</span>}
      </dd>
    </div>
  );
}

/** What a panel is handed: everything the shell read, already narrowed to this agent. */
export type AgentDetailPanelContext = AgentDetailData & {
  slug: string;
  profile: AgentProfile;
  triggers: FleetTrigger[];
  onManage: (view: string) => void;
};

type AgentDetailPanelSlots = {
  lifecycle?: ReactNode;
};

const PANELS: Record<
  DetailTab,
  (ctx: AgentDetailPanelContext, slots: AgentDetailPanelSlots) => ReactNode
> = {
  activity: (c) => (
    <AgentActivityPanel
      slug={c.slug}
      initialOpenRun={c.activityFocusRun}
      initialTab="activity"
    />
  ),
  overview: (c, s) => (
    <AgentOverviewPanel
      slug={c.slug}
      profile={c.profile}
      triggers={c.triggers}
      fail={c.fail}
      health={c.health}
      repair={c.repair}
      repairStatus={c.repairStatus}
      escalation={c.escalation}
      tasks={c.activeEscalationTasks}
      todaySpentMc={c.todaySpentMc}
      lifecycle={s.lifecycle}
      onManage={c.onManage}
      onView={c.setTab}
      onFocusRun={c.setActivityFocusRun}
      nameOf={c.nameOf}
    />
  ),
  model: (c) => (
    <AgentModelPanel profile={c.profile} routing={c.routing} provLog={c.myProvLog} onManage={c.onManage} />
  ),
  mind: (c) => (
    <AgentMindPanel
      slug={c.slug}
      profile={c.profile}
      overrides={c.overrides}
      memory={c.myMemory}
      skills={c.mySkills}
      busy={c.busy}
      taskBusy={c.taskBusy}
      onSaveExecProfile={c.saveExecProfile}
      onMutateTask={c.mutateTask}
      onAddTask={c.addTask}
      onAction={c.action}
      onChanged={c.refreshed}
      onManage={c.onManage}
    />
  ),
  wiring: (c) => (
    <AgentWiringPanel
      slug={c.slug}
      profile={c.profile}
      wakeAccess={c.wakeAccess}
      orders={c.myOrders}
      schedules={c.mySchedules}
      triggers={c.triggers}
      messages={c.myComms}
      escalations={c.escalations}
      wokeMessages={c.profile.status?.mailbox_wakes}
      busy={c.busy}
      onAction={c.action}
      onCreateMailboxWake={c.createMailboxWake}
      onManage={c.onManage}
      onFocusRun={(id) => {
        c.setActivityFocusRun(id);
        c.setTab("activity");
      }}
      onChanged={c.refreshed}
    />
  ),
  diag: (c) => (
    <AgentDiagPanel
      slug={c.slug}
      profile={c.profile}
      posture={c.posture}
      askPolicy={c.askPolicy}
      edictLevels={c.edictLevels}
      toolCatalog={c.toolCatalog}
      agentPermissions={c.agentPermissions}
      wakePolicy={c.wakePolicy}
      denials={c.myDenials}
      approvals={c.myApprovals}
      toolErrors={c.myToolErrors}
      fail={c.fail}
      health={c.health}
      overrides={c.overrides}
      repair={c.repair}
      repairStatus={c.repairStatus}
      busy={c.busy}
      runs={c.summary.runs}
      taskModelChain={c.repairTaskChain ?? undefined}
      nameOf={c.nameOf}
      onChanged={c.refreshed}
    />
  ),
};

export function AgentDetailShellV2({
  slug,
  profile,
  runs,
  orders,
  triggers,
  state,
  schedules = [],
  page = false,
  onClose,
  onManage,
  onLive,
  onChanged,
  renderLifecycle,
}: {
  slug: string;
  profile: AgentProfile;
  runs: RunLite[];
  orders: ApiOrder[];
  triggers: FleetTrigger[];
  state: FleetState;
  /**
   * Schedules that may run as this agent — the Triggers "upcoming fires"
   * forecast. Optional so the embedded Fleet panel works without it.
   */
  schedules?: ApiSchedule[];
  /**
   * Page mode: rendered as the full-page identity page rather than the
   * embedded panel — hides the close X and the "open full page" shortcut,
   * because the operator is already there.
   */
  page?: boolean;
  onClose: () => void;
  onManage: (view: string) => void;
  onLive?: () => void;
  onChanged?: () => void;
  /** The lifecycle form, drawn by the caller from the same data the panels get. */
  renderLifecycle?: (ctx: AgentDetailPanelContext) => ReactNode;
}) {
  const d = useAgentDetail({ slug, profile, runs, orders, schedules, onChanged });
  const { tab, setTab, busy, runtimeStatus, summary, fail, health, todaySpentMc, schedulePassport, wakeIssue, wakeOwner } = d;

  const name = profile.name || slug;
  const running = !profile.retired && (runtimeStatus.activeRunCount > 0 || state === "running");
  const signs = agentSigns(profile, runtimeStatus, { state });
  const isGuardian = profile.system || profile.kind === "system";
  const cap = profile.max_daily_mc || 0;
  const badge = profile.retired ? { label: "Retired", tone: "neutral" as const, detail: "" } : signs.off;

  // The status and the scan behind `health` are two reads; the worse one is the answer.
  const unwell = health.state === "healthy" && signs.off?.tone === "bad";

  const counts = {
    memory: d.myMemory,
    skills: d.mySkills,
    orders: d.myOrders,
    schedules: d.mySchedules,
    comms: d.myComms,
    denials: d.myDenials,
    toolErrors: d.myToolErrors,
  };
  const items: TabItem[] = PRIMARY_TABS.map((id) => {
    const n = tabCount(id, counts);
    return {
      id,
      label: TAB_LABEL[id],
      badge:
        n !== undefined && n > 0 ? <span className="text-xs tabular-nums text-ink-muted">{n}</span> : undefined,
    };
  });

  const ctx: AgentDetailPanelContext = { ...d, slug, profile, triggers, onManage };
  const slots: AgentDetailPanelSlots = { lifecycle: renderLifecycle?.(ctx) };
  const Name = page ? "h1" : "h2";

  return (
    <section className={cn("flex min-h-0 min-w-0 flex-col gap-gutter", !page && "rounded-xl border border-line-subtle bg-surface-raised p-block")}>
      <header className="flex flex-wrap items-start justify-between gap-block">
        <div className="flex min-w-0 flex-1 basis-80 flex-col items-start gap-block sm:flex-row">
          <Face slug={slug} mood={signs.mood} muted={profile.retired} size={112} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-inline gap-y-1">
              <Name className="min-w-0 break-words font-display text-2xl font-semibold text-ink-primary">{name}</Name>
              {badge && (
                <Badge tone={badge.tone} title={badge.detail}>
                  {badge.label}
                </Badge>
              )}
            </div>
            {profile.description && (
              <p className="mt-field-gap max-w-prose break-words text-base text-ink-secondary">{profile.description}</p>
            )}
            <p className="mt-field-gap text-sm text-ink-muted">
              {signs.line}
              {!running && runtimeStatus.lastActivityMs ? `. Last active ${whenPast(runtimeStatus.lastActivityMs)}` : ""}
            </p>
            {wakeOwner && wakeIssue && (
              <p className="mt-1 text-sm text-ink-muted">
                {plain(wakeIssue)}.{" "}
                <button
                  type="button"
                  className="rounded font-medium text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
                  aria-label={`Open wake owner ${wakeOwner}`}
                  onClick={() => openAgent(wakeOwner)}
                >
                  Open {wakeOwner}
                </button>
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-field-gap">
          {profile.retired ? (
            <Button variant="primary" disabled={busy} aria-label={`Revive ${slug}`} onClick={() => d.setAgentRetired(false)}>
              <ArchiveRestore className="size-4" /> Bring back
            </Button>
          ) : (
            <>
              <Button
                variant="primary"
                disabled={busy || !!wakeIssue}
                title={plain(wakeIssue) || undefined}
                aria-label={`Wake ${slug}`}
                onClick={d.wakeAgentNow}
              >
                <Zap className="size-4" /> Wake now
              </Button>
              <Button disabled={busy} onClick={() => d.setAgentEnabled(!profile.enabled)}>
                {profile.enabled ? <Pause className="size-4" /> : <Play className="size-4" />}
                {profile.enabled ? "Pause" : "Resume"}
              </Button>
            </>
          )}
          <ActionsMenu
            of={name}
            actions={[
              running && !!onLive && { label: "Watch it live", icon: ActivityIcon, onSelect: () => onLive?.() },
              schedulePassport.frequentIds.length > 0 && {
                label: "Pause frequent schedules",
                icon: CalendarClock,
                disabled: busy,
                onSelect: () => void d.pauseFrequentSchedules(schedulePassport.frequentIds),
              },
              isGuardian && {
                label: "Quiet this guardian",
                icon: Megaphone,
                why: "Only warnings, no memory writes, lower limits",
                disabled: busy,
                onSelect: () => void d.quietSystemGuardian(),
              },
              !page && { label: "Open its page", icon: ArrowUpRight, onSelect: () => openAgent(slug) },
              !profile.retired && {
                label: "Retire",
                icon: Archive,
                why: "It sleeps until you bring it back",
                disabled: busy,
                onSelect: () => void d.setAgentRetired(true),
              },
            ]}
          />
          {!page && (
            <Button variant="ghost" size="icon" onClick={onClose} title="Close" aria-label="Close">
              <X />
            </Button>
          )}
        </div>
      </header>

      {running && (
        <NowPanel
          runtime={runtimeStatus}
          intent={runs.find((r) => r.correlation_id && r.correlation_id === runtimeStatus.activeCorrelationId)?.intent}
          onInspect={
            runtimeStatus.activeCorrelationId
              ? () => {
                  d.setActivityFocusRun(runtimeStatus.activeCorrelationId);
                  setTab("activity");
                }
              : undefined
          }
        />
      )}

      <dl aria-label="At a glance" className="grid grid-cols-2 gap-block lg:grid-cols-4">
        <Fact label="Work done" value={summary.runs === 0 ? "None yet" : count(summary.runs, "run")} sub={summary.runs > 0 ? `${money(summary.totalSpentMc)} in all` : undefined} />
        <Fact label="Spent today" value={money(todaySpentMc)} sub={cap ? `of ${money(cap)}` : "No daily limit"} bad={cap > 0 && todaySpentMc > cap} />
        <Fact
          label="Health"
          value={unwell ? signs.off!.label : plain(health.label)}
          sub={fail?.started_unix_ms ? `Last failed ${whenPast(fail.started_unix_ms)}` : undefined}
          bad={unwell || (health.state !== "healthy" && health.state !== "retired")}
        />
        <div className="min-w-0">
          <dt className="mb-1 text-sm text-ink-muted">Model</dt>
          <dd>
            <ModelPicker
              value={profile.model || ""}
              onChange={d.saveModel}
              allowChains
              allowDefault
              activeModel="daemon default"
              label="Edit model and fallback chain"
            />
            {(profile.fallbacks || []).length > 0 && (
              <span className="mt-1 block break-words text-sm text-ink-muted">Then {(profile.fallbacks || []).join(", ")}</span>
            )}
          </dd>
        </div>
      </dl>

      <ViewTabs value={tab} items={items} onValueChange={(id) => setTab(id as DetailTab)} label={`${slug} detail sections`}>
        {PRIMARY_TABS.map((id) => (
          <ViewTabPanel key={id} value={id} className="pt-gutter">
            {PANELS[id](ctx, slots)}
          </ViewTabPanel>
        ))}
      </ViewTabs>
    </section>
  );
}
