// page.tsx — the legacy execution-profiles page. It draws the SAME rules as the
// V2 row (`components/v2/fleet/execution-profiles.tsx`) and opens the SAME two
// dialogs (`components/v2/fleet/execution-profile-dialogs.tsx`); what it keeps
// of its own is the legacy layout — a two-column wall of profile cards beside
// the health checks — and the legacy primitives the console still serves while
// the V2 flag is off.
//
// The run policy and the backend configuration are NOT drawn here any more.
// They were 37 fields of native controls inline in this file; they are now the
// shared Radix dialogs, opened from two buttons, so a fix to a field is a fix
// to both shells and the page no longer carries a second copy of the contract.
// The reading, the drafts, the poll and the two saves are not here either —
// `use-execution-profile-config.ts` owns them for both shells.

import { useMemo } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Route,
  Server,
  Shield,
  Terminal,
  Wrench,
  XOctagon,
} from "lucide-react";
import { cn } from "@/app/utils";
import { toneBorder, toneChip, type Tone } from "@/lib/tone";
import { StatTile } from "@/components/ui/metric-widget";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Page } from "@/components/ui/page";
import { Disclosure } from "@/components/ui/disclosure";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorText, KeyValue, Muted } from "@/components/JsonView";
import {
  ExecutionBackendDialog,
  ExecutionPolicyDialog,
} from "@/components/v2/fleet/execution-profile-dialogs";
import { useExecutionProfileConfig } from "@/components/v2/fleet/use-execution-profile-config";
import {
  checksByProfileID,
  checkStatusTone,
  executionProfileCheckSplit,
  executionProfileHealthBadge,
  executionProfileHost,
  executionProfileIsolationChanged,
  executionProfileRollup,
  profileStatusTone,
  type ExecutionProfile,
  type ExecutionProfileCheck,
} from "@/lib/executionprofiles";

/** The legacy badge speaks its own vocabulary; a tone is a meaning, not a class. */
function badgeVariant(tone: Tone): "default" | "good" | "warn" | "bad" | "accent" {
  return tone === "muted" ? "default" : tone;
}

