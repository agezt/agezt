// Is this agent well, can it be repaired, what was it refused, and what may it do. The first
// three are read here; the last is a form of its own (`agent-diag-capability.tsx`). The
// repair workbench is shared with the incident page.
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { postJSON } from "@/app/api";
import { clip, fmtDateTime, fmtWhen } from "@/app/utils";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/v2/controls";
import { LoadingState, Section } from "@/components/ui/v2/page";
import { useUI } from "@/components/feedback";
import { AgentRepair } from "@/components/AgentRepair";
import { IncidentBadges } from "@/components/IncidentBadges";
import { openIncident } from "@/lib/incidentnav";
import { type AgentProfile } from "@/lib/agentshared";
import {
  type AgentConfigOverrideSummary,
  type AgentHealthSnapshot,
  type AgentRepairSnapshot,
  type AgentRepairStatus,
  type RunLite,
} from "@/lib/agentdetail";
import {
  type AgentPermissionsSnapshot,
  type ApprovalDecision,
  type PolicyDecision,
  type PolicyStats,
  type ToolCatalogRow,
  type ToolInvocation,
} from "@/lib/agentdetailshared";
import { type WakeAccessSummary, agentManagedSubagent } from "@/lib/agentdetailcapability";
import { nextRepairStep, recoveryWords, repairStep } from "@/lib/repair";
import { Facts } from "./parts";
import { count, duration, plain, whenNext, whenPast } from "./words";
import { DiagCapabilityPanel } from "./agent-diag-capability";

