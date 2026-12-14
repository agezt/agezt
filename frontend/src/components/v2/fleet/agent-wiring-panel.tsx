// V2-3e-7f — the Wiring panel, moved up out of `agentdetail/TriggersTab.tsx` and
// `agentdetail/comms.tsx`.
//
// WHY THIS TAB MOVES AS ONE SLICE
//
// The tab answers two halves of one question — "what starts this agent, and what
// can reach it". Triggers and mailbox are separate files in the feature because
// they grew separately, not because they are separate surfaces: the strip shows
// ONE tab for both (the declutter law the surface was built on), and the tab's
// badge already adds the three lists together. Both files have exactly one
// caller — the adapter — so both move, and both are deleted.
//
// WHAT THE SHELL ALREADY OWNS
//
// Nothing here reads a feed. The orders, the schedules, the triggers, the wake
// access and the mailbox are folded by the shell and handed down (V2-3e-7b), so
// the badge and the list under it are one answer. The two reads this tab DOES
// make are probes on a single row — "why did this order fire" and "when will this
// schedule fire next" — and they live together in `agent-wiring-probes.tsx`.
//
// THE HAND-OFFS
//
// Every write is the shell's (`onAction`), so the row that fired and the toast
// that reports it cannot disagree. Three destinations are outside this tab: the
// Standing page, the Board, and the Activity tab (a mailbox message's wake run
// opens there, through `onFocusRun`).
import { useState } from "react";
import {
  Anchor,
  ArrowUpRight,
  CalendarClock,
  Flame,
  LifeBuoy,
  Mail,
  Megaphone,
  Pause,
  Play,
  Trash2,
  Zap,
} from "lucide-react";
import { type NativeWritePath, type WritePath } from "@/app/api";
import { clip } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { EmptyState } from "@/components/ui/v2/page";
import { TriggerChip } from "@/components/ui/v2/trigger-chip";
import { type ConfirmOptions } from "@/components/ui/feedback";
import { openAgent } from "@/lib/agentnav";
import { type AgentProfile } from "@/lib/agentshared";
import { type AgentEscalation, type MailboxWakeRef } from "@/lib/agentdetail";
import { type AgentWakeAccess, type BoardMessage } from "@/lib/agentdetailshared";
import { agentManagedSubagent } from "@/lib/agentdetailcapability";
import {
  agentMailboxSubjects,
  mailboxSubjectBinding,
  mailboxWakeArmIssue,
} from "@/lib/agentdetailcomms";
import { agentScheduleBindingTitle } from "@/lib/agentdetaillifecycle";
import { type ApiOrder, type ApiSchedule, type FleetTrigger } from "@/lib/fleet";
import { ScheduleForecast, WhyHistory } from "./agent-wiring-probes";
import { WiringComms } from "./agent-wiring-comms";

/** The words a binding's state gets, in one place so two rows cannot differ. */
function armedWord(enabled: boolean): string {
  return enabled ? "armed" : "paused";
}

/**
 * The mailbox wake subjects.
 *
 * A subject is the daemon's own addressing scheme (dm, help, broadcast), and a
 * binding is the standing order that watches it. Three states, and each one is
 * something the operator can act on: armed (nothing to do), idle (arm it), and
 * refused (arm it, but the daemon's own refusal says why it cannot be armed —
 * a subagent whose parent does not allow it, for instance).
 */