export function ExecutionProfiles() {
  const {
    inventory,
    report,
    policy,
    draftPolicy,
    setDraftPolicy,
    backend,
    draftBackend,
    setDraftBackend,
    err,
    loading,
    savingPolicy,
    savingBackend,
    showPolicy,
    setShowPolicy,
    showBackend,
    setShowBackend,
    reload,
    savePolicy,
    saveBackend,
  } = useExecutionProfileConfig();

  const checks = report?.checks || [];
  const byProfile = useMemo(() => checksByProfileID(checks), [checks]);
  const routable = new Set(report?.routable_run_profiles || []);
  const rollup = executionProfileRollup(inventory, report);
  const profiles = inventory?.profiles || [];
  const host = executionProfileHost(inventory);
  const { problems, passing } = executionProfileCheckSplit(checks);
  const health = executionProfileHealthBadge(rollup);

  return (
    <Page
      icon={Server}
      title="Execution Profiles"
      description={host}
      width="wide"
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={() => setShowPolicy(true)}>
            <Shield className="size-3.5" />
            Run policy
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setShowBackend(true)}>
            <Wrench className="size-3.5" />
            Backend config
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void reload()} disabled={loading} title="Reload">
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </>
      }
    >
      {err && <ErrorText>{err}</ErrorText>}

      {!inventory || !report ? (
        <SkeletonList count={4} lines={2} />
      ) : (
        <>
          <section className="grid gap-2 md:grid-cols-6">
            <StatTile label="Profiles" value={rollup.total} tone="muted" icon={Terminal} />
            <StatTile label="Routed" value={rollup.routed} tone={rollup.routed > 0 ? "accent" : "muted"} icon={Route} />
            <StatTile label="Selectable" value={rollup.selectable} tone={rollup.selectable > 0 ? "good" : "warn"} icon={CheckCircle2} />
            <StatTile label="Supported" value={rollup.supported} tone="good" icon={Shield} />
            <StatTile label="Warnings" value={rollup.warnings} tone={rollup.warnings > 0 ? "warn" : "muted"} icon={AlertTriangle} />
            <StatTile label="Failures" value={rollup.failures} tone={rollup.failures > 0 ? "bad" : "muted"} icon={XOctagon} />
          </section>

          <div className="grid min-h-[22rem] flex-1 gap-3 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.55fr)]">
            <section className="min-h-0 overflow-auto rounded-lg border border-border bg-card/75">
              <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-card/95 px-3 py-2 backdrop-blur">
                <Terminal className="size-4 text-accent" />
                <div className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-normal text-muted">Inventory</div>
                <Badge>{profiles.length}</Badge>
              </div>
              {profiles.length === 0 ? (
                <div className="p-3">
                  <Muted>no execution profiles</Muted>
                </div>
              ) : (
                <ul className="divide-y divide-border/70">
                  {profiles.map((profile) => (
                    <ProfileRow
                      key={profile.id || profile.name}
                      profile={profile}
                      checks={byProfile[profile.id || ""] || []}
                      selectable={routable.has(profile.id || "")}
                    />
                  ))}
                </ul>
              )}
            </section>

            <section className="min-h-0 overflow-auto rounded-lg border border-border bg-card/75">
              <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-card/95 px-3 py-2 backdrop-blur">
                <Shield className="size-4 text-accent" />
                <div className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-normal text-muted">Health Checks</div>
                <Badge variant={badgeVariant(health.tone)}>{health.label}</Badge>
              </div>
              {checks.length === 0 ? (
                <div className="p-3">
                  <Muted>no health checks</Muted>
                </div>
              ) : (
                <div className="space-y-2 p-2">
                  {problems.map((check) => (
                    <HealthCheckLine key={check.id || `${check.profile_id}-${check.title}`} check={check} />
                  ))}
                  {passing.length > 0 && (
                    <Disclosure
                      summary={
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-good">
                          <CheckCircle2 className="size-3.5" />
                          {passing.length} passing
                        </span>
                      }
                    >
                      <div className="space-y-2 pt-1">
                        {passing.map((check) => (
                          <HealthCheckLine key={check.id || `${check.profile_id}-${check.title}`} check={check} />
                        ))}
                      </div>
                    </Disclosure>
                  )}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <ExecutionPolicyDialog
        open={showPolicy}
        onOpenChange={setShowPolicy}
        policy={policy}
        draft={draftPolicy}
        onDraft={setDraftPolicy}
        saving={savingPolicy}
        onSave={() => void savePolicy()}
        selectable={report?.routable_run_profiles || []}
      />

      <ExecutionBackendDialog
        open={showBackend}
        onOpenChange={setShowBackend}
        backend={backend}
        draft={draftBackend}
        onDraft={setDraftBackend}
        saving={savingBackend}
        onSave={() => void saveBackend()}
      />
    </Page>
  );
}

function ProfileRow({
  profile,
  checks,
  selectable,
}: {
  profile: ExecutionProfile;
  checks: ExecutionProfileCheck[];
  selectable: boolean;
}) {
  const id = profile.id || "profile";
  const statusTone = profileStatusTone(profile.status, profile.degraded);
  const isolationChanged = executionProfileIsolationChanged(profile);
  const StatusIcon =
    statusTone === "good" ? CheckCircle2 : statusTone === "warn" ? AlertTriangle : Terminal;

  return (
    <li className={cn("border-l-2 p-3", toneBorder[statusTone])}>
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", toneChip[statusTone])}>
          <StatusIcon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h3 className="truncate text-sm font-semibold">{profile.name || id}</h3>
            <span className="font-mono text-[11px] text-muted">{id}</span>
            <Badge variant={badgeVariant(statusTone)}>{profile.status || "unknown"}</Badge>
            <Badge variant={profile.routed ? "accent" : "default"}>
              <Route className="mr-1 size-3" />
              {profile.routed ? "routed" : "not routed"}
            </Badge>
            {selectable && (
              <Badge variant="good">
                <CheckCircle2 className="mr-1 size-3" />
                selectable
              </Badge>
            )}
            {profile.degraded && (
              <Badge variant="warn">
                <AlertTriangle className="mr-1 size-3" />
                degraded
              </Badge>
            )}
          </div>
          {profile.summary && <p className="mt-1 text-xs leading-snug text-muted">{profile.summary}</p>}
        </div>
      </div>

      {/* The row's single raw escape hatch — stored fields once, empty ones skipped. */}
      <Disclosure className="mt-2" summary={<span className="text-xs text-muted">details</span>}>
        <div className="rounded-md border border-border/60 bg-panel/40 p-2 text-xs">
          <KeyValue
            pairs={(
              [
                [
                  "isolation",
                  <span key="iso">
                    <span className={cn("font-mono", isolationChanged && "text-warn")}>
                      {profile.requested_isolation || "unknown"}
                    </span>
                    <span className="mx-1 text-muted">-&gt;</span>
                    <span className={cn("font-mono", profile.degraded && "text-warn")}>
                      {profile.effective_isolation || "unknown"}
                    </span>
                  </span>,
                ],
                (profile.tools || []).length > 0
                  ? ["tools", <ChipList key="tools" items={profile.tools || []} empty="none" />]
                  : null,
                (profile.backends || []).length > 0
                  ? ["backends", <ChipList key="backends" items={profile.backends || []} empty="none" />]
                  : null,
                (profile.limits || []).length > 0
                  ? ["limits", <ChipList key="limits" items={profile.limits || []} empty="tool defaults" />]
                  : null,
                profile.filesystem ? ["filesystem", profile.filesystem] : null,
                profile.network ? ["network", profile.network] : null,
                profile.secrets ? ["secrets", profile.secrets] : null,
                profile.cleanup ? ["cleanup", profile.cleanup] : null,
              ] as ([string, React.ReactNode] | null)[]
            ).filter((p): p is [string, React.ReactNode] => p !== null)}
          />
        </div>
      </Disclosure>

      {(profile.degrade_reason || profile.policy_capability || (profile.notes || []).length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
          {profile.policy_capability && <Badge variant="accent">{profile.policy_capability}</Badge>}
          {profile.secret_policy && (
            <Badge variant={profile.secret_policy.valid === false ? "warn" : "accent"}>
              secret policy: {profile.secret_policy.mode || "deny"}
            </Badge>
          )}
          {profile.secret_policy && !profile.secret_policy.values_forwarded && <Badge>secret values denied</Badge>}
          {profile.degrade_reason && <Badge variant="warn">{profile.degrade_reason}</Badge>}
          {(profile.notes || []).map((note) => (
            <Badge key={note}>{note}</Badge>
          ))}
        </div>
      )}

      {checks.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {checks.map((check) => (
            <HealthCheckLine key={check.id || check.title} check={check} compact />
          ))}
        </div>
      )}
    </li>
  );
}

function ChipList({ items, empty }: { items: string[]; empty: string }) {
  if (items.length === 0) return <span className="text-muted">{empty}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((item) => (
        <span key={item} className="rounded border border-border bg-background/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground/85">
          {item}
        </span>
      ))}
    </span>
  );
}

