// V2-3e-7g — the Diagnostics panel, moved up out of `agentdetail/DiagTab.tsx`.
//
// WHY THIS TAB MOVES WHOLE
//
// Diagnostics is the surface's single raw escape hatch: the capability form,
// the health/wake/repair detail, the posture tiles, the runtime-policy overlay
// and the three evidence lists (denials, approvals, tool errors), with the
// self-repair workbench stacked under them. It reads nothing of its own — every
// fold arrives from the shell (7b) — and its only writes are the capability
// form's and the repair request below.
//
// WHAT IT TOOK WITH IT
//
// `agentdetail/CapabilityPanel.tsx` (603) and `agentdetail/capability.tsx` (25)
// had one caller each — this tab — so they ride along, the first as its own V2
// file (`agent-diag-capability.tsx`) and the second folded into it as a private
// card. `agentdetail/shared.tsx` held four helpers and this tab (through the
// capability panel) was the last importer of all four, so the file is retired
// with the slice and its helpers are re-drawn here on V2 primitives.
//
// WHAT DID NOT COME UP
//
// `components/AgentRepair.tsx` (446) is rendered inside this tab but is NOT
// part of it: the incident page renders it too, so it keeps its shared home
// and both layers import it from there.
//
// THE THREE FOLDS ARE REAL ACCORDIONS NOW
//
// The legacy `Disclosure` kept its children mounted while collapsed; the V2
// `Accordion` does not mount a closed panel at all. That is the same rule the
// Mind tab took in 7e ("an inactive facet is not in the DOM at all"), and it is
// why the fold's controls are only in the accessibility tree once it is open.
//
// THE WIRE DID NOT MOVE
//
// `/api/agents/repair`, its payload and every label, title and sentence below
// are the legacy strings verbatim.
import { useState } from "react";
import { AlertTriangle, ShieldCheck, Wrench, X } from "lucide-react";
import { postJSON } from "@/app/api";
import { cn, clip, fmtAgo, fmtDateTime, fmtTime } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/v2/controls";
import { LoadingState } from "@/components/ui/v2/page";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import { useUI } from "@/components/ui/feedback";
import { AgentRepair } from "@/components/AgentRepair";
import { openIncident } from "@/lib/incidentnav";
import { type AgentProfile } from "@/lib/agentshared";
import {
  incidentLineageLabel,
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
import { agentRepairCommandSummary, agentRepairDecisionSummary, agentRepairOperationsSummary } from "@/lib/agentdetaillifecycle";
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
  onChanged: () => void;
}) {
  const ui = useUI();
  const [repairing, setRepairing] = useState(false);
  const repairCommand = agentRepairCommandSummary(profile, repairStatus);
  const repairOperations = agentRepairOperationsSummary(profile, repairStatus);
  const repairDecision = agentRepairDecisionSummary(repairStatus);
  const repairBlocked = profile.retired
    ? "revive this agent before requesting repair"
    : agentManagedSubagent(profile)
      ? "managed sub-agent; request repair through its parent/owner"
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

  const healthTone = health.state === "healthy" ? "good" : health.state === "retired" ? "neutral" : "bad";
  const repairTone =
    repair.state === "completed" ? "good" : repair.state === "failed" ? "bad" : repair.state === "queued" ? "accent" : "neutral";

  return (
    <div className="grid gap-row-gap">
      <DiagCapabilityPanel
        slug={slug}
        profile={profile}
        toolCatalog={toolCatalog}
        edictLevels={edictLevels}
        agentPermissions={agentPermissions}
        busy={busy}
        onChanged={onChanged}
      />

      {/* Calm lead: one health line, always visible. The full wake-policy,
          health, repair, posture and override walls fold underneath — one click
          away, never flooding the tab by default. */}
      <div className="flex flex-wrap items-center gap-row-gap rounded-control border border-line-subtle bg-surface-sunken/60 px-inline py-row-gap text-[11px]">
        <Badge tone={healthTone}>{health.label}</Badge>
        <span className="min-w-0 flex-1 truncate text-ink-muted" title={health.detail}>
          {health.detail}
        </span>
      </div>

      <Accordion type="single" collapsible>
        <AccordionItem value="detail">
          <AccordionTrigger className="text-xs text-ink-muted">
            Health, policy &amp; repair detail
          </AccordionTrigger>
          <AccordionContent>
            <div className="grid gap-row-gap">
              <div className="rounded-control border border-line-subtle bg-surface-sunken/60 p-inline text-[11px]">
                <div className="mb-field-gap flex flex-wrap items-center gap-row-gap">
                  <Badge tone={wakePolicy.tone === "good" ? "good" : wakePolicy.tone === "bad" ? "bad" : "warn"}>
                    {wakePolicy.status}
                  </Badge>
                  <span className="text-ink-muted">{wakePolicy.detail}</span>
                </div>
                <div className="grid gap-field-gap sm:grid-cols-4">
                  <MiniPolicy label="operator" allowed={wakePolicy.operatorAllowed} />
                  <MiniPolicy label="schedule" allowed={wakePolicy.scheduleAllowed} />
                  <MiniPolicy label="channel" allowed={wakePolicy.channelAllowed} />
                  <MiniPolicy label="delegation" allowed={wakePolicy.delegationAllowed} note={wakePolicy.delegationDetail} />
                </div>
              </div>

              <div
                className={cn(
                  "rounded-control border p-inline text-[11px]",
                  health.state === "healthy"
                    ? "border-status-good/30 bg-status-good/5"
                    : health.state === "retired"
                      ? "border-line-subtle bg-surface-sunken/60"
                      : "border-status-bad/40 bg-status-bad/5",
                )}
              >
                <div className="flex flex-wrap items-center gap-row-gap">
                  <Badge tone={healthTone}>{health.label}</Badge>
                  {health.doctorAgent && (
                    <span className="text-ink-muted">
                      doctor{" "}
                      <span className="font-mono text-ink-secondary">{health.doctorAgent}</span>
                    </span>
                  )}
                  {health.selfRepairEnabled && <span className="text-ink-muted">self-repair on</span>}
                  {health.escalateTo && (
                    <span className="text-ink-muted">
                      escalate{" "}
                      <span className="font-mono text-ink-secondary">{health.escalateTo}</span>
                    </span>
                  )}
                  {health.lastFailureMs && (
                    <span className="ml-auto font-mono text-xs text-ink-muted">
                      last fail {fmtAgo(health.lastFailureMs)}
                    </span>
                  )}
                  {!health.lastFailureMs && health.lastActiveMs && (
                    <span className="ml-auto font-mono text-xs text-ink-muted">
                      last active {fmtAgo(health.lastActiveMs)}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-ink-muted">{health.detail}</div>
                {(health.configIssues || []).length > 0 && (
                  <ul className="mt-1 space-y-1 text-[11px] text-status-bad">
                    {(health.configIssues || []).slice(0, 4).map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div
                className={cn(
                  "rounded-control border p-inline text-[11px]",
                  repair.state === "completed"
                    ? "border-status-good/30 bg-status-good/5"
                    : repair.state === "failed"
                      ? "border-status-bad/40 bg-status-bad/5"
                      : repair.state === "queued"
                        ? "border-accent/40 bg-accent/5"
                        : "border-line-subtle bg-surface-sunken/60",
                )}
              >
                <div className="flex flex-wrap items-center gap-row-gap">
                  <Badge tone={repairTone}>{repair.label}</Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy || repairing || !!repairBlocked}
                    onClick={requestRepair}
                    title={repairBlocked || "Request a governed doctor/repair run for this agent"}
                  >
                    <Wrench className="size-3.5" aria-hidden /> Repair now
                  </Button>
                  {repairStatus?.cooldown_sec ? (
                    <span className="text-ink-muted">cooldown {repairStatus.cooldown_sec}s</span>
                  ) : null}
                  {repairStatus?.inflight_count ? (
                    <span className="text-ink-muted">{repairStatus.inflight_count} inflight</span>
                  ) : null}
                  {repair.nextEligibleMs && (
                    <span className="ml-auto font-mono text-xs text-ink-muted">
                      next eligible {fmtDateTime(repair.nextEligibleMs)}
                    </span>
                  )}
                </div>
                <div
                  className={cn(
                    "mt-row-gap rounded-control border px-inline py-field-gap",
                    repairOperations.tone === "good"
                      ? "border-status-good/30 bg-status-good/5"
                      : repairOperations.tone === "warn"
                        ? "border-status-warn/40 bg-status-warn/10"
                        : repairOperations.tone === "bad"
                          ? "border-status-bad/40 bg-status-bad/5"
                          : "border-line-subtle bg-surface-sunken/60",
                  )}
                >
                  <div
                    className={cn(
                      "text-xs font-semibold uppercase tracking-normal",
                      repairOperations.tone === "good"
                        ? "text-status-good"
                        : repairOperations.tone === "warn"
                          ? "text-status-warn"
                          : repairOperations.tone === "bad"
                            ? "text-status-bad"
                            : "text-ink-muted",
                    )}
                  >
                    Repair operations
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-muted" title={repairOperations.detail}>
                    <span className="font-medium text-ink-secondary">{repairOperations.label}</span>
                    {repairOperations.detail ? ` · ${repairOperations.detail}` : ""}
                  </div>
                </div>
                <div className="mt-row-gap grid gap-field-gap md:grid-cols-4">
                  <RepairCommandCell
                    label="next action"
                    value={`${repairDecision.label} · ${repairDecision.detail}`}
                    tone={repairDecision.tone}
                  />
                  <RepairCommandCell label="contract" value={repairCommand.contract} />
                  <RepairCommandCell
                    label="latest"
                    value={repairCommand.latest}
                    tone={repair.state === "failed" ? "bad" : repair.state === "completed" ? "good" : "muted"}
                  />
                  <RepairCommandCell
                    label="cooldown"
                    value={repairCommand.cooldown}
                    tone={repairCommand.cooldown === "eligible now" ? "good" : "warn"}
                  />
                </div>
                <div className="mt-1 text-ink-muted">{repair.detail}</div>
                {(repairStatus?.history || []).length > 0 && (
                  <ul className="mt-row-gap space-y-1.5">
                    {(repairStatus?.history || []).slice(0, 5).map((row, i) => (
                      <li
                        key={`${row.seq || row.ts_unix_ms || i}-${row.phase || "event"}`}
                        className="rounded-control border border-line-subtle bg-surface-sunken/60 p-inline"
                      >
                        <div className="flex flex-wrap items-center gap-row-gap">
                          <Badge
                            tone={
                              row.phase === "completed"
                                ? "good"
                                : row.phase === "failed"
                                  ? "bad"
                                  : row.phase === "queued"
                                    ? "accent"
                                    : "neutral"
                            }
                          >
                            {row.phase || "event"}
                          </Badge>
                          {row.mode ? (
                            <Badge tone="neutral">{row.mode === "degraded" ? "doctor" : "config"}</Badge>
                          ) : null}
                          {row.correlation_id ? (
                            <span className="font-mono text-xs text-ink-muted">{clip(row.correlation_id, 24)}</span>
                          ) : null}
                          <span className="ml-auto font-mono text-xs text-ink-muted">{fmtTime(row.ts_unix_ms)}</span>
                        </div>
                        {row.reason && <div className="mt-1 text-ink-muted">{row.reason}</div>}
                        {incidentLineageLabel(row) && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              row.root_incident_id
                                ? openIncident(row.root_incident_id)
                                : row.incident_id
                                  ? openIncident(row.incident_id)
                                  : undefined
                            }
                            className="mt-1 text-xs uppercase tracking-normal text-ink-muted"
                            title="Open this repair incident"
                          >
                            {incidentLineageLabel(row)}
                          </Button>
                        )}
                        {row.error && <div className="mt-1 text-status-bad">{row.error}</div>}
                        {(row.applied || []).length > 0 && (
                          <div className="mt-1 text-ink-muted">applied {(row.applied || []).join(", ")}</div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* posture */}
              <StatGrid>
                <StatTile icon={ShieldCheck} label="ask policy" value={askPolicy || "—"} />
                <StatTile
                  icon={ShieldCheck}
                  label="allowed"
                  value={
                    posture?.allow_rate != null
                      ? `${Math.round(posture.allow_rate * 100)}%`
                      : (posture?.allowed ?? "—")
                  }
                  tone="accent"
                />
                <StatTile
                  icon={AlertTriangle}
                  label="denial rate"
                  value={
                    posture?.denial_rate != null ? `${Math.round(posture.denial_rate * 100)}%` : "—"
                  }
                />
                <StatTile icon={X} label="hard-denied" value={posture?.hard_denied ?? "—"} />
              </StatGrid>
              <p className="text-xs text-ink-muted">
                Capabilities default to <span className="text-status-good">allow</span> — only the denials below
                were ever blocked. This agent can use any tool that isn&apos;t explicitly restricted.
              </p>

              {(overrides.runtime.length > 0 || overrides.generic.length > 0) && (
                <div className="rounded-control border border-line-subtle bg-surface-sunken/60 p-inline">
                  <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">
                    runtime policy overlay
                  </div>
                  {overrides.runtime.length === 0 ? (
                    <div className="text-[11px] text-ink-muted">
                      no known runtime knob is overridden; only generic agent config keys are set
                    </div>
                  ) : (
                    <ul className="space-y-1.5">
                      {overrides.runtime.map((row) => (
                        <li key={row.key} className="rounded-control border border-line-subtle bg-surface-sunken/60 p-inline text-[11px]">
                          <div className="flex flex-wrap items-center gap-row-gap">
                            <span className="font-mono text-ink-secondary">{row.key}</span>
                            <Badge tone={row.valid ? "accent" : "bad"}>{row.valid ? row.label : "invalid"}</Badge>
                            <span className="font-mono text-ink-muted">{row.value}</span>
                          </div>
                          <div className={cn("mt-1 text-ink-muted", !row.valid && "text-status-bad")}>
                            {row.valid ? row.effect : row.issue}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {overrides.generic.length > 0 && (
                    <div className="mt-row-gap text-[11px] text-ink-muted">
                      {overrides.generic.length} generic agent config key(s) are also present and may affect
                      config-aware tools/plugins.
                    </div>
                  )}
                </div>
              )}

              {fail && (
                <div className="rounded-control border border-status-bad/40 bg-status-bad/5 p-inline text-[11px]">
                  <span className="font-medium text-status-bad">Last failed run:</span>{" "}
                  <span className="font-mono text-ink-muted">{clip(fail.correlation_id || "run", 60)}</span>{" "}
                  · {fail.started_unix_ms ? fmtTime(fail.started_unix_ms) : "—"}
                </div>
              )}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* denied capabilities — the healthy "nothing denied" state stays plain;
          a non-empty list folds behind its count so it never floods the page. */}
      <div>
        {!denials ? (
          <>
            <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">capability denials</div>
            <LoadingState label="capability denials" />
          </>
        ) : denials.length === 0 ? (
          <div className="text-[11px] text-ink-muted">no capability was denied to this agent</div>
        ) : (
          <Accordion type="single" collapsible>
            <AccordionItem value="denials">
              <AccordionTrigger className="text-xs uppercase tracking-normal text-ink-muted">
                {denials.length} capability denial{denials.length === 1 ? "" : "s"}
              </AccordionTrigger>
              <AccordionContent>
                <ul className="space-y-1">
                  {denials.slice(0, 40).map((d, i) => (
                    <li key={i} className="flex items-start gap-row-gap text-[11px]">
                      <span
                        className={cn(
                          "rounded-control px-field-gap py-0.5 font-mono text-xs",
                          d.hard_denied ? "bg-status-bad/15 text-status-bad" : "bg-surface-sunken text-ink-secondary",
                        )}
                      >
                        {d.capability || "?"}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink-muted" title={d.reason}>
                        {d.tool ? `${d.tool} — ` : ""}
                        {d.reason || (d.hard_denied ? "hard-denied" : "denied")}
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-xs text-ink-muted opacity-70">
                        {fmtTime(d.ts_unix_ms)}
                      </span>
                    </li>
                  ))}
                </ul>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}
      </div>

      {/* approvals — human gates are the positive/negative counterpart to policy denials. */}
      <div>
        {!approvals ? (
          <>
            <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">human approvals</div>
            <LoadingState label="human approvals" />
          </>
        ) : approvals.length === 0 ? (
          <div className="text-[11px] text-ink-muted">
            no human approval request is attributed to this agent
          </div>
        ) : (
          <Accordion type="single" collapsible>
            <AccordionItem value="approvals">
              <AccordionTrigger className="text-xs uppercase tracking-normal text-ink-muted">
                {approvals.length} human approval{approvals.length === 1 ? "" : "s"}
              </AccordionTrigger>
              <AccordionContent>
                <ul className="space-y-1">
                  {approvals.slice(0, 40).map((a, i) => (
                    <li key={a.approval_id || i} className="flex items-start gap-row-gap text-[11px]">
                      <span
                        className={cn(
                          "rounded-control px-field-gap py-0.5 font-mono text-xs",
                          a.status === "granted"
                            ? "bg-status-good/15 text-status-good"
                            : a.status === "denied" || a.status === "timeout"
                              ? "bg-status-bad/15 text-status-bad"
                              : "bg-status-warn/15 text-status-warn",
                        )}
                      >
                        {a.status || "pending"}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink-muted" title={a.reason}>
                        {a.capability || a.tool || "capability"}
                        {a.tool ? ` · ${a.tool}` : ""}
                        {a.reason ? ` — ${a.reason}` : ""}
                        {a.resolved_by ? ` (${a.resolved_by})` : ""}
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-xs text-ink-muted opacity-70">
                        {fmtTime(a.ts_unix_ms)}
                      </span>
                    </li>
                  ))}
                </ul>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}
      </div>

      {/* tool errors */}
      <div>
        {!toolErrors ? (
          <>
            <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">tool errors</div>
            <LoadingState label="tool errors" />
          </>
        ) : toolErrors.length === 0 ? (
          <div className="text-[11px] text-ink-muted">no tool errors recorded for this agent</div>
        ) : (
          <Accordion type="single" collapsible>
            <AccordionItem value="tool-errors">
              <AccordionTrigger className="text-xs uppercase tracking-normal text-ink-muted">
                {toolErrors.length} tool error{toolErrors.length === 1 ? "" : "s"}
              </AccordionTrigger>
              <AccordionContent>
                <ul className="space-y-1">
                  {toolErrors.slice(0, 40).map((t, i) => (
                    <li key={i} className="flex items-start gap-row-gap text-[11px]">
                      <span className="rounded-control bg-status-bad/15 px-field-gap py-0.5 font-mono text-xs text-status-bad">
                        {t.tool || "?"}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink-muted" title={t.output}>
                        {clip(t.output || "error", 120)}
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-xs text-ink-muted opacity-70">
                        {fmtTime(t.ts_unix_ms)}
                      </span>
                    </li>
                  ))}
                </ul>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}
      </div>

      {/* The self-repair workbench stays in `components/AgentRepair.tsx` — the
          incident page renders it too, so this tab imports it rather than
          owning a second copy. */}
      <AgentRepair
        slug={slug}
        profile={profile}
        fail={fail}
        denials={denials}
        toolErrors={toolErrors}
        runs={runs}
        configIssues={health.configIssues}
        taskModelChain={taskModelChain}
        onApplied={onChanged}
      />
    </div>
  );
}

// ───────────────────────────── sub-views ─────────────────────────────

function MiniPolicy({ label, allowed, note }: { label: string; allowed: boolean; note?: string }) {
  return (
    <div className="rounded-control border border-line-subtle bg-surface-raised px-inline py-field-gap">
      <div className="flex items-center gap-field-gap">
        <Badge tone={allowed ? "good" : "bad"}>{allowed ? "allowed" : "blocked"}</Badge>
        <span className="text-xs font-semibold uppercase tracking-normal text-ink-muted">{label}</span>
      </div>
      {note && (
        <div className="mt-field-gap truncate text-xs text-ink-muted" title={note}>
          {note}
        </div>
      )}
    </div>
  );
}

function RepairCommandCell({
  label,
  value,
  tone = "muted",
}: {
  label: string;
  value: string;
  tone?: "good" | "bad" | "warn" | "muted" | "accent";
}) {
  return (
    <div
      title={value}
      className={cn(
        "min-w-0 rounded-control border border-line-subtle bg-surface-sunken/60 px-inline py-field-gap",
        tone === "good" && "border-status-good/30 bg-status-good/5",
        tone === "bad" && "border-status-bad/30 bg-status-bad/5",
        tone === "warn" && "border-status-warn/40 bg-status-warn/10",
        tone === "accent" && "border-accent/40 bg-accent/5",
      )}
    >
      <div className="text-xs font-semibold uppercase tracking-normal text-ink-muted">{label}</div>
      <div
        className={cn(
          "mt-0.5 truncate text-[11px] text-ink-secondary",
          tone === "good" && "text-status-good",
          tone === "bad" && "text-status-bad",
          tone === "warn" && "text-status-warn",
          tone === "accent" && "text-accent",
        )}
      >
        {value}
      </div>
    </div>
  );
}