export function AgentDiagPanel({
  slug,
  profile,
  posture,
  askPolicy,
  edictLevels,
  toolCatalog,
  agentPermissions,
  wakePolicy,
  denials,
  approvals,
  toolErrors,
  fail,
  health,
  overrides,
  repair,
  repairStatus,
  busy,
  runs,
  taskModelChain,
  nameOf = (slug) => slug,
  onChanged,
}: {
  slug: string;
  profile: AgentProfile;
  posture: PolicyStats | null;
  askPolicy: string | null;
  edictLevels: Record<string, string>;
  toolCatalog: ToolCatalogRow[] | null;
  agentPermissions: AgentPermissionsSnapshot | null;
  wakePolicy: WakeAccessSummary;
  denials: PolicyDecision[] | null;
  approvals: ApprovalDecision[] | null;
  toolErrors: ToolInvocation[] | null;
  fail?: RunLite;
  health: AgentHealthSnapshot;
  overrides: AgentConfigOverrideSummary;
  repair: AgentRepairSnapshot;
  repairStatus: AgentRepairStatus | null;
  busy: boolean;
  /** How many runs this agent has — the self-repair workbench's evidence count. */
  runs: number;
  /** The task type's routing chain, when the profile names one. */
  taskModelChain?: string[];
  /** An agent's name, from its slug. */
  nameOf?: (slug: string) => string;
  onChanged: () => void;
}) {
  const ui = useUI();
  const [repairing, setRepairing] = useState(false);
  const repairBlocked = profile.retired
    ? "Bring it back first. A retired agent is not repaired."
    : agentManagedSubagent(profile)
      ? "Only its manager can call it. Ask for the repair on the page of the manager."
      : "";
  async function requestRepair() {
    if (repairBlocked) return;
    setRepairing(true);
    try {
      const res = await postJSON("/api/agents/repair", {
        ref: slug,
        reason: `operator requested repair from ${slug} identity page`,
      });
      ui.toast(res.correlation_id ? `Repair accepted (${res.correlation_id})` : "Repair accepted", "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setRepairing(false);
    }
  }

  const latest = repairStatus?.history || [];
  // The daemon's own next step does not count a repair that is queued but not started.
  const onItsWay = (repairStatus?.inflight_count || 0) > 0 || ["queued", "routing_rollback_queued"].includes(repairStatus?.latest?.phase || "");
  const pct = (rate?: number | null) => (rate != null ? `${Math.round(rate * 100)}%` : undefined);

  return (
    <div className="grid gap-section">
      <Section title="Health">
        <div>
          <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1 text-sm">
            <Badge tone={health.state === "healthy" ? "good" : health.state === "retired" ? "neutral" : "bad"}>{plain(health.label)}</Badge>
            <span className="min-w-0 break-words text-ink-secondary">{plain(health.detail)}</span>
          </p>
          {(health.configIssues || []).length > 0 && (
            <ul className="mt-field-gap grid list-disc gap-1 pl-block text-sm text-status-bad">
              {(health.configIssues || []).slice(0, 4).map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}
        </div>
        <Facts
          rows={[
            ["Last failure", health.lastFailureMs ? whenPast(health.lastFailureMs) : fail?.started_unix_ms ? whenPast(fail.started_unix_ms) : undefined],
            ["Last failed run", fail && <code className="font-mono text-xs">{fail.correlation_id || "Not known"}</code>],
            ["Last active", !health.lastFailureMs && health.lastActiveMs ? whenPast(health.lastActiveMs) : undefined],
            ["Doctor", health.doctorAgent && nameOf(health.doctorAgent)],
            ["Repairs itself", health.selfRepairEnabled && "Yes"],
            ["Asks for help from", health.escalateTo && nameOf(health.escalateTo)],
          ]}
        />
      </Section>

      <AgentRepair
        slug={slug}
        profile={profile}
        fail={fail}
        denials={denials}
        toolErrors={toolErrors}
        runs={runs}
        configIssues={health.configIssues}
        problem={health.state === "healthy" || health.state === "retired" || health.state === "misconfigured" ? undefined : health.label}
        taskModelChain={taskModelChain}
        onApplied={onChanged}
      />

      <Accordion type="single" collapsible>
        <AccordionItem value="detail">
          <AccordionTrigger>
            How repairs went, and who can wake it
            <ChevronDown className="size-4 shrink-0 text-ink-muted" aria-hidden />
          </AccordionTrigger>
          <AccordionContent>
            <div className="grid gap-gutter pb-block">
              <div className="flex flex-wrap items-start justify-between gap-inline">
                <p className="min-w-0 max-w-prose flex-1 text-sm text-ink-secondary">
                  {repair.detail}
                </p>
                <Button
                  size="sm"
                  disabled={busy || repairing || !!repairBlocked}
                  onClick={requestRepair}
                  title={repairBlocked || "Ask a doctor to look at this agent"}
                >
                  Repair now
                </Button>
              </div>
              <Facts
                rows={[
                  ["Next step", repairStatus ? nextRepairStep(onItsWay ? { action: "wait_inflight" } : repairStatus.next_action, nameOf) || "Not known" : "Not read yet"],
                  ["When it fails", recoveryWords(profile, nameOf)],
                  ["Next try", repair.nextEligibleMs && repair.nextEligibleMs > Date.now() ? plain(whenNext(repair.nextEligibleMs)) : "Any time"],
                  ["Waits between tries", repairStatus?.cooldown_sec ? duration(`${repairStatus.cooldown_sec}s`) : undefined],
                  ["Running now", repairStatus?.inflight_count ? count(repairStatus.inflight_count, "repair") : undefined],
                ]}
              />
              {latest.length > 0 && (
                <ul aria-label="Past repairs" className="divide-y divide-line-subtle">
                  {latest.slice(0, 5).map((row, i) => (
                    <li key={`${row.seq || row.ts_unix_ms || i}-${row.phase || "event"}`} className="py-field-gap text-sm">
                      <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
                        <span className="min-w-0 break-words text-ink-primary">
                          {repairStep({ ...row, seq: row.seq || 0, title: row.phase || "", subject: "doctor.auto_repair", agent: slug }, nameOf)}
                        </span>
                        <IncidentBadges item={{ ...row, subject: "doctor.auto_repair" }} />
                        <time className="ml-auto text-xs text-ink-muted" title={fmtDateTime(row.ts_unix_ms)}>
                          {fmtWhen(row.ts_unix_ms)}
                        </time>
                      </p>
                      {row.reason && <p className="mt-0.5 break-words text-ink-secondary">{plain(row.reason)}</p>}
                      {row.error && <p className="mt-0.5 break-words text-status-bad">{row.error}</p>}
                      {(row.applied || []).length > 0 && <p className="mt-0.5 text-ink-muted">Changed {(row.applied || []).join(", ")}</p>}
                      {row.correlation_id && (
                        <p className="mt-0.5 text-xs text-ink-muted">
                          Run ID <code className="font-mono">{clip(row.correlation_id, 24)}</code>
                        </p>
                      )}
                      {(row.root_incident_id || row.incident_id) && (
                        <button
                          type="button"
                          onClick={() => {
                            const id = row.root_incident_id || row.incident_id;
                            if (id) openIncident(id);
                          }}
                          className="mt-0.5 rounded text-left font-medium text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
                          title="Everything that happened in this repair"
                        >
                          Open the repair
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div>
                <h3 className="text-sm font-medium text-ink-primary">Who can wake it</h3>
                <p className="mt-1 text-sm text-ink-secondary">
                  {plain(wakePolicy.status)}. {plain(wakePolicy.detail)}
                </p>
                <Facts
                  className="mt-field-gap"
                  rows={(
                    [
                      ["You", wakePolicy.operatorAllowed, ""],
                      ["A schedule", wakePolicy.scheduleAllowed, ""],
                      ["A channel", wakePolicy.channelAllowed, ""],
                      ["Another agent", wakePolicy.delegationAllowed, wakePolicy.delegationDetail],
                    ] as [string, boolean, string | undefined][]
                  ).map(([who, allowed, note]) => [
                    who,
                    <span key={who} className={allowed ? undefined : "text-status-bad"}>
                      {allowed ? "Yes" : "No"}
                      {note ? `, ${note}` : ""}
                    </span>,
                  ])}
                />
              </div>

              <div>
                <h3 className="text-sm font-medium text-ink-primary">The policy for all agents</h3>
                <Facts
                  className="mt-field-gap"
                  rows={[
                    ["When it must ask", askPolicy ? plain(askPolicy) : "Not known"],
                    ["Allowed", pct(posture?.allow_rate) ?? posture?.allowed ?? "Not known"],
                    ["Refused", pct(posture?.denial_rate) ?? "Not known"],
                    ["Never allowed", posture?.hard_denied ?? "Not known"],
                  ]}
                />
                <p className="mt-field-gap max-w-prose text-sm text-ink-muted">
                  An agent may use every tool that is not forbidden. Only what is listed under “What it was refused” was ever blocked.
                </p>
              </div>

              {(overrides.runtime.length > 0 || overrides.generic.length > 0) && (
                <div>
                  <h3 className="text-sm font-medium text-ink-primary">Settings of its own</h3>
                  <ul className="mt-field-gap grid gap-field-gap text-sm">
                    {overrides.runtime.map((row) => (
                      <li key={row.key}>
                        <code className="break-all font-mono text-xs text-ink-primary">
                          {row.key}={row.value}
                        </code>{" "}
                        <span className={row.valid ? "text-ink-muted" : "text-status-bad"}>{plain(row.valid ? row.effect : row.issue)}</span>
                      </li>
                    ))}
                  </ul>
                  {overrides.generic.length > 0 && (
                    <p className="mt-field-gap text-sm text-ink-muted">
                      {count(overrides.generic.length, "other setting")} for tools and plugins. The Mind tab lists them.
                    </p>
                  )}
                </div>
              )}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <Section title="What it was refused">
        <Evidence
          name="denials"
          rows={denials}
          loading="capability denials"
          none="Nothing was ever refused."
          title={(n) => `${count(n, "time")} it wanted something it may not do`}
          row={(d) => ({
            what: d.tool || d.capability || "Not known",
            why: d.reason || (d.hard_denied ? "Never allowed" : "Not allowed"),
            code: d.capability,
            badge: d.hard_denied ? { label: "Never allowed", tone: "bad" } : null,
            ms: d.ts_unix_ms,
          })}
        />
        <Evidence
          name="approvals"
          rows={approvals}
          loading="human approvals"
          none="It never had to ask you."
          title={(n) => `${count(n, "time")} it asked for permission`}
          row={(a) => ({
            what: a.tool || a.capability || "Not known",
            why: `${a.reason || ""}${a.resolved_by ? ` (${a.resolved_by})` : ""}`,
            code: a.capability,
            badge:
              a.status === "granted"
                ? { label: "Granted", tone: "good" }
                : { label: plain(a.status || "pending"), tone: a.status === "denied" || a.status === "timeout" ? "bad" : "warn" },
            ms: a.ts_unix_ms,
          })}
        />
        <Evidence
          name="tool-errors"
          rows={toolErrors}
          loading="tool errors"
          none="No tool failed."
          title={(n) => `${count(n, "time")} a tool failed`}
          row={(t) => ({ what: t.tool || "Not known", why: clip(t.output || "It gave no reason", 120), ms: t.ts_unix_ms, full: t.output })}
        />
      </Section>

      <DiagCapabilityPanel
        slug={slug}
        profile={profile}
        toolCatalog={toolCatalog}
        edictLevels={edictLevels}
        agentPermissions={agentPermissions}
        busy={busy}
        onChanged={onChanged}
      />
    </div>
  );
}

/** One list of evidence: loading, none, or a count that opens the newest forty. */
function Evidence<T>({
  name,
  rows,
  loading,
  none,
  title,
  row,
}: {
  name: string;
  rows: T[] | null;
  loading: string;
  none: string;
  title: (n: number) => string;
  row: (r: T) => { what: string; why?: string; code?: string; full?: string; badge?: { label: string; tone: BadgeTone } | null; ms?: number };
}) {
  if (!rows) return <LoadingState label={loading} className="min-h-0 justify-start" />;
  if (rows.length === 0) return <p className="text-sm text-ink-muted">{none}</p>;
  return (
    <Accordion type="single" collapsible>
      <AccordionItem value={name}>
        <AccordionTrigger>
          {title(rows.length)}
          <ChevronDown className="size-4 shrink-0 text-ink-muted" aria-hidden />
        </AccordionTrigger>
        <AccordionContent>
          <ul className="divide-y divide-line-subtle">
            {rows.slice(0, 40).map((r, i) => {
              const v = row(r);
              return (
                <li key={i} className="flex items-start gap-inline py-field-gap text-sm">
                  <span className="min-w-0 flex-1" title={v.full}>
                    <span className="text-ink-primary">{v.what}</span>
                    {v.why && <span className="block break-words text-ink-muted">{v.why}</span>}
                    {v.code && v.code !== v.what && <code className="font-mono text-xs text-ink-muted">{v.code}</code>}
                  </span>
                  {v.badge && <Badge tone={v.badge.tone}>{v.badge.label}</Badge>}
                  <time className="shrink-0 text-xs text-ink-muted" title={fmtDateTime(v.ms)}>
                    {fmtWhen(v.ms)}
                  </time>
                </li>
              );
            })}
          </ul>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
