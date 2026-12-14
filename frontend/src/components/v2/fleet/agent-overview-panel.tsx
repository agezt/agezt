// The Overview panel — the operator's one-screen answer to "is this agent okay
// and what should I look at next".
//
// WHY THIS EXISTS
//
// V2-3e-7b moved the AgentDetail SHELL up; V2-3e-7c closed the `model` slot;
// this slice (V2-3e-7d) closes the second. The panel that was here
// (`features/agents/components/agentdetail/Overview.tsx`, 348 nonblank) held the
// declutter law the whole surface was built on: the header already carries the
// glance metrics, so this tab holds only what you'd ACT on — the last failure,
// how it runs, the budgets, the attention items, one identity card, and the
// lifecycle intervention fold. The law is unchanged; the vocabulary is the V2
// one, and this file is where a `components/v2/**` surface may draw it.
//
// THE ACCESSIBILITY DEBT THIS SLICE PAYS
//
// V2-3e-7a filed it: the escalation strip and the repair strip were a `<button>`
// with a `role="button"` + `tabIndex={0}` + `onKeyDown` `<span>` INSIDE it. Two
// controls, one inside the other — the inner "open this incident" link could
// take focus and then be swallowed by the outer button's own activation, and
// nothing in the accessibility tree said the two did different things. Each
// strip is a container now and its two controls are SIBLINGS: the headline
// button opens the tab, the link button opens the incident. The two are also
// no longer keyboard-only inventions — they are `<button>`s, so Space and Enter
// are the browser's job and not a `onKeyDown` re-implementation.
//
// WHAT DID NOT CHANGE
//
// Every word, every number, every destination: the failure headline still
// focuses the run on Activity, the unhealthy headline still opens Diagnostics,
// the escalation strip still opens Wiring and the repair strip still opens
// Diagnostics, "Manage in Roster" still hands off to the roster, the identity
// card still prints every stored field exactly once, and the lifecycle fold
// still sits at the bottom.
//
// WHAT THIS PANEL STILL BORROWS
//
// The lifecycle fold. It is the destructive form (`LifecycleInterventionPanel`,
// 474 nonblank, its own reads, its own confirmations) and 7b's rule is that a
// decision surface and a destructive surface do not ride the same slice. The
// shell hands it in as `lifecycle`; its own slice takes the prop away.
import { type ReactNode } from "react";
import {
  Activity as ActivityIcon,
  AlertTriangle,
  ArrowUpRight,
  ChevronRight,
  Coins,
  LifeBuoy,
  ShieldCheck,
  Skull,
  Wrench,
} from "lucide-react";
import { cn, clip, fmtDateTime, fmtTime } from "@/app/utils";
import { money } from "@/app/format";
import { Badge, Button } from "@/components/ui/v2/button";
import { DetailRow } from "@/components/ui/v2/rows";
import { TriggerChip } from "@/components/ui/v2/trigger-chip";
import { openIncident } from "@/lib/incidentnav";
import { type AgentProfile } from "@/lib/agentshared";
import { agentHierarchySummary, agentLifecycleSummary } from "@/lib/rosterpassports";
import { agentLifecycleDetail } from "@/lib/agentdetaillifecycle";
import { taskGroupSummary, taskStatusTone } from "@/lib/agentdetailtasks";
import {
  agentScope,
  incidentLineageLabel,
  type AgentEscalation,
  type AgentHealthSnapshot,
  type AgentOperationalTask,
  type AgentRepairSnapshot,
  type AgentRepairStatus,
  type RunLite,
} from "@/lib/agentdetail";
import { type DetailTab } from "@/lib/agentdetailshared";
import { type FleetTrigger } from "@/lib/fleet";

/** The evidence the attention strips are tinted with. */
type StripTone = "warn" | "bad" | "accent";

const STRIP_FRAME: Record<StripTone, string> = {
  warn: "border-status-warn/40 bg-status-warn/10",
  bad: "border-status-bad/40 bg-status-bad/10",
  accent: "border-accent/40 bg-accent/10",
};

const STRIP_INK: Record<StripTone, string> = {
  warn: "text-status-warn",
  bad: "text-status-bad",
  accent: "text-accent",
};

/**
 * Open the incident a repair or escalation row points at.
 *
 * The ROOT incident when there is one — a repair that was triggered by a
 * downstream failure belongs to the same story — and the row's own incident
 * otherwise. Nothing is opened for a row that names neither.
 */
