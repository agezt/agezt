// What one agent may do: its trust level, its tools, its limits, how much it says, and which
// settings it may read. Nothing is sent until Save, except the settings access in the second
// table, which belongs to the setting and is written at once.
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Check, Undo2, X } from "lucide-react";
import { postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { Switch, ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import { Field } from "@/components/ui/v2/field";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Input } from "@/components/ui/v2/input";
import { LoadingState, Section } from "@/components/ui/v2/page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { plain, TRUST_WORDS } from "@/components/v2/fleet/words";
import { useUI } from "@/components/feedback";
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
} from "@/lib/agentdetailcapability";
import { splitCsv } from "@/lib/agentshared";
import { highImpactToolNames } from "@/lib/fleet";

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
      ui.toast("The highest cost of a run must be an amount like 0.05", "error");
      return;
    }
    const maxDailyMc = usdToMcInput(maxDaily);
    if (maxDailyMc === null) {
      ui.toast("The highest cost of a day must be an amount like 0.50", "error");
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

  const visibleConfig = configEntries.filter((row) => row.visible).length;
  const chain = workflowToolAccessSummary(effective);

  return (
    <Section
      title="What it may do"
      aside={
        <Button size="sm" disabled={busy || saving} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="grid gap-gutter">
        <div className="grid gap-field-gap">
          <DiagChoice
            label="Trust ceiling"
            value={trust || "L4"}
            onChange={(level) => setTrust(level as AgentProfile["trust_ceiling"])}
            options={(["L4", "L3", "L2", "L1", "L0"] as const).map((level) => ({ value: level, label: level }))}
          />
          <p className="text-sm text-ink-muted">{TRUST_WORDS[trust || "L4"]}.</p>
        </div>

        <div className="flex flex-wrap items-center gap-field-gap">
          <span className="mr-1 text-sm text-ink-muted">Start from</span>
          <Button size="sm" onClick={applyQuietSystemPreset} title="Only warnings, no memory writes, very low limits">
            Quiet guardian
          </Button>
          <Button size="sm" onClick={applyRestrictedWorkerPreset} title="Only the memory and notify tools">
            Careful helper
          </Button>
          <Button size="sm" onClick={applyHighImpactLockdownPreset} title={`Forbids ${highImpactLockdownTools.join(", ")}`}>
            No risky tools
          </Button>
          <Button size="sm" onClick={applyOpenLabPreset} title="Takes away every limit of its own">
            No limits
          </Button>
        </div>

        <div className="grid items-start gap-block md:grid-cols-2">
          <Field id="diag-tool-allow" label="Tools it may use" description="Empty means every tool that is not forbidden.">
            <Input value={allow} onChange={(e) => setAllow(e.target.value)} placeholder="shell, memory" />
          </Field>
          <Field id="diag-tool-deny" label="Tools it may not use">
            <Input value={deny} onChange={(e) => setDeny(e.target.value)} placeholder="notify, shell" />
          </Field>
          <Field id="diag-max-run" label="Highest cost of a run ($)">
            <Input inputMode="decimal" value={maxCost} onChange={(e) => setMaxCost(e.target.value)} placeholder="No limit" />
          </Field>
          <Field id="diag-max-day" label="Highest cost of a day ($)">
            <Input inputMode="decimal" value={maxDaily} onChange={(e) => setMaxDaily(e.target.value)} placeholder="No limit" />
          </Field>
          <Field id="diag-memory-scope" label="Where its memory is kept">
            <Input value={memoryScope} onChange={(e) => setMemoryScope(e.target.value)} placeholder={`agent/${slug}`} className="font-mono text-xs" />
          </Field>
          <Field id="diag-workdir" label="Work folder">
            <Input value={workdir} onChange={(e) => setWorkdir(e.target.value)} placeholder={`agents/${slug}`} className="font-mono text-xs" />
          </Field>
        </div>

        <div className="grid items-start gap-block md:grid-cols-2">
          <Toggle
            id="diag-silent-on-success"
            label="Say nothing when all went well"
            checked={silentOnSuccess}
            onChange={setSilentOnSuccess}
          />
          <Toggle
            id="diag-memory-writes"
            label="Do not write to memory"
            checked={disableMemoryWrites}
            onChange={setDisableMemoryWrites}
          />
          <DiagChoice
            label="Notify level"
            value={notifySeverity}
            onChange={setNotifySeverity}
            options={[
              { value: "info", label: "Everything" },
              { value: "warning", label: "Warnings" },
              { value: "critical", label: "Only critical" },
            ]}
          />
          <Field id="diag-notify-cooldown" label="Seconds between two notices" className="max-w-56">
            <Input type="number" min={0} value={notifyCooldown} onChange={(e) => setNotifyCooldown(e.target.value)} />
          </Field>
        </div>

        <Field id="diag-config-overrides" label="Settings of its own" description="One KEY=value on each line.">
          <textarea
            value={config}
            onChange={(e) => setConfig(e.target.value)}
            rows={3}
            placeholder="AGEZT_PROVIDER=openai"
            className="w-full rounded-control border border-line-control bg-surface-raised px-inline py-field-gap font-mono text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
          />
        </Field>

        <Disclosure
          summary={
            effective.length > 0
              ? `Tools, one by one: it can use ${effective.filter((row) => row.allowed).length} of ${effective.length}`
              : "Tools, one by one"
          }
          summaryClassName="-ml-1.5 w-fit"
        >
          <p className={cn("pb-field-gap text-sm", chain.tone === "bad" ? "text-status-bad" : "text-ink-muted")} title={chain.detail}>
            {plain(chain.label)}. {plain(chain.detail)}
          </p>
          {!toolCatalog && !agentPermissions ? (
            <LoadingState label="effective tool access" />
          ) : effective.length === 0 ? (
            <p className="text-sm text-ink-muted">This system has no tools yet.</p>
          ) : (
            <ScrollBox>
              <Table caption="effective tool access">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell>Tool</TableHeaderCell>
                    <TableHeaderCell className="w-28">Allowed</TableHeaderCell>
                    <TableHeaderCell className="hidden md:table-cell">Why</TableHeaderCell>
                    <TableHeaderCell className="w-28" align="right">
                      Change
                    </TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {effective.map((row) => (
                    <TableRow key={row.name}>
                      <TableCell>
                        <code className="break-all font-mono text-xs text-ink-primary" title={row.description || row.name}>
                          {row.name}
                        </code>
                        {row.capability && <span className="block break-all text-xs text-ink-muted">{row.capability}</span>}
                      </TableCell>
                      <TableCell>
                        <Badge tone={row.allowed ? "neutral" : row.ask ? "warn" : "bad"}>{plain(row.label)}</Badge>
                      </TableCell>
                      <TableCell className="hidden break-words text-ink-muted md:table-cell">{plain(row.reason)}</TableCell>
                      <TableCell align="right">
                        <Verdicts
                          allow={[`Allow ${row.name}`, () => allowTool(row.name)]}
                          deny={[`Deny ${row.name}`, () => denyTool(row.name)]}
                          clear={[`Clear ${row.name} policy`, () => clearTool(row.name)]}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          )}
        </Disclosure>

        <Disclosure
          summary={
            configEntries.length > 0 ? `System settings it can read: ${visibleConfig} of ${configEntries.length}` : "System settings it can read"
          }
          summaryClassName="-ml-1.5 w-fit"
        >
          {!agentPermissions ? (
            <LoadingState label="config center entries" />
          ) : configEntries.length === 0 ? (
            <p className="text-sm text-ink-muted">No setting is shared with agents.</p>
          ) : (
            <ScrollBox>
              <Table caption="config center access">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell>Setting</TableHeaderCell>
                    <TableHeaderCell className="w-24">Can read</TableHeaderCell>
                    <TableHeaderCell className="hidden md:table-cell">Shared with</TableHeaderCell>
                    <TableHeaderCell className="w-28" align="right">
                      Change
                    </TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {configEntries.map((row) => (
                    <TableRow key={row.key}>
                      <TableCell>
                        <code className="break-all font-mono text-xs text-ink-primary" title={row.description || row.key}>
                          {row.key}
                        </code>
                        {row.rating && <span className="block text-xs text-ink-muted">{plain(row.rating)}</span>}
                      </TableCell>
                      <TableCell>
                        <Badge tone={row.visible ? "neutral" : "bad"}>{row.visible ? "Yes" : "No"}</Badge>
                      </TableCell>
                      <TableCell className="hidden break-words text-ink-muted md:table-cell">
                        <span title={configAccessDetail(row)}>{plain(configAccessLabel(row))}</span>
                      </TableCell>
                      <TableCell align="right">
                        <Verdicts
                          disabled={saving}
                          allow={[`Allow ${slug} for ${row.key}`, () => void updateConfigAccess(row, "allow")]}
                          deny={[`Exclude ${slug} from ${row.key}`, () => void updateConfigAccess(row, "exclude")]}
                          clear={[`Clear ${slug} config policy for ${row.key}`, () => void updateConfigAccess(row, "clear")]}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          )}
        </Disclosure>
      </div>
    </Section>
  );
}

function ScrollBox({ children }: { children: ReactNode }) {
  return <div className="max-h-80 overflow-auto">{children}</div>;
}

type Verdict = [name: string, run: () => void];

/** Allow, forbid, or go back to what holds for everyone. */
function Verdicts({ allow, deny, clear, disabled }: { allow: Verdict; deny: Verdict; clear: Verdict; disabled?: boolean }) {
  return (
    <span className="inline-flex items-center">
      {(
        [
          [allow, Check],
          [deny, X],
          [clear, Undo2],
        ] as const
      ).map(([[name, run], Icon]) => (
        <Button key={name} variant="ghost" size="icon" className="size-8" title={name} aria-label={name} disabled={disabled} onClick={run}>
          <Icon aria-hidden />
        </Button>
      ))}
    </span>
  );
}

function Toggle({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center gap-inline">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <label htmlFor={id} className="text-sm text-ink-primary">
        {label}
      </label>
    </div>
  );
}

/** Pick one of a few. */
function DiagChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="grid gap-field-gap">
      <span className="text-xs font-medium text-ink-primary">{label}</span>
      <ToggleGroup type="single" aria-label={label} value={value} onValueChange={(next) => next && onChange(next as T)}>
        {options.map((option) => (
          <ToggleGroupItem key={option.value} value={option.value} className="h-control border-line-default px-inline data-[state=on]:border-ink-primary">
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
