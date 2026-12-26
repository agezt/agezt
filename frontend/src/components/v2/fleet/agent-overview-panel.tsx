// The first tab of an agent's page: what needs a person, what wakes the agent, what it may
// spend, and the facts it was made with. Each strip is a container whose two controls are
// siblings: one opens a tab, the other an incident.
import { type ReactNode } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { cn, clip, fmtDateTime } from "@/app/utils";
import { money } from "@/app/format";
import { Badge, Button } from "@/components/ui/v2/button";
import { Section } from "@/components/ui/v2/page";
import { openIncident } from "@/lib/incidentnav";
import { type AgentProfile } from "@/lib/agentshared";
import { agentHierarchySummary, agentLifecycleSummary } from "@/lib/rosterpassports";
import { agentLifecycleDetail } from "@/lib/agentdetaillifecycle";
import { taskGroupSummary, taskStatusTone } from "@/lib/agentdetailtasks";
import {
  agentScope,
  type AgentEscalation,
  type AgentHealthSnapshot,
  type AgentOperationalTask,
  type AgentRepairSnapshot,
  type AgentRepairStatus,
  type RunLite,
} from "@/lib/agentdetail";
import { type DetailTab } from "@/lib/agentdetailshared";
import { type FleetTrigger } from "@/lib/fleet";
import { Facts } from "./parts";
import { count, plain, triggerWords, TRUST_WORDS, whenPast } from "./words";

/** The root incident when there is one: a repair caused elsewhere belongs to that story. */
function openLatestIncident(row?: { root_incident_id?: string; incident_id?: string } | null): void {
  const id = row?.root_incident_id || row?.incident_id;
  if (id) openIncident(id);
}

const STRIP: Record<"warn" | "bad" | "accent", string> = {
  warn: "bg-status-warn/10",
  bad: "bg-status-bad/10",
  accent: "bg-accent/10",
};

function Strip({
  tone,
  title,
  detail,
  hint,
  link,
  onOpen,
}: {
  tone: "warn" | "bad" | "accent";
  title: string;
  detail: ReactNode;
  /** The full text, where the visible one is cut. */
  hint?: string;
  /** The incident behind this strip. */
  link?: { label: string; title: string; onOpen: () => void };
  onOpen: () => void;
}) {
  return (
    <div className={cn("rounded-xl px-block py-inline", STRIP[tone])}>
      <button
        type="button"
        onClick={onOpen}
        title={hint}
        className="flex w-full items-center gap-inline rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-ink-primary">{title}</span>
          <span className="block break-words text-sm text-ink-secondary">{detail}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
      </button>
      {link && (
        <button
          type="button"
          title={link.title}
          onClick={link.onOpen}
          className="mt-1 rounded text-left text-sm font-medium text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          {link.label}
        </button>
      )}
    </div>
  );
}

