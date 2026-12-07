// V2 Execution Profiles — what this daemon can actually RUN an agent under.
//
// WHY THIS EXISTS
//
// The page answers one question: of the execution profiles this daemon
// advertises, which ones can a run really be routed to, and what would it take
// to make the others work? The legacy page answered it with a two-column wall —
// a card per profile on the left, a card per health check on the right, and the
// whole of the run policy and the backend configuration folded underneath.
//
// The shape was right and the pieces were not: a profile's status, its
// isolation and its routability were three different ideas in three different
// places, a check that passed was printed at the same volume as one that
// failed, and the two forms that decide what an agent may run under were 37
// fields of native controls in the same scroll as the answers.
//
// So this is a TABLE of profiles with the census in tiles above it:
//
//   - the tiles answer "what can I actually run?" before the operator reads a
//     row — how many profiles exist, how many are routed, how many are
//     selectable, how many are supported, and how many checks are warning or
//     failing;
//   - a profile row says the same things the card said (status, isolation,
//     routing, its checks) in one line, and opens its own details;
//   - the health checks are a section of their own, problems first, with
//     everything that passed folded behind one line;
//   - the run policy and the backend configuration are the SHARED dialogs
//     (`execution-profile-dialogs.tsx`) the legacy page opens too.
//
// THE RULES ARE SHARED
//
// Every rule this row draws with — what a status is called, how the counts roll
// up, what a config value means, and which writes a Save performs — comes from
// `lib/executionprofiles.ts`, which the legacy page reads too
// (src/boundaries.test.ts, R2). The reading, the drafts, the poll and the two
// saves come from `use-execution-profile-config.ts`, which the legacy page uses
// as well: this row draws the answers, it does not fetch them.
import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  RefreshCw,
  Route,
  Server,
  Shield,
  Terminal,
  XOctagon,
} from "lucide-react";
import { useUI } from "@/components/ui/feedback";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/v2/controls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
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
import type { Tone } from "@/lib/tone";

const BADGE_TONE: Record<Tone, BadgeTone> = {
  muted: "neutral",
  accent: "accent",
  good: "good",
  warn: "warn",
  bad: "bad",
};

function ChipList({ items }: { items: string[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((item) => (
        <span
          key={item}
          className="rounded-control border border-line-default bg-surface-sunken px-field-gap py-0.5 font-mono text-[11px] text-ink-secondary"
        >
          {item}
        </span>
      ))}
    </span>
  );
}

/** One health check, at the volume its status deserves. */
function CheckLine({ check }: { check: ExecutionProfileCheck }) {
  const tone = checkStatusTone(check.status);
  return (
    <div className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs">
      <div className="flex min-w-0 flex-wrap items-center gap-row-gap">
        <span className="min-w-0 truncate font-medium text-ink-primary">
          {check.title || check.profile_id || "check"}
        </span>
        <Badge tone={BADGE_TONE[tone]}>{check.status || "unknown"}</Badge>
        {check.backend && <Badge tone="neutral">{check.backend}</Badge>}
        {check.routed && <Badge tone="accent">routed</Badge>}
        {check.backend_available && <Badge tone="good">backend ready</Badge>}
      </div>
      {check.detail && <p className="mt-field-gap break-words text-ink-muted">{check.detail}</p>}
      {check.next && (
        <p className="mt-field-gap break-words border-t border-line-subtle pt-field-gap text-ink-secondary">
          <span className="font-medium text-ink-primary">How to fix: </span>
          {check.next}
        </p>
      )}
    </div>
  );
}

