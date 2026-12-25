// What starts this agent and what can reach it: its triggers, the messages that wake it, its
// schedules and standing orders, and its mailbox. The lists come from the shell; the only
// reads here answer a question about one row (`agent-wiring-probes.tsx`).
import { useState } from "react";
import { ArrowUpRight, Pause, Play, Trash2, Zap } from "lucide-react";
import { type NativeWritePath, type WritePath } from "@/app/api";
import { clip } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { Section } from "@/components/ui/v2/page";
import { TriggerChip } from "@/components/ui/v2/trigger-chip";
import { type ConfirmOptions } from "@/components/feedback";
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
import { ActionsMenu } from "./parts";
import { cadenceWords, plain, triggerWords, wakesOn } from "./words";

const MAIL_WORDS = {
  dm: ["A message for it", "Wakes when someone writes to this agent."],
  help: ["A call for help", "Wakes when an agent asks for help."],
  broadcast: ["A message to everyone", "Wakes when something is sent to all agents."],
} as const;

/** The three kinds of message that can wake it. The daemon's own refusal says why one cannot. */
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
  return (
    <Section title="Messages that wake it">
      <ul className="divide-y divide-line-subtle">
        {subjects.map((row) => {
          const bound = mailboxSubjectBinding(orders, row.subject);
          const [title, says] = MAIL_WORDS[row.kind];
          return (
            <li key={row.subject} className="flex flex-wrap items-center justify-between gap-x-block gap-y-field-gap py-inline">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink-primary">{title}</p>
                <p className="text-sm text-ink-muted" title={row.subject}>
                  {bound?.enabled ? `${says} Set up by “${bound.name || bound.id}”.` : bound ? `Paused: “${bound.name || bound.id}”.` : "Does not wake it."}
                </p>
                {!bound && armIssue && (
                  <p className="text-sm text-ink-muted">
                    {plain(armIssue)}.{" "}
                    {armOwner && (
                      <button
                        type="button"
                        className="rounded font-medium text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
                        aria-label={`Open parent agent ${armOwner}`}
                        onClick={() => openAgent(armOwner)}
                      >
                        Open {armOwner}
                      </button>
                    )}
                  </p>
                )}
              </div>
              {!bound && (
                <Button
                  size="sm"
                  disabled={busy || !!armIssue}
                  aria-label={`Arm ${row.label} mailbox wake for ${slug}`}
                  title={plain(armIssue) || `Create a standing order for ${row.subject}`}
                  onClick={() => onCreate(row.kind, row.subject)}
                >
                  Let it wake
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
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
    <div className="grid gap-section">
      <Section title="What wakes it">
        {triggers.length === 0 ? (
          <p className="text-sm text-ink-secondary">Nothing by itself. It works when you or another agent asks.</p>
        ) : (
          <ul className="grid gap-field-gap text-sm">
            {triggers.map((t, i) => (
              <li key={i} className="flex flex-wrap items-center gap-inline text-ink-primary">
                {plain(triggerWords(t))}
                <TriggerChip mode={t.mode} label={t.label} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      {schedules.length > 0 && (
        <Section title="Schedules">
          <ul className="divide-y divide-line-subtle">
            {schedules.map((s) => {
              const title = s.intent || agentScheduleBindingTitle(s, slug);
              return (
                <li key={s.id} className="py-inline">
                  <div className="flex items-start gap-inline">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1 text-sm font-medium text-ink-primary">
                        <span className="min-w-0 break-words" title={agentScheduleBindingTitle(s, slug)}>
                          {title}
                        </span>
                        {!s.enabled && <Badge>Paused</Badge>}
                      </p>
                      <p className="text-sm text-ink-muted">{plain(cadenceWords(s.cadence || s.mode || s.id))}</p>
                      <ScheduleForecast id={s.id} fallbackNext={s.next_run_unix} />
                    </div>
                    <ActionsMenu
                      of={`schedule ${title}`}
                      actions={[
                        { label: "Run now", icon: Play, disabled: busy, onSelect: () => onAction("/api/schedule/run", { id: s.id }, `ran ${s.id}`) },
                        {
                          label: s.enabled ? "Pause" : "Resume",
                          icon: s.enabled ? Pause : Play,
                          disabled: busy,
                          onSelect: () =>
                            onAction(
                              "/api/schedule/enable",
                              { id: s.id, enabled: s.enabled ? "false" : "true" },
                              s.enabled ? "paused" : "resumed",
                            ),
                        },
                        {
                          label: "Remove",
                          icon: Trash2,
                          danger: true,
                          disabled: busy,
                          onSelect: () =>
                            onAction("/api/schedule/remove", { id: s.id }, `removed ${s.id}`, {
                              confirm: {
                                title: "Remove this schedule?",
                                message: `It will stop for good: ${agentScheduleBindingTitle(s, slug)}, ${cadenceWords(s.cadence || s.mode || s.id)}.`,
                                confirmLabel: "Remove",
                                danger: true,
                              },
                            }),
                        },
                      ]}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <MailboxWakeSubjects
        slug={slug}
        orders={orders}
        busy={busy}
        armIssue={mailboxArmIssue}
        armOwner={mailboxArmOwner}
        onCreate={onCreateMailboxWake}
      />

      <Section
        title="Standing orders"
        aside={
          <Button variant="ghost" size="sm" onClick={() => onManage("standing")}>
            Manage standing orders <ArrowUpRight className="size-3.5" />
          </Button>
        }
      >
        {orders.length === 0 ? (
          <p className="text-sm text-ink-muted">None. A standing order tells an agent what to do every time something happens.</p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {orders.map((o) => {
              const name = o.name || o.id;
              return (
                <li key={o.id} className="py-inline">
                  <div className="flex items-start gap-inline">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1 text-sm font-medium text-ink-primary">
                        <span className="min-w-0 break-words">{name}</span>
                        {!o.enabled && <Badge>Paused</Badge>}
                      </p>
                      {(o.triggers || []).length > 0 && (
                        <p
                          className="text-sm text-ink-muted"
                          title={(o.triggers || []).map((t) => (t.type === "event" ? t.subject : t.schedule)).join(", ")}
                        >
                          {wakesOn(
                            (o.triggers || []).map((t) =>
                              t.type === "event"
                                ? { mode: "event" as const, label: t.subject || "" }
                                : { mode: "cron" as const, label: t.schedule || "" },
                            ),
                            3,
                          )}
                          {o.initiative?.mode === "act_or_ask" ? ", asks first when it may not act" : o.initiative?.mode ? `, ${o.initiative.mode.replace(/_/g, " ")}` : ""}
                        </p>
                      )}
                      {o.plan && <p className="mt-1 max-w-prose break-words text-sm text-ink-secondary">{clip(o.plan, 200)}</p>}
                      <button
                        type="button"
                        aria-expanded={why === o.id}
                        onClick={() => setWhy(why === o.id ? null : o.id)}
                        className="mt-1 rounded text-sm font-medium text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
                      >
                        {why === o.id ? "Hide history" : "When it fired"}
                      </button>
                      {why === o.id && <WhyHistory id={o.id} />}
                    </div>
                    <ActionsMenu
                      of={`standing order ${name}`}
                      actions={[
                        { label: "Fire now", icon: Zap, disabled: busy, onSelect: () => onAction("/api/standing/fire", { id: o.id }, `fired ${name}`) },
                        {
                          label: o.enabled ? "Pause" : "Resume",
                          icon: o.enabled ? Pause : Play,
                          disabled: busy,
                          onSelect: () =>
                            onAction(
                              "/api/standing/enable",
                              { id: o.id, enabled: o.enabled ? "false" : "true" },
                              o.enabled ? "paused" : "resumed",
                            ),
                        },
                        {
                          label: "Remove",
                          icon: Trash2,
                          danger: true,
                          disabled: busy,
                          onSelect: () =>
                            onAction("/api/standing/remove", { id: o.id }, `removed ${name}`, {
                              confirm: {
                                title: "Remove this standing order?",
                                message: `${name} will stop waking ${slug}.`,
                                confirmLabel: "Remove",
                                danger: true,
                              },
                            }),
                        },
                      ]}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <WiringComms
        slug={slug}
        messages={messages}
        escalations={escalations}
        wokeMessages={wokeMessages}
        onFocusRun={onFocusRun}
        onChanged={onChanged}
      />
    </div>
  );
}