/** Spend against a limit. A limit of zero means none was set, and draws no bar. */
function Spend({ label, spentMc, capMc }: { label: string; spentMc: number; capMc?: number }) {
  const cap = capMc && capMc > 0 ? capMc : 0;
  const over = cap > 0 && spentMc > cap;
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-baseline justify-between gap-x-inline text-sm">
        <span className="text-ink-muted">{label}</span>
        <span className={cn("tabular-nums", over ? "font-medium text-status-bad" : "text-ink-primary")}>
          {cap ? `${money(spentMc)} of ${money(cap)}` : `${money(spentMc)}, no limit`}
        </span>
      </p>
      {cap > 0 && (
        <div className="mt-field-gap h-1.5 overflow-hidden rounded-full bg-surface-inset">
          <div
            className={cn("h-full rounded-full", over ? "bg-status-bad" : "bg-accent")}
            style={{ width: `${spentMc > 0 ? Math.max(2, Math.min(100, (spentMc / cap) * 100)) : 0}%` }}
          />
        </div>
      )}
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
  nameOf = (slug) => slug,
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
  lifecycle?: ReactNode;
  onManage: (view: string) => void;
  onView: (t: DetailTab) => void;
  onFocusRun: (correlationId: string | undefined) => void;
  /** An agent's name, from its slug. */
  nameOf?: (slug: string) => string;
}) {
  // A repair is news when it failed, waits or runs.
  const repairNoteworthy = repair.state === "failed" || repair.state === "queued" || !!repairStatus?.inflight_count;
  const inflight = repairStatus?.inflight_count || 0;
  const fallbacks = profile.fallbacks || [];
  const code = (v?: string) => (v ? <code className="font-mono text-xs">{v}</code> : undefined);
  const trust = profile.trust_ceiling || "L4";
  const needsYou =
    !!fail || (health.state !== "healthy" && health.state !== "retired") || escalation.openCount > 0 || repairNoteworthy;
  const taskSummary = taskGroupSummary(tasks);

  return (
    <div className="flex flex-col gap-section">
      {profile.retired && (
        <div className="max-w-prose text-sm text-ink-secondary">
          <p>
            Retired{profile.retired_ms ? ` since ${fmtDateTime(profile.retired_ms)}` : ""}. What it wrote, remembers and was sent
            is kept. Schedules and other agents do not wake it until you bring it back.
          </p>
          {profile.retired_reason && <p className="mt-1">Reason: {profile.retired_reason}</p>}
        </div>
      )}

      {needsYou && (
        <div className="grid gap-field-gap">
          {fail ? (
            <Strip
              tone="bad"
              title="Most recent failure"
              detail={`${clip(plain(fail.intent) || fail.correlation_id || "A run", 90)}, ${
                fail.started_unix_ms ? whenPast(fail.started_unix_ms) : "time not known"
              }`}
              hint={fail.status}
              onOpen={() => {
                onFocusRun(fail.correlation_id);
                onView("activity");
              }}
            />
          ) : (
            health.state !== "healthy" &&
            health.state !== "retired" && (
              <Strip tone="bad" title={plain(health.label)} detail={plain(health.detail)} onOpen={() => onView("diag")} />
            )
          )}
          {escalation.openCount > 0 && (
            <Strip
              tone="warn"
              title={`${count(escalation.openCount, "call")} for help waiting for this agent`}
              detail="Other agents could not go on and passed the problem here."
              link={
                escalation.latest?.source_agent
                  ? {
                      label: `See the latest, from ${nameOf(escalation.latest.source_agent)}`,
                      title: "Everything that happened in this repair",
                      onOpen: () => openLatestIncident(escalation.latest),
                    }
                  : undefined
              }
              onOpen={() => onView("wiring")}
            />
          )}
          {repairNoteworthy && (
            <Strip
              tone={repair.state === "failed" ? "bad" : "accent"}
              title={
                repair.state === "failed"
                  ? "The last repair failed"
                  : inflight > 0
                    ? `${count(inflight, "repair")} running`
                    : "A repair is waiting to start"
              }
              detail={repair.detail}
              link={
                repairStatus?.latest?.root_incident_id || repairStatus?.latest?.incident_id
                  ? {
                      label: "Open the repair",
                      title: "Everything that happened in this repair",
                      onOpen: () => openLatestIncident(repairStatus?.latest),
                    }
                  : undefined
              }
              onOpen={() => onView("diag")}
            />
          )}
        </div>
      )}

      {tasks.length > 0 && (
        <Section title="What it owes others" aside={plain(taskSummary)}>
          <ul className="divide-y divide-line-subtle">
            {tasks.map((t, i) => (
              <li key={t.id || `${t.title}-${i}`} className="flex items-start gap-inline py-field-gap text-sm">
                <span className="min-w-0 flex-1 break-words text-ink-primary">{t.title}</span>
                <Badge tone={taskStatusTone(t.status)}>{t.status || "todo"}</Badge>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <div className="grid gap-section lg:grid-cols-2">
        <Section title="What wakes it">
          {triggers.length === 0 ? (
            <p className="text-sm text-ink-secondary">Nothing by itself. It works when you or another agent asks.</p>
          ) : (
            <ul className="grid gap-field-gap text-sm">
              {triggers.map((t, i) => (
                <li key={`${t.mode}-${i}`} title={t.needs} className="text-ink-primary">
                  {plain(triggerWords(t))}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="What it may spend">
          <Spend label="Today" spentMc={todaySpentMc} capMc={profile.max_daily_mc} />
          <p className="flex flex-wrap items-baseline justify-between gap-x-inline text-sm">
            <span className="text-ink-muted">In one run</span>
            <span className="tabular-nums text-ink-primary">
              {profile.max_cost_mc ? `At most ${money(profile.max_cost_mc)}` : "No limit"}
            </span>
          </p>
        </Section>
      </div>

      <Section
        title="About it"
        aside={
          <Button variant="ghost" size="sm" onClick={() => onManage("roster")}>
            Edit in Roster <ArrowUpRight className="size-3.5" aria-hidden />
          </Button>
        }
      >
        <Facts
          rows={[
            ["Trust", `${TRUST_WORDS[trust] ?? "Custom"} (${trust})`],
            ["Called by", plain(agentHierarchySummary(profile)).replace(/^Direct$/, "You and other agents")],
            ["How it ends", plain(`${agentLifecycleSummary(profile)}: ${agentLifecycleDetail(profile)}`)],
            ["Task type", profile.task_type],
            ["Model", profile.model ? code(profile.model) : "The default one"],
            ["Backup models", fallbacks.length > 0 && code(fallbacks.join(", then "))],
            ["Memory", code(agentScope(slug, profile.memory_scope))],
            ["Work folder", code(profile.workdir)],
            ["Handle", code(slug)],
          ]}
        />
      </Section>

      {lifecycle}
    </div>
  );
}