function MailboxWakeSubjects({
  slug,
  orders,
  busy,
  armIssue,
  armOwner,
  onCreate,
}: {
  slug: string;
  orders: ApiOrder[];
  busy: boolean;
  armIssue: string;
  armOwner: string;
  onCreate: (kind: "dm" | "help" | "broadcast", subject: string) => void;
}) {
  const subjects = agentMailboxSubjects(slug);
  if (subjects.length === 0) return null;
  const icon = { dm: Mail, help: LifeBuoy, broadcast: Megaphone };
  return (
    <div className="rounded-control border border-line-subtle bg-surface-sunken/40 p-inline">
      <div className="mb-field-gap flex items-center gap-field-gap text-xs uppercase tracking-normal text-ink-muted">
        <Mail className="size-3" /> mailbox wake subjects
      </div>
      <div className="grid gap-field-gap md:grid-cols-3">
        {subjects.map((row) => {
          const bound = mailboxSubjectBinding(orders, row.subject);
          const Icon = icon[row.kind];
          return (
            <div
              key={row.subject}
              className="min-w-0 rounded-control border border-line-subtle bg-surface-raised px-field-gap py-1.5"
            >
              <div className="flex items-center gap-field-gap">
                <Icon className="size-3.5 text-ink-muted" />
                <span className="text-xs font-medium text-ink-primary">{row.label}</span>
                <Badge tone={bound?.enabled ? "good" : "neutral"}>
                  {bound?.enabled ? "armed" : "idle"}
                </Badge>
              </div>
              <div className="mt-field-gap truncate font-mono text-xs text-ink-muted">
                {row.subject}
              </div>
              {bound?.name && (
                <div className="mt-field-gap truncate text-xs text-ink-secondary">{bound.name}</div>
              )}
              {!bound && (
                <div className="mt-field-gap">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy || !!armIssue}
                    className="h-6 px-field-gap text-xs"
                    aria-label={`Arm ${row.label} mailbox wake for ${slug}`}
                    title={armIssue || `Create a standing order that wakes ${slug} on ${row.subject}`}
                    onClick={() => onCreate(row.kind, row.subject)}
                  >
                    <Zap className="size-3" /> Arm wake
                  </Button>
                  {armIssue && (
                    <div className="mt-field-gap flex flex-wrap items-center gap-field-gap text-xs text-ink-muted">
                      <span>{armIssue}</span>
                      {armOwner && (
                        <button
                          type="button"
                          className="font-mono text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                          aria-label={`Open parent agent ${armOwner}`}
                          onClick={() => openAgent(armOwner)}
                        >
                          Open {armOwner}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AgentWiringPanel({
  slug,
  profile,
  wakeAccess,
  orders,
  schedules,
  triggers,
  messages,
  escalations,
  wokeMessages,
  busy,
  onAction,
  onCreateMailboxWake,
  onManage,
  onFocusRun,
  onChanged,
}: {
  slug: string;
  profile: AgentProfile;
  wakeAccess?: AgentWakeAccess;
  orders: ApiOrder[];
  schedules: ApiSchedule[];
  triggers: FleetTrigger[];
  messages: BoardMessage[] | null;
  escalations: AgentEscalation[] | null;
  wokeMessages?: Record<string, MailboxWakeRef>;
  busy: boolean;
  onAction: (
    path: WritePath | NativeWritePath,
    params: Record<string, string>,
    success: string,
    opts?: { confirm?: ConfirmOptions },
  ) => void;
  onCreateMailboxWake: (kind: "dm" | "help" | "broadcast", subject: string) => void;
  onManage: (view: string) => void;
  onFocusRun: (correlationId: string | undefined) => void;
  onChanged: () => void;
}) {
  const [why, setWhy] = useState<string | null>(null);
  const mailboxArmIssue = mailboxWakeArmIssue(profile, wakeAccess);
  const mailboxArmOwner =
    wakeAccess?.manager ||
    (agentManagedSubagent(profile) ? profile.parent_agent || profile.owner_agent || "" : "");

  return (
    <div className="grid gap-block">
      <div className="rounded-control border border-line-subtle bg-surface-sunken/40 p-inline">
        <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">
          how this agent is triggered
        </div>
        <div className="flex flex-wrap gap-row-gap">
          {triggers.length === 0 ? (
            <span className="text-xs text-ink-muted">
              No automatic triggers — runs manually or via delegation.
            </span>
          ) : (
            triggers.map((t, i) => <TriggerChip key={i} mode={t.mode} label={t.label} />)
          )}
        </div>
      </div>

      <MailboxWakeSubjects
        slug={slug}
        orders={orders}
        busy={busy}
        armIssue={mailboxArmIssue}
        armOwner={mailboxArmOwner}
        onCreate={onCreateMailboxWake}
      />

      {/* What this agent WILL do next, from each binding schedule. */}
      {schedules.length > 0 && (
        <div>
          <div className="mb-field-gap flex items-center gap-field-gap text-xs uppercase tracking-normal text-ink-muted">
            <CalendarClock className="size-3" /> upcoming runs
          </div>
          <ul className="grid gap-row-gap">
            {schedules.map((s) => (
              <li
                key={s.id}
                className="rounded-control border border-line-subtle bg-surface-sunken/40 p-inline"
              >
                <div className="flex flex-wrap items-center gap-row-gap">
                  <Badge tone={s.enabled ? "good" : "neutral"}>{armedWord(s.enabled)}</Badge>
                  <span className="text-xs font-medium text-ink-primary">
                    {s.cadence || s.mode || s.id}
                  </span>
                  <span
                    className="inline-flex min-w-0 items-center gap-field-gap rounded-control bg-surface-raised px-field-gap py-0.5 text-xs text-ink-muted"
                    title={agentScheduleBindingTitle(s, slug)}
                  >
                    <span className="truncate">{agentScheduleBindingTitle(s, slug)}</span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    className="ml-auto"
                    aria-label={`Run schedule ${s.id}`}
                    title="Run now"
                    onClick={() => onAction("/api/schedule/run", { id: s.id }, `ran ${s.id}`)}
                  >
                    <Flame className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`${s.enabled ? "Pause" : "Resume"} schedule ${s.id}`}
                    title={s.enabled ? "Pause" : "Resume"}
                    onClick={() =>
                      onAction(
                        "/api/schedule/enable",
                        { id: s.id, enabled: s.enabled ? "false" : "true" },
                        s.enabled ? "paused" : "resumed",
                      )
                    }
                  >
                    {s.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Remove schedule ${s.id}`}
                    title="Remove this schedule binding"
                    onClick={() =>
                      onAction("/api/schedule/remove", { id: s.id }, `removed ${s.id}`, {
                        confirm: {
                          title: "Remove this schedule binding?",
                          message: `Schedule ${s.id} will stop: ${agentScheduleBindingTitle(s, slug)}.`,
                          confirmLabel: "Remove",
                          danger: true,
                        },
                      })
                    }
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
                <ScheduleForecast id={s.id} fallbackNext={s.next_run_unix} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="text-xs uppercase tracking-normal text-ink-muted">
        standing orders firing this agent
      </div>
      {orders.length === 0 ? (
        <EmptyState
          icon={Anchor}
          title="No standing orders bind this agent"
          description="Create a standing order in the Standing page and set it to run as this agent — cron or event triggered."
        />
      ) : (
        <ul className="grid gap-row-gap">
          {orders.map((o) => (
            <li
              key={o.id}
              className="rounded-control border border-line-subtle bg-surface-sunken/40 p-inline"
            >
              <div className="flex flex-wrap items-center gap-row-gap">
                <Badge tone={o.enabled ? "good" : "neutral"}>{armedWord(o.enabled)}</Badge>
                <span className="text-xs font-medium text-ink-primary">{o.name || o.id}</span>
                {o.initiative?.mode && (
                  <span className="text-xs text-ink-muted">· {o.initiative.mode}</span>
                )}
                <span className="ml-auto flex items-center gap-field-gap">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    title="Fire now"
                    onClick={() =>
                      onAction("/api/standing/fire", { id: o.id }, `fired ${o.name || o.id}`)
                    }
                  >
                    <Flame className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    title={o.enabled ? "Pause" : "Resume"}
                    onClick={() =>
                      onAction(
                        "/api/standing/enable",
                        { id: o.id, enabled: o.enabled ? "false" : "true" },
                        o.enabled ? "paused" : "resumed",
                      )
                    }
                  >
                    {o.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Remove standing order ${o.id}`}
                    title="Remove this standing order binding"
                    onClick={() =>
                      onAction("/api/standing/remove", { id: o.id }, `removed ${o.name || o.id}`, {
                        confirm: {
                          title: "Remove this standing order binding?",
                          message: `${o.name || o.id} will stop waking ${slug}.`,
                          confirmLabel: "Remove",
                          danger: true,
                        },
                      })
                    }
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </span>
              </div>
              <div className="mt-field-gap flex flex-wrap gap-field-gap">
                {(o.triggers || []).map((t, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-field-gap rounded-control border border-line-subtle bg-surface-raised px-field-gap py-0.5 text-xs text-ink-secondary"
                  >
                    {t.type === "event" ? (
                      <Zap className="size-2.5 text-ink-muted" />
                    ) : (
                      <CalendarClock className="size-2.5 text-ink-muted" />
                    )}
                    <span className="font-mono">{t.type === "event" ? t.subject : t.schedule}</span>
                  </span>
                ))}
              </div>
              {o.plan && (
                <div className="mt-field-gap text-xs text-ink-muted">{clip(o.plan, 200)}</div>
              )}
              <button
                type="button"
                onClick={() => setWhy(why === o.id ? null : o.id)}
                className="mt-field-gap text-xs text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                {why === o.id ? "hide history" : "firing history"}
              </button>
              {why === o.id && <WhyHistory id={o.id} />}
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button variant="ghost" size="sm" onClick={() => onManage("standing")}>
          Manage standing orders <ArrowUpRight className="size-3.5" />
        </Button>
      </div>

      <WiringComms
        slug={slug}
        messages={messages}
        escalations={escalations}
        wokeMessages={wokeMessages}
        onFocusRun={onFocusRun}
        onManage={onManage}
        onChanged={onChanged}
      />
    </div>
  );
}