function openLatestIncident(
  row?: { root_incident_id?: string; incident_id?: string } | null,
): void {
  const id = row?.root_incident_id || row?.incident_id;
  if (id) openIncident(id);
}

/**
 * A headline the whole strip opens.
 *
 * No inner control: this shape is for the two strips that say one thing and go
 * to one place (the last failure, an unhealthy agent). A strip that also links
 * somewhere else is `AttentionStrip`, whose two controls are siblings.
 */
function HeadlineStrip({
  tone,
  icon: Icon,
  title,
  detail,
  titleText,
  onOpen,
}: {
  tone: StripTone;
  icon: typeof AlertTriangle;
  title: string;
  detail: ReactNode;
  /** The full text the headline is announced as, when the visible one is clipped. */
  titleText?: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-start gap-row-gap rounded-control border p-inline text-left outline-none",
        "focus-visible:ring-2 focus-visible:ring-focus-ring",
        STRIP_FRAME[tone],
      )}
    >
      <Icon className={cn("mt-0.5 size-3.5 shrink-0", STRIP_INK[tone])} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className={cn("block text-[11px] font-medium", STRIP_INK[tone])}>{title}</span>
        <span className="block truncate text-[11px] text-ink-muted" title={titleText}>
          {detail}
        </span>
      </span>
      <ChevronRight className="ml-auto size-3.5 shrink-0 text-ink-muted" aria-hidden />
    </button>
  );
}

/**
 * A strip with two destinations.
 *
 * The legacy shape nested the second destination inside the first control. Here
 * the container is inert and each destination is its own button, so both are
 * reachable, announce themselves, and do not fight over one activation.
 */
function AttentionStrip({
  tone,
  icon: Icon,
  title,
  detail,
  link,
  trailing,
  onOpen,
}: {
  tone: StripTone;
  icon: typeof AlertTriangle;
  title: string;
  detail: ReactNode;
  /** The second destination — the incident behind this strip. */
  link?: { label: string; title: string; onOpen: () => void };
  /** Badges on the right, before the chevron. */
  trailing?: ReactNode;
  onOpen: () => void;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-row-gap rounded-control border p-inline",
        STRIP_FRAME[tone],
      )}
    >
      <Icon className={cn("mt-0.5 size-3.5 shrink-0", STRIP_INK[tone])} aria-hidden />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpen}
          className="block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <span className={cn("block text-[11px] font-medium", STRIP_INK[tone])}>{title}</span>
          <span className="block text-[11px] text-ink-muted">{detail}</span>
        </button>
        {link && (
          <button
            type="button"
            title={link.title}
            onClick={link.onOpen}
            className="mt-1 inline-block text-xs uppercase tracking-normal text-ink-muted transition-colors outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {link.label}
          </button>
        )}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-field-gap">
        {trailing}
        <ChevronRight className="size-3.5 text-ink-muted" aria-hidden />
      </div>
    </div>
  );
}

/**
 * Spend against a ceiling (microcents).
 *
 * The rule is the legacy `BudgetBar`'s, unchanged and now written in the V2
 * vocabulary: no ceiling (or a ceiling of zero) is "uncapped" and draws no bar;
 * a bar is CLAMPED at 100% so a runaway spend cannot paint past its own track;
 * over the ceiling the fill goes red and the number does too.
 */
