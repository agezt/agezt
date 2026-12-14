// The AgentDetail SHELL — the identity header, the glance layer, the model
// card, the Now panel and the six-tab strip, on the V2 primitives.
//
// WHY THIS EXISTS
//
// `AgentDetail` is the last surface in the Fleet section and the largest
// (16 production files / 6,646 nonblank before V2-3e-7a). It cannot ride in one
// reviewable PR, so it was cut: **V2-3e-7a** moved the RULES up into
// `lib/agentdetail*.ts`, **this slice** moves the SHELL, and the six tab panels
// ride one per slice (7c…7h) because a panel and a shell fail in different ways.
//
// WHAT IS A SHELL AND WHAT IS A SLOT
//
// The shell owns the frame AND the data: the fifteen reads, the live nudge, the
// derivations the tab badges are folded from, and the writes the header's action
// rail performs (`use-agent-detail.ts`). The six panels are NOT imported here —
// R2 (`src/boundaries.test.ts`) forbids `components/` → `features/`, and the
// panels still live there. They arrive through `renderPanel`, which the legacy
// `features/agents/components/AgentDetail.tsx` fills; each panel slice replaces
// one slot with a panel this file can import directly.
//
// THE ACCESSIBILITY DEBT THIS SLICE PAYS
//
// The legacy strip was a `role="tablist"` whose children were plain buttons
// carrying `aria-pressed` — no `role="tab"`, no `role="tabpanel"`, no arrow
// keys, no roving focus, and nothing pairing a trigger with the panel it
// opened. It is a Radix `ViewTabs` now, and each panel is a `ViewTabPanel`, so
// the trigger and the panel are wired to each other by the primitive.
//
// WHAT DID NOT CHANGE
//
// The endpoints, the payloads, the refusals, the labels and the six tab ids.
// `openAgent` is still the hand-off to another agent's identity page, and the
// `#agent/<slug>` address still resolves in `App.tsx` for BOTH consoles — the
// legacy surface renders this shell, so neither console needs a branch of its
// own.
import { type ReactNode } from "react";
import {
  Activity as ActivityIcon,
  Anchor,
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Bot,
  Brain,
  CalendarClock,
  Coins,
  Cpu,
  Gauge,
  HeartPulse,
  Megaphone,
  Pause,
  Play,
  ScrollText,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { fmtAgo, fmtDue } from "@/app/utils";
import { money } from "@/app/format";
import { AgentAvatar } from "@/components/AgentAvatar";
import { ModelChip } from "@/components/ModelChip";
import { Badge, Button } from "@/components/ui/v2/button";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import { ViewTabPanel, ViewTabs, type TabItem } from "@/components/ui/v2/tabs";
import { ModelPicker } from "@/components/v2/model-picker";
import { openAgent } from "@/lib/agentnav";
import { type AgentProfile } from "@/lib/agentshared";
import { PRIMARY_TABS, tabCount, type DetailTab } from "@/lib/agentdetailshared";
import { type FleetState, type FleetTrigger } from "@/lib/fleet";
import { type RunLite } from "@/lib/agentdetail";
import { type ApiOrder, type ApiSchedule } from "@/lib/fleet";
import { useAgentDetail, type AgentDetailData } from "./use-agent-detail";
import { AgentMindPanel } from "./agent-mind-panel";
import { AgentModelPanel } from "./agent-model-panel";
import { AgentOverviewPanel } from "./agent-overview-panel";
import { AgentWiringPanel } from "./agent-wiring-panel";
import { AgentDiagPanel } from "./agent-diag-panel";

/**
 * The six grouped tabs, in order.
 *
 * The ids are the tab model in `lib/agentdetailshared.ts` (`PRIMARY_TABS`); the
 * labels and the icons are presentation, so they live with the strip that draws
 * them. "Wiring" absorbs triggers+comms, "Mind" absorbs soul+memory+skills+
 * files, "Diagnostics" absorbs diag+repair — the declutter law the surface was
 * built on.
 */
const TABS: { id: DetailTab; label: string; icon: typeof Bot }[] = [
  { id: "overview", label: "Overview", icon: Bot },
  { id: "activity", label: "Activity", icon: ActivityIcon },
  { id: "wiring", label: "Wiring", icon: Anchor },
  { id: "mind", label: "Mind", icon: Brain },
  { id: "model", label: "Model", icon: Cpu },
  { id: "diag", label: "Diagnostics", icon: Gauge },
];

/** The fleet state word, with a live dot when the agent is running. */
function StatePill({
  state,
  label,
  running,
}: {
  state: FleetState;
  label?: string;
  running?: boolean;
}) {
  const live = running || state === "running";
  const cls = live
    ? "text-accent"
    : state === "armed"
      ? "text-status-good"
      : state === "paused" || state === "retired"
        ? "text-ink-muted"
        : "text-ink-secondary";
  return (
    <span className={`inline-flex items-center gap-field-gap text-xs uppercase tracking-normal ${cls}`}>
      {live && <span className="size-1.5 animate-pulse rounded-full bg-accent" aria-hidden />}
      {label || state}
    </span>
  );
}

/** What the agent is doing right now, with the run it belongs to. */
function AgentNowPanel({
  phase,
  detail,
  correlationId,
  tool,
  model,
  since,
  last,
  onInspect,
}: {
  phase: string;
  detail: string;
  correlationId?: string;
  tool?: string;
  model?: string;
  since?: number;
  last?: number;
  onInspect?: () => void;
}) {
  return (
    <div
      title={detail}
      className="grid min-h-[68px] grid-cols-[auto_1fr_auto] items-center gap-row-gap rounded-control border border-accent/40 bg-accent/10 p-row-gap"
    >
      <div className="grid size-10 place-items-center rounded-control bg-accent/15 text-accent">
        <ActivityIcon className="size-5" />
      </div>
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-row-gap gap-y-field-gap">
          <span className="text-xs font-semibold uppercase tracking-normal text-accent">Now</span>
          <span className="truncate text-sm font-semibold text-ink-primary">{phase}</span>
          {correlationId && (
            <span className="font-mono text-xs text-ink-muted">{correlationId}</span>
          )}
        </div>
        <div className="mt-0.5 truncate text-xs text-ink-muted">{detail}</div>
        {(tool || model) && (
          <div className="mt-field-gap flex min-w-0 flex-wrap items-center gap-field-gap text-xs text-ink-muted">
            {tool && (
              <span className="rounded-control border border-line-subtle bg-surface-raised px-field-gap py-0.5">
                tool <span className="font-mono text-ink-secondary">{tool}</span>
              </span>
            )}
            {model && (
              <span className="rounded-control border border-line-subtle bg-surface-raised px-field-gap py-0.5">
                model <span className="font-mono text-ink-secondary">{model}</span>
              </span>
            )}
          </div>
        )}
        {(since || last) && (
          <div className="mt-0.5 truncate text-xs text-ink-muted">
            {since ? `since ${fmtAgo(since)}` : ""}
            {since && last ? " · " : ""}
            {last ? `last event ${fmtAgo(last)}` : ""}
          </div>
        )}
      </div>
      {onInspect && (
        <Button
          size="sm"
          variant="ghost"
          onClick={onInspect}
          title="Inspect the active run in this agent"
          aria-label="Inspect active run"
        >
          <ScrollText className="size-3.5" /> Inspect
        </Button>
      )}
    </div>
  );
}

/**
 * What a panel is handed.
 *
 * The panels do not read their own feeds: the shell read them once, folded them
 * to this agent and hands the fold to whichever panel is open. That is what
 * keeps a tab badge and the list under it the same answer.
 */
export type AgentDetailPanelContext = AgentDetailData & {
  slug: string;
  profile: AgentProfile;
  triggers: FleetTrigger[];
  onManage: (view: string) => void;
};

/**
 * The folds a MOVED panel still borrows from the caller.
 *
 * A panel slice can move the panel and still not own every piece of it. The
 * Overview panel's last fold is the lifecycle intervention form — 474 nonblank,
 * its own reads and its own destructive confirmations — and V2-3e-7b's rule is
 * that a decision surface and a destructive surface do not ride the same slice.
 * So the caller keeps drawing it and hands it in here, built from the fold the
 * shell just made; the slice that moves the form takes the slot away, and a
 * slot nobody fills is a compile error rather than a missing fold.
 */
type AgentDetailPanelSlots = {
  lifecycle?: ReactNode;
};

/**
 * The tabs the CALLER still fills.
 *
 * Each panel slice moves one panel into this file and takes its tab out of
 * this union, so the adapter's switch stays exhaustive by construction: a
 * panel that has moved cannot be drawn twice, and a slot nobody fills is a
 * compile error rather than an empty tab.
 */
export type OpenPanelTab = Exclude<DetailTab, "model" | "overview" | "mind" | "wiring" | "diag">;

/**
 * The panels that have moved into the V2 layer, by tab.
 *
 * V2-3e-7c closed the `model` slot, V2-3e-7d `overview`, V2-3e-7e `mind`,
 * V2-3e-7f `wiring` and V2-3e-7g `diag`. One slot is left (`activity`) and it
 * arrives in 7h; the adapter goes when it does.
 */
const MOVED_PANELS: Partial<
  Record<DetailTab, (ctx: AgentDetailPanelContext, slots: AgentDetailPanelSlots) => ReactNode>
> = {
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
  renderPanel,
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
  /** The panels the caller still owns, drawn by the caller until each one moves here. */
  renderPanel: (tab: OpenPanelTab, ctx: AgentDetailPanelContext) => ReactNode;
  /**
   * The folds a moved panel still borrows, drawn by the caller.
   *
   * Built from the same `ctx` the panels are handed, so the caller's fold and
   * the shell's read stay one answer.
   */
  renderLifecycle?: (ctx: AgentDetailPanelContext) => ReactNode;
}) {
  const d = useAgentDetail({ slug, profile, runs, orders, schedules, onChanged });
  const {
    tab,
    setTab,
    busy,
    runtimeStatus,
    summary,
    fail,
    health,
    runTrend,
    todaySpentMc,
    schedulePassport,
    wakeIssue,
    wakeOwner,
    routing,
  } = d;

  const running = runtimeStatus.activeRunCount > 0 || state === "running";
  const avatarStatus = profile.retired
    ? "retired"
    : running
      ? "running"
      : runtimeStatus.operationalState === "paused" || !profile.enabled
        ? "paused"
        : "sleeping";
  const stateLabel = running
    ? runtimeStatus.operationalText || "running"
    : runtimeStatus.operationalText || state;
  const isSystemGuardian = profile.system || profile.kind === "system";
  const presenceTone = running
    ? "accent"
    : profile.retired || runtimeStatus.operationalState === "paused" || !profile.enabled
      ? "muted"
      : "good";
  const healthTone =
    health.state === "healthy" ? "good" : health.state === "retired" ? "muted" : "bad";
  const spendOver =
    !!profile.max_daily_mc && profile.max_daily_mc > 0 && todaySpentMc > profile.max_daily_mc;

  const counts = {
    memory: d.myMemory,
    skills: d.mySkills,
    orders: d.myOrders,
    schedules: d.mySchedules,
    comms: d.myComms,
    denials: d.myDenials,
    toolErrors: d.myToolErrors,
  };
  const items: TabItem[] = TABS.map((t) => {
    const count = tabCount(t.id, counts);
    return {
      id: t.id,
      label: t.label,
      icon: t.icon,
      badge:
        count !== undefined && count > 0 ? (
          <Badge tone="neutral" className="ml-0.5 px-1 py-0 font-mono">
            {count}
          </Badge>
        ) : undefined,
    };
  });

  const ctx: AgentDetailPanelContext = { ...d, slug, profile, triggers, onManage };
  // The slot is built HERE, from the context the panels get, so the fold and the
  // panel that shows it are drawn from one read rather than two.
  const slots: AgentDetailPanelSlots = { lifecycle: renderLifecycle?.(ctx) };

  return (
    <section className="flex min-h-0 flex-col gap-block rounded-control border border-line-subtle bg-surface-raised p-inline">
      {/* Header — identity + actions on one band. */}
      <div className="rounded-control border border-line-subtle bg-surface-sunken/40 p-inline">
        <div className="flex min-w-0 flex-wrap items-start gap-row-gap">
          <AgentAvatar slug={slug} name={profile.name} size={48} status={avatarStatus} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-row-gap">
              <span className="font-mono text-base font-semibold text-ink-primary">{slug}</span>
              {profile.name && profile.name !== slug && (
                <span className="text-sm text-ink-muted">{profile.name}</span>
              )}
              <StatePill state={state} label={stateLabel} running={running} />
            </div>
            {profile.description && (
              <p className="mt-field-gap max-w-3xl text-sm leading-6 text-ink-secondary line-clamp-2">
                {profile.description}
              </p>
            )}
            {wakeIssue && (
              <p className="mt-field-gap flex flex-wrap items-center gap-field-gap text-[11px] text-ink-muted">
                <span>{wakeIssue}</span>
                {wakeOwner && (
                  <button
                    type="button"
                    className="font-mono text-accent hover:underline"
                    aria-label={`Open wake owner ${wakeOwner}`}
                    onClick={() => openAgent(wakeOwner)}
                  >
                    Open {wakeOwner}
                  </button>
                )}
              </p>
            )}
          </div>
          {/* Action rail — flat, no folds. */}
          <div className="flex flex-wrap items-center justify-end gap-field-gap">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || !!wakeIssue}
              title={wakeIssue || "Wake this agent now"}
              aria-label={`Wake ${slug}`}
              onClick={d.wakeAgentNow}
            >
              <Zap className="size-3.5" /> Wake
            </Button>
            {running && onLive && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onLive}
                title="View live delegation tree"
              >
                <ActivityIcon className="size-3.5" /> Live
              </Button>
            )}
            {!profile.retired && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                title={profile.enabled ? "Pause agent" : "Resume agent"}
                onClick={() => d.setAgentEnabled(!profile.enabled)}
              >
                {profile.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                {profile.enabled ? "Pause" : "Resume"}
              </Button>
            )}
            {profile.retired ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                title="Revive from the graveyard"
                aria-label={`Revive ${slug}`}
                onClick={() => d.setAgentRetired(false)}
              >
                <ArchiveRestore className="size-3.5" /> Revive
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                title="Retire to the graveyard"
                aria-label={`Retire ${slug}`}
                onClick={() => d.setAgentRetired(true)}
              >
                <Archive className="size-3.5" /> Retire
              </Button>
            )}
            {schedulePassport.frequentIds.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                title={`Pause ${schedulePassport.frequentIds.length} frequent schedule${schedulePassport.frequentIds.length === 1 ? "" : "s"}`}
                aria-label={`Pause frequent schedules for ${slug}`}
                onClick={() => d.pauseFrequentSchedules(schedulePassport.frequentIds)}
              >
                <CalendarClock className="size-3.5" /> Pause wakes
              </Button>
            )}
            {isSystemGuardian && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                title="Apply quiet system guardian policy to this agent"
                aria-label={`Quiet guardian ${slug}`}
                onClick={d.quietSystemGuardian}
              >
                <Megaphone className="size-3.5" /> Quiet guardian
              </Button>
            )}
            {!page && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openAgent(slug)}
                title="Open this agent's full identity page"
              >
                <ArrowUpRight className="size-3.5" /> Page
              </Button>
            )}
            {!page && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                title="Close"
                aria-label="Close"
              >
                <X className="size-3.5" />
              </Button>
            )}
          </div>
        </div>

        {/* Glance layer — one tile per fact, numbers and tone, no sentences. */}
        <StatGrid className="mt-inline">
          <StatTile
            icon={ActivityIcon}
            label="Presence"
            value={runtimeStatus.operationalText || state}
            sub={
              runtimeStatus.lastActivityMs
                ? `active ${fmtAgo(runtimeStatus.lastActivityMs)}`
                : undefined
            }
            tone={presenceTone}
            pulse={running}
          />
          <StatTile
            icon={CalendarClock}
            label="Next wake"
            value={
              runtimeStatus.nextWakeMs
                ? fmtDue(runtimeStatus.nextWakeMs)
                : runtimeStatus.wakeText || "manual"
            }
            sub={runtimeStatus.wakeDetail}
            tone={runtimeStatus.nextWakeMs ? "accent" : "muted"}
          />
          <StatTile
            icon={Bot}
            label="Runs"
            value={summary.runs}
            sub={`${money(summary.totalSpentMc)} total`}
            tone="accent"
            trend={summary.runs > 0 ? runTrend : undefined}
          />
          <StatTile
            icon={Coins}
            label="Spend today"
            value={money(todaySpentMc)}
            sub={profile.max_daily_mc ? `cap ${money(profile.max_daily_mc)}` : "uncapped"}
            tone={spendOver ? "bad" : "good"}
          />
          <StatTile
            icon={HeartPulse}
            label="Health"
            value={health.label}
            sub={
              fail?.started_unix_ms
                ? `last failure ${fmtAgo(fail.started_unix_ms)}`
                : undefined
            }
            tone={healthTone}
          />
          {/* Model & fallback — same altitude as the tiles, editable in place. */}
          <div className="flex min-w-0 flex-col gap-field-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
            <div className="flex items-center justify-between gap-field-gap">
              <div className="inline-flex items-center gap-field-gap rounded-control bg-surface-sunken px-field-gap py-0.5 text-xs font-medium text-ink-primary">
                <Cpu className="size-3" aria-hidden /> Model
              </div>
              <ModelPicker
                value={profile.model || ""}
                onChange={d.saveModel}
                allowChains
                allowDefault
                activeModel="daemon default"
                label="Edit model and fallback chain"
              />
            </div>
            <div className="min-w-0">
              {profile.model ? (
                <ModelChip id={profile.model} chains={routing?.chains} />
              ) : (
                <span className="text-sm text-ink-muted">routing default</span>
              )}
              {(profile.fallbacks || []).length > 0 && (
                <div
                  className="mt-field-gap truncate font-mono text-[11px] text-ink-muted"
                  title={(profile.fallbacks || []).join(" → ")}
                >
                  → {(profile.fallbacks || []).join(" → ")}
                </div>
              )}
            </div>
          </div>
        </StatGrid>
      </div>

      {running && (
        <AgentNowPanel
          phase={runtimeStatus.activePhase || runtimeStatus.operationalText || "running"}
          detail={runtimeStatus.liveDetail || runtimeStatus.activeContextDetail || "active run"}
          correlationId={runtimeStatus.activeCorrelationId}
          tool={runtimeStatus.activeTool}
          model={runtimeStatus.activeModel}
          since={runtimeStatus.activeStartedMs}
          last={runtimeStatus.activeLastEventMs}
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

      {/* Tabs — six grouped sections in one clean row, panels under them. */}
      <ViewTabs
        value={tab}
        items={items}
        onValueChange={(id) => setTab(id as DetailTab)}
        label={`${slug} detail sections`}
      >
        {PRIMARY_TABS.map((id) => {
          const moved = MOVED_PANELS[id];
          return (
            <ViewTabPanel key={id} value={id}>
              <div className="min-h-0 overflow-auto">
                {/* A tab this file owns is drawn here; the rest are still a slot. */}
                {moved ? moved(ctx, slots) : renderPanel(id as OpenPanelTab, ctx)}
              </div>
            </ViewTabPanel>
          );
        })}
      </ViewTabs>
    </section>
  );
}