function HealthCheckLine({ check, compact = false }: { check: ExecutionProfileCheck; compact?: boolean }) {
  const tone = checkStatusTone(check.status);
  const Icon = tone === "good" ? CheckCircle2 : tone === "bad" ? XOctagon : AlertTriangle;
  return (
    <div
      className={cn(
        "rounded-md border px-2.5 py-2 text-xs",
        tone === "good"
          ? "border-good/30 bg-good/5"
          : tone === "bad"
            ? "border-bad/30 bg-bad/5"
            : tone === "warn"
              ? "border-warn/30 bg-warn/5"
              : "border-border bg-panel/35",
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <Icon
          className={cn(
            "mt-0.5 size-3.5 shrink-0",
            tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-muted",
          )}
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate font-semibold">{check.title || check.profile_id || "check"}</span>
            <Badge variant={badgeVariant(tone)}>{check.status || "unknown"}</Badge>
            {check.backend && <Badge>{check.backend}</Badge>}
            {check.routed && <Badge variant="accent">routed</Badge>}
            {check.backend_available && <Badge variant="good">backend ready</Badge>}
          </div>
          {check.detail && <p className={cn("mt-1 break-words text-muted", compact && "line-clamp-2")}>{check.detail}</p>}
          {check.next && !compact && (
            <Disclosure className="mt-1" summary={<span className="text-[11px] font-medium text-accent">How to fix</span>}>
              <p className="break-words text-foreground/75">{check.next}</p>
            </Disclosure>
          )}
        </div>
      </div>
    </div>
  );
}
