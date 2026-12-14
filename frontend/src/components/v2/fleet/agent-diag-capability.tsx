// V2-3e-7g — the Diagnostics tab's capability control, moved up out of
// `agentdetail/CapabilityPanel.tsx`.
//
// WHY THIS FILE EXISTS
//
// The Diagnostics tab was two files stacked: the diagnostics itself and the
// capability control panel that owns the identity's policy form. The second
// file had exactly one caller (the first), so it rides with its caller and
// stays its own file — the same rule V2-3e-7f used for the Wiring tab's two
// halves.
//
// WHAT COULD NOT MOVE AS IT STOOD
//
// The legacy file was drawn on the legacy primitive layer (`components/ui/button`,
// `badge`, `skeleton`, `feedback`) and on the legacy vocabulary (`bg-panel`,
// `text-muted`, `border-border`). A `components/v2/**` surface may not import
// either (`src/ds.v2.test.ts`, `src/tokens.v2.test.ts`), so the form is redrawn
// on the V2 primitives: the option grid is the Radix `ToggleGroup` (a radiogroup
// of radios, the same shape the Mind tab's pickers took in 7e), the two toggles
// are the Radix `Switch`, the fields are `Field`, the two tables are the shared
// `Table`, and every `SkeletonList` became `LoadingState`.
//
// THE WIRE DID NOT MOVE
//
// `/api/agents/capabilities` and `/api/configcenter/access`, their payloads,
// the four presets and every toast are the legacy strings verbatim.
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCheck,
  Clock,
  Flame,
  HardDrive,
  Megaphone,
  ShieldCheck,
  Trash2,
  Waypoints,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { Switch, ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import { Field } from "@/components/ui/v2/field";
import { LoadingState } from "@/components/ui/v2/page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { useUI } from "@/components/ui/feedback";
import { type AgentProfile } from "@/lib/agentshared";
import { type AgentConfigPermissionRow, type AgentPermissionsSnapshot, type ToolCatalogRow } from "@/lib/agentdetailshared";
import {
  HIGH_IMPACT_LOCKDOWN_TOOLS,
  addCsvItem,
  addCsvItems,
  addListItem,
  configAccessDetail,
  configAccessLabel,
  configOverridesText,
  effectiveToolPermissions,
  mcToUsdInput,
  normalizeNoiseToolPolicy,
  parseConfigOverridesText,
  permissionRowFromSnapshot,
  removeCsvItem,
  removeCsvItems,
  removeListItem,
  toolPolicyOverlap,
  usdToMcInput,
  workflowToolAccessSummary,
  type WorkflowToolAccessSummary,
} from "@/lib/agentdetailcapability";
import { splitCsv } from "@/lib/agentshared";
import { highImpactToolNames } from "@/lib/fleet";

/** The input skin — one class string for every text field in the panel. */
const INPUT_CLASS =
  "rounded-control border border-line-control bg-surface-sunken px-row-gap py-1 text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

export function DiagCapabilityPanel({
  slug,
  profile,
  toolCatalog,
  edictLevels,
  agentPermissions,
  busy,
  onChanged,
}: {
  slug: string;
  profile: AgentProfile;
  toolCatalog: ToolCatalogRow[] | null;
  edictLevels: Record<string, string>;
  agentPermissions: AgentPermissionsSnapshot | null;
  busy: boolean;
  onChanged: () => void;
}) {
  const ui = useUI();
  const [trust, setTrust] = useState<AgentProfile["trust_ceiling"]>(profile.trust_ceiling || "L4");
  const [allow, setAllow] = useState((profile.tool_allow || []).join(", "));
  const [deny, setDeny] = useState((profile.tool_deny || []).join(", "));
  const [config, setConfig] = useState(configOverridesText(profile.config_overrides));
  const [memoryScope, setMemoryScope] = useState(profile.memory_scope || "");
  const [workdir, setWorkdir] = useState(profile.workdir || "");
  const [maxCost, setMaxCost] = useState(mcToUsdInput(profile.max_cost_mc));
  const [maxDaily, setMaxDaily] = useState(mcToUsdInput(profile.max_daily_mc));
  const [silentOnSuccess, setSilentOnSuccess] = useState(!!profile.noise_policy?.silent_on_success);
  const [disableMemoryWrites, setDisableMemoryWrites] = useState(!!profile.noise_policy?.disable_memory_writes);
  const [notifySeverity, setNotifySeverity] = useState<
    NonNullable<NonNullable<AgentProfile["noise_policy"]>["min_notify_severity"]>
  >(profile.noise_policy?.min_notify_severity || "info");
  const [notifyCooldown, setNotifyCooldown] = useState(String(profile.noise_policy?.min_notify_interval_sec || 0));
  const [saving, setSaving] = useState(false);
  const draftAllow = splitCsv(allow);
  const draftDeny = splitCsv(deny);
  const draftProfile = useMemo(
    () => ({
      ...profile,
      trust_ceiling: trust,
      tool_allow: draftAllow,
      tool_deny: draftDeny,
      memory_scope: memoryScope,
      workdir,
    }),
    [draftAllow, draftDeny, memoryScope, profile, trust, workdir],
  );
  const effective = useMemo(
    () =>
      toolCatalog && toolCatalog.length > 0
        ? effectiveToolPermissions(toolCatalog, draftProfile, edictLevels)
        : agentPermissions?.permissions
          ? agentPermissions.permissions.map(permissionRowFromSnapshot)
          : [],
    [agentPermissions, draftProfile, edictLevels, toolCatalog],
  );
  const configEntries = useMemo(
    () => [...(agentPermissions?.config_entries || [])].sort((a, b) => a.key.localeCompare(b.key)),
    [agentPermissions],
  );
  const highImpactLockdownTools = useMemo(() => {
    const names =
      effective.length > 0
        ? [...HIGH_IMPACT_LOCKDOWN_TOOLS, ...effective.map((row) => row.name)]
        : HIGH_IMPACT_LOCKDOWN_TOOLS;
    return highImpactToolNames(names, HIGH_IMPACT_LOCKDOWN_TOOLS.length);
  }, [effective]);

  useEffect(() => {
    setTrust(profile.trust_ceiling || "L4");
    setAllow((profile.tool_allow || []).join(", "));
    setDeny((profile.tool_deny || []).join(", "));
    setConfig(configOverridesText(profile.config_overrides));
    setMemoryScope(profile.memory_scope || "");
    setWorkdir(profile.workdir || "");
    setMaxCost(mcToUsdInput(profile.max_cost_mc));
    setMaxDaily(mcToUsdInput(profile.max_daily_mc));
    setSilentOnSuccess(!!profile.noise_policy?.silent_on_success);
    setDisableMemoryWrites(!!profile.noise_policy?.disable_memory_writes);
    setNotifySeverity(profile.noise_policy?.min_notify_severity || "info");
    setNotifyCooldown(String(profile.noise_policy?.min_notify_interval_sec || 0));
  }, [profile]);

  async function save() {
    const policyTools = normalizeNoiseToolPolicy(draftAllow, draftDeny, disableMemoryWrites);
    const overlap = toolPolicyOverlap(policyTools.allow, policyTools.deny);
    if (overlap) {
      ui.toast(`Tool ${overlap} cannot be both allowed and denied`, "error");
      return;
    }
    const parsed = parseConfigOverridesText(config);
    if (typeof parsed === "string") {
      ui.toast(parsed, "error");
      return;
    }
    const maxCostMc = usdToMcInput(maxCost);
    if (maxCostMc === null) {
      ui.toast("Max/run must be a dollar amount like 0.05", "error");
      return;
    }
    const maxDailyMc = usdToMcInput(maxDaily);
    if (maxDailyMc === null) {
      ui.toast("Max/day must be a dollar amount like 0.50", "error");
      return;
    }
    setSaving(true);
    try {
      await postJSON("/api/agents/capabilities", {
        ref: slug,
        trust_ceiling: trust,
        tool_allow: policyTools.allow,
        tool_deny: policyTools.deny,
        memory_scope: memoryScope.trim(),
        workdir: workdir.trim(),
        max_cost_mc: maxCostMc,
        max_daily_mc: maxDailyMc,
        noise_policy: {
          silent_on_success: silentOnSuccess,
          disable_memory_writes: disableMemoryWrites,
          min_notify_severity: notifySeverity,
          min_notify_interval_sec: Math.max(0, Number.parseInt(notifyCooldown || "0", 10) || 0),
        },
        config_overrides: parsed,
      });
      ui.toast(`${slug} capability policy updated`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  function allowTool(name: string) {
    setAllow(addCsvItem(allow, name));
    setDeny(removeCsvItem(deny, name));
  }

  function denyTool(name: string) {
    setDeny(addCsvItem(deny, name));
    setAllow(removeCsvItem(allow, name));
  }

  function clearTool(name: string) {
    setAllow(removeCsvItem(allow, name));
    setDeny(removeCsvItem(deny, name));
  }

  function applyQuietSystemPreset() {
    setTrust((current) => (current === "L4" ? "L2" : current));
    setMemoryScope((current) => current.trim() || `system/${slug}`);
    setWorkdir((current) => current.trim() || `system/${slug}`);
    setMaxCost("0.05");
    setMaxDaily("0.05");
    setSilentOnSuccess(true);
    setDisableMemoryWrites(true);
    setNotifySeverity("warning");
    setNotifyCooldown("28800");
  }

  function applyRestrictedWorkerPreset() {
    setTrust("L2");
    setAllow("memory, notify");
    setDeny("");
    setWorkdir((current) => current.trim() || `agents/${slug}`);
    setMaxCost("0.25");
    setMaxDaily("1");
    setSilentOnSuccess(true);
    setDisableMemoryWrites(true);
    setNotifySeverity("warning");
    setNotifyCooldown("3600");
  }

  function applyHighImpactLockdownPreset() {
    setTrust((current) => (current === "L4" ? "L2" : current));
    setAllow(removeCsvItems(allow, highImpactLockdownTools));
    setDeny(addCsvItems(deny, highImpactLockdownTools));
    setSilentOnSuccess(true);
    setNotifySeverity("warning");
    setNotifyCooldown((current) => {
      const seconds = Number.parseInt(current || "0", 10) || 0;
      return String(Math.max(seconds, 3600));
    });
  }

  function applyOpenLabPreset() {
    setTrust("L4");
    setAllow("");
    setDeny("");
    setMaxCost("");
    setMaxDaily("");
    setSilentOnSuccess(false);
    setDisableMemoryWrites(false);
    setNotifySeverity("info");
    setNotifyCooldown("0");
  }

  async function updateConfigAccess(row: AgentConfigPermissionRow, mode: "allow" | "exclude" | "clear") {
    const allowed = row.allowed_agents || [];
    const excluded = row.excluded_agents || [];
    const nextAllowed =
      mode === "allow" ? addListItem(allowed, slug) : removeListItem(allowed, slug);
    const nextExcluded =
      mode === "exclude" ? addListItem(excluded, slug) : removeListItem(excluded, slug);
    setSaving(true);
    try {
      await postJSON("/api/configcenter/access", {
        key: row.key,
        allowed_agents: nextAllowed,
        excluded_agents: nextExcluded,
      });
      ui.toast(`${row.key} access updated for ${slug}`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-control border border-accent/30 bg-accent/5 p-inline">
      <div className="mb-field-gap flex flex-wrap items-center gap-row-gap">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-accent">
            <ShieldCheck className="size-3" aria-hidden /> Capability control
          </div>
          <div className="mt-field-gap text-[11px] text-ink-muted">
            Tool access, trust ceiling, spend caps, memory scope, and runtime config for this identity.
          </div>
        </div>
        <Button size="sm" disabled={busy || saving} onClick={save}>
          <Wrench className="size-3.5" aria-hidden /> Save
        </Button>
      </div>
      <div className="grid gap-row-gap md:grid-cols-3">
        <div className="md:col-span-1">
          <DiagChoice
            label="Trust ceiling"
            value={trust || "L4"}
            onChange={(level) => setTrust(level as AgentProfile["trust_ceiling"])}
            options={[
              { value: "L4", label: "L4", detail: "allow", icon: <ShieldCheck className="size-3.5" aria-hidden /> },
              { value: "L3", label: "L3", detail: "ask scoped", icon: <ShieldCheck className="size-3.5" aria-hidden /> },
              { value: "L2", label: "L2", detail: "ask first", icon: <AlertTriangle className="size-3.5" aria-hidden /> },
              { value: "L1", label: "L1", detail: "ask always", icon: <AlertCircle className="size-3.5" aria-hidden /> },
              { value: "L0", label: "L0", detail: "deny", icon: <XCircle className="size-3.5" aria-hidden /> },
            ]}
          />
        </div>
        <Field id="diag-tool-allow" label="Tool allow">
          <input
            value={allow}
            onChange={(e) => setAllow(e.target.value)}
            placeholder="shell, memory, mcp_fake_greet"
            className={INPUT_CLASS}
          />
        </Field>
        <Field id="diag-tool-deny" label="Tool deny">
          <input
            value={deny}
            onChange={(e) => setDeny(e.target.value)}
            placeholder="notify, shell"
            className={INPUT_CLASS}
          />
        </Field>
      </div>
      <div className="mt-row-gap flex flex-wrap items-center gap-field-gap rounded-control border border-line-subtle bg-surface-sunken/60 px-inline py-field-gap">
        <span className="mr-1 text-xs font-semibold uppercase tracking-normal text-ink-muted">Policy presets</span>
        <Button type="button" variant="ghost" size="sm" onClick={applyQuietSystemPreset} title="Apply quiet guardian defaults">
          <Megaphone className="size-3.5" aria-hidden /> Quiet system preset
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={applyRestrictedWorkerPreset}
          title="Allow only memory/notify with quiet output"
        >
          <ShieldCheck className="size-3.5" aria-hidden /> Restricted worker preset
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={applyHighImpactLockdownPreset}
          title={`Deny high-impact tools: ${highImpactLockdownTools.join(", ")}`}
        >
          <ShieldCheck className="size-3.5" aria-hidden /> High-impact lockdown
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={applyOpenLabPreset}
          title="Clear agent-specific tool restrictions"
        >
          <Wrench className="size-3.5" aria-hidden /> Open lab preset
        </Button>
      </div>
      <div className="mt-row-gap grid gap-row-gap md:grid-cols-[1fr_1fr_12rem_12rem]">
        <div className="flex items-center gap-row-gap rounded-control border border-line-subtle bg-surface-raised px-inline py-row-gap">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-surface-sunken">
            <ShieldCheck className={cn("size-4", silentOnSuccess ? "text-status-good" : "text-ink-muted")} aria-hidden />
          </span>
          <div className="flex min-w-0 flex-col">
            <label htmlFor="diag-silent-on-success" className="text-xs font-medium text-ink-primary">
              Silent on success
            </label>
            <span className="text-xs text-ink-muted">suppress OK logs</span>
          </div>
          <Switch
            id="diag-silent-on-success"
            className="ml-auto"
            checked={silentOnSuccess}
            onCheckedChange={setSilentOnSuccess}
          />
        </div>
        <div className="flex items-center gap-row-gap rounded-control border border-line-subtle bg-surface-raised px-inline py-row-gap">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-surface-sunken">
            <HardDrive className={cn("size-4", disableMemoryWrites ? "text-status-warn" : "text-ink-muted")} aria-hidden />
          </span>
          <div className="flex min-w-0 flex-col">
            <label htmlFor="diag-memory-writes" className="text-xs font-medium text-ink-primary">
              Memory writes
            </label>
            <span className="text-xs text-ink-muted">{disableMemoryWrites ? "blocked" : "allowed"}</span>
          </div>
          <Switch
            id="diag-memory-writes"
            className="ml-auto"
            checked={disableMemoryWrites}
            onCheckedChange={setDisableMemoryWrites}
          />
        </div>
        <DiagChoice
          label="Notify level"
          value={notifySeverity}
          onChange={setNotifySeverity}
          options={[
            { value: "info", label: "Info", detail: "all notifications", icon: <Megaphone className="size-3.5" aria-hidden /> },
            { value: "warning", label: "Warning", detail: "warn and critical", icon: <AlertTriangle className="size-3.5" aria-hidden /> },
            { value: "critical", label: "Critical", detail: "critical only", icon: <Flame className="size-3.5" aria-hidden /> },
          ]}
        />
        <Field
          id="diag-notify-cooldown"
          label={
            <span className="flex items-center gap-field-gap">
              <Clock className="size-3" aria-hidden /> Cooldown (sec)
            </span>
          }
        >
          <input
            type="number"
            min={0}
            value={notifyCooldown}
            onChange={(e) => setNotifyCooldown(e.target.value)}
            className={cn(INPUT_CLASS, "font-mono")}
          />
        </Field>
      </div>
      <div className="mt-row-gap grid gap-row-gap md:grid-cols-4">
        <Field id="diag-memory-scope" label="Memory scope">
          <input
            value={memoryScope}
            onChange={(e) => setMemoryScope(e.target.value)}
            placeholder={`agent/${slug}`}
            className={cn(INPUT_CLASS, "font-mono")}
          />
        </Field>
        <Field id="diag-workdir" label="Workspace subdir">
          <input
            value={workdir}
            onChange={(e) => setWorkdir(e.target.value)}
            placeholder={`agents/${slug}`}
            className={cn(INPUT_CLASS, "font-mono")}
          />
        </Field>
        <Field id="diag-max-run" label="Max/run ($)">
          <input
            type="text"
            inputMode="decimal"
            value={maxCost}
            onChange={(e) => setMaxCost(e.target.value)}
            placeholder="0.05"
            className={INPUT_CLASS}
          />
        </Field>
        <Field id="diag-max-day" label="Max/day ($)">
          <input
            type="text"
            inputMode="decimal"
            value={maxDaily}
            onChange={(e) => setMaxDaily(e.target.value)}
            placeholder="0.50"
            className={INPUT_CLASS}
          />
        </Field>
      </div>
      <Field id="diag-config-overrides" label="Config overrides" className="mt-row-gap">
        <textarea
          value={config}
          onChange={(e) => setConfig(e.target.value)}
          rows={3}
          placeholder="AGEZT_PROVIDER=openai"
          className={cn(INPUT_CLASS, "w-full font-mono text-xs")}
        />
      </Field>
      <div className="mt-block">
        <div className="mb-field-gap flex items-center gap-row-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
          Config center access
          <span className="rounded-control bg-surface-sunken px-field-gap py-0.5 font-mono text-[9px]">
            {configEntries.filter((row) => row.visible).length}/{configEntries.length}
          </span>
        </div>
        {!agentPermissions ? (
          <LoadingState label="config center entries" />
        ) : configEntries.length === 0 ? (
          <div className="text-[11px] text-ink-muted">no config center entries are visible to this daemon snapshot</div>
        ) : (
          <div className="max-h-44 overflow-auto rounded-control border border-line-subtle bg-surface-sunken/60">
            <Table caption="config center access" className="text-[11px]">
              <TableHead>
                <TableHeaderRow>
                  <TableHeaderCell className="w-40">Key</TableHeaderCell>
                  <TableHeaderCell className="w-16">Rating</TableHeaderCell>
                  <TableHeaderCell className="w-20">Access</TableHeaderCell>
                  <TableHeaderCell className="w-40">Scope</TableHeaderCell>
                  <TableHeaderCell className="w-28">Policy</TableHeaderCell>
                </TableHeaderRow>
              </TableHead>
              <TableBody>
                {configEntries.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell className="truncate">
                      <span className="font-mono text-xs text-ink-secondary" title={row.description || row.key}>
                        {row.key}
                      </span>
                    </TableCell>
                    <TableCell className="text-ink-muted">{row.rating || "-"}</TableCell>
                    <TableCell>
                      <Badge tone={row.visible ? "good" : "bad"}>{row.visible ? "visible" : "blocked"}</Badge>
                    </TableCell>
                    <TableCell className="truncate text-ink-muted">
                      <span title={configAccessDetail(row)}>{configAccessLabel(row)}</span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-field-gap">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-6 px-0 text-status-good"
                          title={`Allow ${slug} for ${row.key}`}
                          aria-label={`Allow ${slug} for ${row.key}`}
                          disabled={saving}
                          onClick={() => updateConfigAccess(row, "allow")}
                        >
                          <CheckCheck className="size-3.5" aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-6 px-0 text-status-bad"
                          title={`Exclude ${slug} from ${row.key}`}
                          aria-label={`Exclude ${slug} from ${row.key}`}
                          disabled={saving}
                          onClick={() => updateConfigAccess(row, "exclude")}
                        >
                          <X className="size-3.5" aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-6 px-0 text-ink-muted"
                          title={`Clear ${slug} config policy for ${row.key}`}
                          aria-label={`Clear ${slug} config policy for ${row.key}`}
                          disabled={saving}
                          onClick={() => updateConfigAccess(row, "clear")}
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
      <div className="mt-block">
        <div className="mb-field-gap flex items-center gap-row-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
          Effective tool access
          <span className="rounded-control bg-surface-sunken px-field-gap py-0.5 font-mono text-[9px]">
            {effective.filter((row) => row.allowed).length}/{effective.length}
          </span>
        </div>
        <WorkflowToolAccessCard summary={workflowToolAccessSummary(effective)} />
        {!toolCatalog && !agentPermissions ? (
          <LoadingState label="effective tool access" />
        ) : effective.length === 0 ? (
          <div className="text-[11px] text-ink-muted">no registered tools are visible to this daemon</div>
        ) : (
          <div className="max-h-56 overflow-auto rounded-control border border-line-subtle bg-surface-sunken/60">
            <Table caption="effective tool access" className="text-[11px]">
              <TableHead>
                <TableHeaderRow>
                  <TableHeaderCell className="w-32">Tool</TableHeaderCell>
                  <TableHeaderCell className="w-24">Capability</TableHeaderCell>
                  <TableHeaderCell className="w-24">Effective</TableHeaderCell>
                  <TableHeaderCell className="w-40">Source</TableHeaderCell>
                  <TableHeaderCell className="w-28">Policy</TableHeaderCell>
                </TableHeaderRow>
              </TableHead>
              <TableBody>
                {effective.map((row) => (
                  <TableRow key={row.name}>
                    <TableCell className="truncate">
                      <span className="font-mono text-xs text-ink-secondary" title={row.description || row.name}>
                        {row.name}
                      </span>
                    </TableCell>
                    <TableCell className="font-mono text-ink-muted">{row.capability || "-"}</TableCell>
                    <TableCell>
                      <Badge tone={row.allowed ? "good" : row.ask ? "warn" : "bad"}>{row.label}</Badge>
                    </TableCell>
                    <TableCell className="text-ink-muted">{row.reason}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-field-gap">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-6 px-0 text-status-good"
                          title={`Allow ${row.name}`}
                          aria-label={`Allow ${row.name}`}
                          onClick={() => allowTool(row.name)}
                        >
                          <CheckCheck className="size-3.5" aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-6 px-0 text-status-bad"
                          title={`Deny ${row.name}`}
                          aria-label={`Deny ${row.name}`}
                          onClick={() => denyTool(row.name)}
                        >
                          <X className="size-3.5" aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-6 px-0 text-ink-muted"
                          title={`Clear ${row.name} policy`}
                          aria-label={`Clear ${row.name} policy`}
                          onClick={() => clearTool(row.name)}
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * One picker for every "choose one of these" in this panel.
 *
 * The legacy panel drew a hand-rolled grid of `aria-pressed` buttons. This is
 * the Radix `ToggleGroup` — a radiogroup of radios, the same primitive the Mind
 * tab's pickers are drawn on — so the selection state is announced as a radio
 * and the arrow keys move it.
 */
function DiagChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; detail?: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="grid gap-field-gap">
      <span className="text-xs text-ink-muted">{label}</span>
      <ToggleGroup
        type="single"
        aria-label={label}
        value={value}
        onValueChange={(next) => next && onChange(next as T)}
        className="flex flex-wrap gap-field-gap"
      >
        {options.map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            className={cn(
              "min-w-0 flex-1 rounded-control border border-line-default bg-surface-raised px-inline py-field-gap text-left text-xs text-ink-secondary transition-colors",
              "hover:border-accent hover:text-ink-primary",
              "data-[state=on]:border-accent data-[state=on]:text-ink-primary",
              "focus-visible:ring-2 focus-visible:ring-focus-ring",
            )}
          >
            <span className="flex items-center gap-field-gap font-semibold">
              {option.icon}
              {option.label}
            </span>
            {option.detail && <span className="block text-[11px] text-ink-muted">{option.detail}</span>}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

/**
 * The workflow-chain tool access card.
 *
 * It had exactly one caller — the panel above — in `agentdetail/capability.tsx`,
 * so it comes up with the caller and that file goes with this slice.
 */
function WorkflowToolAccessCard({ summary }: { summary: WorkflowToolAccessSummary }) {
  const tone =
    summary.tone === "good"
      ? "border-status-good/30 bg-status-good/5 text-status-good"
      : summary.tone === "warn"
        ? "border-status-warn/30 bg-status-warn/5 text-status-warn"
        : summary.tone === "bad"
          ? "border-status-bad/30 bg-status-bad/5 text-status-bad"
          : "border-line-subtle bg-surface-sunken/60 text-ink-muted";
  return (
    <div className={cn("mb-row-gap flex min-w-0 items-start gap-row-gap rounded-control border px-inline py-field-gap text-[11px]", tone)}>
      <Waypoints className="mt-0.5 size-3 shrink-0" aria-hidden />
      <div className="min-w-0">
        <div className="font-medium text-ink-primary/85">{summary.label}</div>
        <div className="truncate text-ink-muted" title={summary.detail}>
          {summary.detail}
        </div>
      </div>
    </div>
  );
}