function BudgetMeter({
  label,
  spentMc,
  capMc,
}: {
  label: string;
  spentMc: number;
  capMc?: number;
}) {
  const cap = capMc != null && capMc > 0 ? capMc : 0;
  const over = cap > 0 && spentMc > cap;
  const pct = cap > 0 ? Math.min(100, (spentMc / cap) * 100) : 0;
  return (
    <div className="rounded-control border border-line-subtle bg-surface-raised p-inline">
      <div className="mb-row-gap flex items-center justify-between gap-field-gap">
        <span className="flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
          <Coins className="size-3.5" aria-hidden /> {label}
        </span>
        <span
          className={cn(
            "font-mono text-xs font-medium",
            over ? "text-status-bad" : "text-ink-secondary",
          )}
        >
          {money(spentMc)}
          {cap > 0 ? ` / ${money(cap)}` : " uncapped"}
        </span>
      </div>
      {cap > 0 && (
        <div className="h-2 overflow-hidden rounded-full bg-surface-inset">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-500",
              over ? "bg-status-bad" : "bg-accent",
            )}
            style={{ width: `${Math.max(2, pct)}%` }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The operational queue the escalation contract carries.
 *
 * Compact on purpose: the Overview answers "is anything owed to this agent", and
 * the Mind tab's task board is where a task is worked. The summary line and the
 * status tones are the shared rules (`lib/agentdetailtasks.ts`), so this list and
 * that board cannot count or colour the same six tasks differently.
 */
function TaskQueue({ tasks }: { tasks: AgentOperationalTask[] }) {
  const summary = taskGroupSummary(tasks);
  return (
    <div>
      <div className="mb-field-gap flex items-center gap-row-gap">
        <span className="text-xs uppercase tracking-normal text-ink-muted">operational queue</span>
        {summary && (
          <span className="ml-auto truncate text-xs text-ink-muted" title={summary}>
            {summary}
          </span>
        )}
      </div>
      <ul className="flex flex-col gap-field-gap rounded-control bg-surface-sunken/50 p-inline text-xs">
        {tasks.map((t, i) => (
          <li key={t.id || `${t.title}-${i}`} className="flex gap-row-gap">
            <Badge tone={taskStatusTone(t.status)} className="shrink-0 font-mono uppercase">
              {t.status || "todo"}
            </Badge>
            <span className="min-w-0 text-ink-secondary">{t.title}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AgentOverviewPanel({
  slug,
  profile,
  triggers,
  fail,
  health,
  repair,
  repairStatus,
  escalation,
  tasks,
  todaySpentMc,
  lifecycle,
  onManage,
  onView,
  onFocusRun,
}: {
  slug: string;
  profile: AgentProfile;
  /** What wakes this agent — the "how does this run" band. */
  triggers: FleetTrigger[];
  /** The last run that failed, if the daemon has one. */
  fail?: RunLite;
  health: AgentHealthSnapshot;
  repair: AgentRepairSnapshot;
  repairStatus: AgentRepairStatus | null;
  escalation: {
    openCount: number;
    ackedCount: number;
    doctorOpenCount: number;
    delegatedOpenCount: number;
    latest?: AgentEscalation;
  };
  /** The operational tasks owed to this agent, already folded by the shell. */
  tasks: AgentOperationalTask[];
  todaySpentMc: number;
  /** The lifecycle intervention fold, drawn by the caller until it moves. */
  lifecycle?: ReactNode;
  onManage: (view: string) => void;
  onView: (t: DetailTab) => void;
  onFocusRun: (correlationId: string | undefined) => void;
}) {
  // A repair is worth a strip when it failed, is waiting to run, or is running:
  // a healthy idle repair is the absence of news.
  const repairNoteworthy =
    repair.state === "failed" || repair.state === "queued" || !!repairStatus?.inflight_count;
  const fallbacks = profile.fallbacks || [];

  return (
    <div className="flex flex-col gap-block">
      {profile.retired && (
        <div className="rounded-control bg-surface-sunken/60 p-inline">
          <div className="mb-field-gap flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
            <Skull className="size-3" aria-hidden /> lifecycle
          </div>
          <div className="flex flex-col gap-field-gap text-xs text-ink-muted">
            <div>
              This identity is in the graveyard
              {profile.retired_ms ? ` since ${fmtDateTime(profile.retired_ms)}` : ""}. Its soul,
              logs, memory, skills, and mailbox remain inspectable; schedules and delegation will
              not wake it until it is revived.
            </div>
            {profile.retired_reason && (
              <div className="text-ink-secondary">Reason: {profile.retired_reason}</div>
            )}
          </div>
        </div>
      )}

      {/* Last failure — the "ne bok yedi" headline. */}
      {fail && (
        <HeadlineStrip
          tone="bad"
          icon={AlertTriangle}
          title="Most recent failure"
          detail={`${clip(fail.correlation_id || "run", 48)} · ${
            fail.started_unix_ms ? fmtTime(fail.started_unix_ms) : "—"
          }`}
          titleText={fail.status}
          onOpen={() => {
            onFocusRun(fail.correlation_id);
            onView("activity");
          }}
        />
      )}

      {/* Unhealthy but no failed run to jump to — still surface it. */}
      {!fail && health.state !== "healthy" && health.state !== "retired" && (
        <HeadlineStrip
          tone="bad"
          icon={AlertTriangle}
          title={health.label}
          detail={health.detail}
          onOpen={() => onView("diag")}
        />
      )}

      {/* How it runs. */}
      <div className="rounded-control bg-accent/10 p-inline">
        <div className="mb-field-gap flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-accent">
          <ActivityIcon className="size-3" aria-hidden /> How does this run?
        </div>
        <div className="flex flex-wrap gap-row-gap">
          {triggers.length === 0 ? (
            <span className="text-[11px] text-ink-muted">
              manual / delegated only — runs when you or another agent calls it
            </span>
          ) : (
            triggers.map((t, i) => <TriggerChip key={`${t.mode}-${i}`} mode={t.mode} label={t.label} />)
          )}
        </div>
      </div>

      {/* Budgets. */}
      <div className="grid gap-row-gap sm:grid-cols-2">
        <BudgetMeter label="today's spend" spentMc={todaySpentMc} capMc={profile.max_daily_mc} />
        <BudgetMeter label="per-run ceiling" spentMc={0} capMc={profile.max_cost_mc} />
      </div>

      {/* Attention strip — drawn only when something needs the operator. */}
      {escalation.openCount > 0 && (
        <AttentionStrip
          tone="warn"
          icon={LifeBuoy}
          title="Escalation queue"
          detail={`${escalation.openCount} open escalation${
            escalation.openCount === 1 ? "" : "s"
          } waiting for this agent`}
          link={
            escalation.latest?.source_agent
              ? {
                  label: `latest for ${escalation.latest.source_agent}`,
                  title: "Open this escalation incident",
                  onOpen: () => openLatestIncident(escalation.latest),
                }
              : undefined
          }
          trailing={<Badge tone="warn">{escalation.openCount} open</Badge>}
          onOpen={() => onView("wiring")}
        />
      )}

      {repairNoteworthy && (
        <AttentionStrip
          tone={repair.state === "failed" ? "bad" : "accent"}
          icon={repair.state === "failed" ? AlertTriangle : Wrench}
          title="Auto-repair"
          detail={repair.detail}
          link={
            repairStatus?.latest
              ? {
                  label: incidentLineageLabel(repairStatus.latest),
                  title: "Open this repair incident",
                  onOpen: () => openLatestIncident(repairStatus.latest),
                }
              : undefined
          }
          trailing={
            repairStatus?.inflight_count ? (
              <Badge tone="accent">{repairStatus.inflight_count} inflight</Badge>
            ) : null
          }
          onOpen={() => onView("diag")}
        />
      )}

      {tasks.length > 0 && (
        <div className="rounded-control border border-status-warn/30 bg-status-warn/10 p-inline">
          <div className="mb-field-gap text-xs uppercase tracking-normal text-status-warn">
            active responsibilities
          </div>
          <TaskQueue tasks={tasks} />
        </div>
      )}

      {/* Identity facts — every stored field exactly once. */}
      <div className="rounded-control border border-line-subtle bg-surface-raised p-inline">
        <div className="mb-row-gap flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
          <ShieldCheck className="size-3" aria-hidden /> identity
        </div>
        <div className="flex flex-col gap-field-gap">
          <DetailRow
            label="model"
            value={
              profile.model ? (
                <span className="font-mono">{profile.model}</span>
              ) : (
                "(routing default)"
              )
            }
          />
          {fallbacks.length > 0 && (
            <DetailRow label="fallbacks" value={<span className="font-mono">{fallbacks.join(" → ")}</span>} />
          )}
          {profile.task_type ? <DetailRow label="task type" value={profile.task_type} /> : null}
          <DetailRow
            label="lifecycle"
            value={`${agentLifecycleSummary(profile)} · ${agentLifecycleDetail(profile)}`}
          />
          <DetailRow label="call policy" value={agentHierarchySummary(profile)} />
          <DetailRow label="trust ceiling" value={profile.trust_ceiling || "L4"} />
          <DetailRow
            label="memory scope"
            value={<span className="font-mono">{agentScope(slug, profile.memory_scope)}</span>}
          />
          {profile.workdir ? (
            <DetailRow label="workdir" value={<span className="font-mono">{profile.workdir}</span>} />
          ) : null}
        </div>
      </div>

      {lifecycle}

      <div className="flex flex-wrap gap-row-gap">
        <Button variant="ghost" size="sm" onClick={() => onManage("roster")}>
          Manage in Roster <ArrowUpRight className="size-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