/** The row's details — the stored fields, once, with the empty ones skipped. */
function ProfileDetails({ profile }: { profile: ExecutionProfile }) {
  const rows: Array<[string, React.ReactNode]> = [];
  const isolationChanged = executionProfileIsolationChanged(profile);
  rows.push([
    "isolation",
    <span key="iso" className="font-mono">
      <span className={isolationChanged ? "text-status-warn" : undefined}>
        {profile.requested_isolation || "unknown"}
      </span>
      <span className="mx-1 text-ink-muted">→</span>
      <span className={profile.degraded ? "text-status-warn" : undefined}>
        {profile.effective_isolation || "unknown"}
      </span>
    </span>,
  ]);
  if ((profile.tools || []).length > 0) rows.push(["tools", <ChipList key="tools" items={profile.tools || []} />]);
  if ((profile.backends || []).length > 0)
    rows.push(["backends", <ChipList key="backends" items={profile.backends || []} />]);
  if ((profile.limits || []).length > 0)
    rows.push(["limits", <ChipList key="limits" items={profile.limits || []} />]);
  if (profile.filesystem) rows.push(["filesystem", profile.filesystem]);
  if (profile.network) rows.push(["network", profile.network]);
  if (profile.secrets) rows.push(["secrets", profile.secrets]);
  if (profile.cleanup) rows.push(["cleanup", profile.cleanup]);
  return (
    <dl className="grid gap-field-gap text-xs sm:grid-cols-[10rem_minmax(0,1fr)]">
      {rows.map(([term, value]) => (
        <React.Fragment key={term}>
          <dt className="text-ink-muted">{term}</dt>
          <dd className="min-w-0 text-ink-primary">{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

export function ExecutionProfilesV2() {
  const ui = useUI();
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
  } = useExecutionProfileConfig((message) => ui.toast(message, "error"));
  const [openIds, setOpenIds] = React.useState<Record<string, boolean>>({});

  const checks = report?.checks || [];
  const byProfile = React.useMemo(() => checksByProfileID(checks), [checks]);
  const routable = React.useMemo(
    () => new Set(report?.routable_run_profiles || []),
    [report?.routable_run_profiles],
  );
  const rollup = executionProfileRollup(inventory, report);
  const profiles = inventory?.profiles || [];
  const host = executionProfileHost(inventory);
  const { problems, passing } = executionProfileCheckSplit(checks);
  const health = executionProfileHealthBadge(rollup);

  return (
    <Page
      icon={Server}
      title="Execution Profiles"
      description={host ? `${host} — what this daemon can run an agent under.` : undefined}
      width="full"
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={() => setShowPolicy(true)}>
            <Shield className="size-3.5" />
            Run policy
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setShowBackend(true)}>
            <Terminal className="size-3.5" />
            Backend config
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void reload()}
            disabled={loading}
            title="Reload"
          >
            <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
          </Button>
        </>
      }
    >
      {err ? (
        <ErrorState message={err} onRetry={() => void reload()} />
      ) : !inventory || !report ? (
        <LoadingState label="Execution profiles" />
      ) : (
        <>
          <StatGrid className="sm:grid-cols-3 lg:grid-cols-6">
            <StatTile
              icon={Terminal}
              label="Profiles"
              value={rollup.total}
              hint="Every execution profile the daemon advertises"
            />
            <StatTile
              icon={Route}
              label="Routed"
              value={rollup.routed}
              tone={rollup.routed > 0 ? "accent" : "muted"}
              hint="Profiles a run may currently be routed to"
            />
            <StatTile
              icon={CheckCircle2}
              label="Selectable"
              value={rollup.selectable}
              tone={rollup.selectable > 0 ? "good" : "warn"}
              hint="Profiles the health report calls routable"
            />
            <StatTile
              icon={Shield}
              label="Supported"
              value={rollup.supported}
              tone="good"
              hint="Profiles whose backends this host can actually run"
            />
            <StatTile
              icon={AlertTriangle}
              label="Warnings"
              value={rollup.warnings}
              tone={rollup.warnings > 0 ? "warn" : "muted"}
              hint="Health checks that need a look"
            />
            <StatTile
              icon={XOctagon}
              label="Failures"
              value={rollup.failures}
              tone={rollup.failures > 0 ? "bad" : "muted"}
              hint="Health checks that failed"
            />
          </StatGrid>

          {profiles.length === 0 ? (
            <EmptyState
              icon={Server}
              title="No execution profiles"
              description="The daemon advertises none — check that it was built with an execution backend."
            />
          ) : (
            <Table caption="The execution profiles this daemon can run an agent under">
              <TableHead>
                <TableHeaderRow>
                  <TableHeaderCell className="w-[24rem]">Profile</TableHeaderCell>
                  <TableHeaderCell className="w-40">Status</TableHeaderCell>
                  <TableHeaderCell className="w-48">Isolation</TableHeaderCell>
                  <TableHeaderCell className="w-40">Routing</TableHeaderCell>
                  <TableHeaderCell className="w-28" align="right">
                    Checks
                  </TableHeaderCell>
                </TableHeaderRow>
              </TableHead>
              <TableBody>
                {profiles.map((profile) => {
                  const id = profile.id || "profile";
                  const tone = profileStatusTone(profile.status, profile.degraded);
                  const own = byProfile[id] || [];
                  const expanded = !!openIds[id];
                  const changed = executionProfileIsolationChanged(profile);
                  return (
                    <React.Fragment key={id}>
                      <TableRow>
                        <TableCell>
                          <div className="flex min-w-0 flex-wrap items-center gap-row-gap">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              onClick={() => setOpenIds((m) => ({ ...m, [id]: !m[id] }))}
                              title={`Show ${profile.name || id}`}
                              className="inline-flex items-center gap-field-gap font-medium text-ink-primary outline-none transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
                            >
                              {profile.name || id}
                              <ChevronDown
                                className={expanded ? "size-3.5 rotate-180" : "size-3.5"}
                              />
                            </button>
                            <span className="font-mono text-xs text-ink-muted">{id}</span>
                          </div>
                          {profile.summary && (
                            <p className="mt-field-gap line-clamp-2 text-xs text-ink-muted">
                              {profile.summary}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-row-gap">
                            <Badge tone={BADGE_TONE[tone]}>{profile.status || "unknown"}</Badge>
                            {profile.degraded && <Badge tone="warn">degraded</Badge>}
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="font-mono text-xs text-ink-muted">
                            {profile.requested_isolation || "unknown"}
                            <span className="mx-1">→</span>
                            <span className={changed || profile.degraded ? "text-status-warn" : undefined}>
                              {profile.effective_isolation || "unknown"}
                            </span>
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-row-gap">
                            <Badge tone={profile.routed ? "accent" : "neutral"}>
                              {profile.routed ? "routed" : "not routed"}
                            </Badge>
                            {routable.has(id) && <Badge tone="good">selectable</Badge>}
                          </div>
                        </TableCell>
                        <TableCell align="right" className="tabular-nums">
                          <span className="text-xs text-ink-muted">{own.length}</span>
                        </TableCell>
                      </TableRow>
                      {expanded && (
                        <TableRow>
                          <TableCell colSpan={5}>
                            <div className="space-y-block">
                              <ProfileDetails profile={profile} />
                              {profile.degrade_reason && (
                                <p className="text-xs text-status-warn">{profile.degrade_reason}</p>
                              )}
                              {own.length > 0 && (
                                <div className="space-y-field-gap">
                                  {own.map((check) => (
                                    <CheckLine key={check.id || check.title} check={check} />
                                  ))}
                                </div>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>
          )}

          <section className="space-y-field-gap">
            <div className="flex items-center gap-row-gap">
              <Shield className="size-4 text-ink-muted" />
              <h2 className="text-sm font-semibold text-ink-primary">Health checks</h2>
              <Badge tone={BADGE_TONE[health.tone]}>{health.label}</Badge>
            </div>
            {checks.length === 0 ? (
              <EmptyState
                icon={Shield}
                title="No health checks"
                description="The daemon reported none — there is nothing to verify."
              />
            ) : (
              <>
                <div className="space-y-field-gap">
                  {problems.map((check) => (
                    <CheckLine key={check.id || `${check.profile_id}-${check.title}`} check={check} />
                  ))}
                </div>
                {passing.length > 0 && (
                  <Accordion type="single" collapsible>
                    <AccordionItem value="passing">
                      <AccordionTrigger>{passing.length} passing</AccordionTrigger>
                      <AccordionContent>
                        <div className="space-y-field-gap">
                          {passing.map((check) => (
                            <CheckLine
                              key={check.id || `${check.profile_id}-${check.title}`}
                              check={check}
                            />
                          ))}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                )}
              </>
            )}
          </section>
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
