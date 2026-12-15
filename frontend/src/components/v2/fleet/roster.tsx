// V2 Roster — the durable, named identities, as one table.
//
// WHY THIS EXISTS
//
// The legacy Roster page answered "which identities do I have, and what is each
// one bound to?" with a wall of glass cards: one card per identity, each
// carrying an avatar, a wake band, up to eighteen pills, a fourteen-pair detail
// disclosure and eight icon buttons. The shape said the right thing — one
// identity per unit, with its governance in front — and the pieces did not: an
// identity with twenty pills pushed its own actions below the fold, a retired
// identity's row looked exactly like a live one until you read the strikethrough,
// and the two confirmations that DELETE things were inline panels in the page
// flow rather than dialogs.
//
// So this is a TABLE of the roster, with the same rules underneath:
//
//   - the filter row IS the census. Eight metric cards (five of them zero, the
//     eighth stranded alone on a second row) said less than the chips do, so
//     there is no metric row — the chips print the same counts and hide the
//     empty buckets;
//   - a row says what the card said — kind, state, what is waiting for it, what
//     it is bound to, what needs attention — and opens its own details;
//   - every read that could not be answered is NAMED. A census that silently
//     drops a failed read is a census that lies.
//
// THE RULES ARE SHARED
//
// Every rule this row draws with — the buckets, the guardian roll-ups, the
// passports, the removal plan — comes from `lib/roster*.ts`, which the legacy
// card reads too (`src/boundaries.test.ts`, R2). The reading, the nine writes
// and the busy state come from `use-roster.ts`. This row draws the answers; it
// does not fetch them.
//
// WHAT THIS SLICE DOES NOT MOVE
//
// The inline activity panel is not here: a row opens the identity page instead,
// which answers the same question with the same data. The panel itself moved up
// to `components/v2/fleet/agent-activity-panel.tsx` in V2-3e-7h, where the
// identity shell and the legacy Roster page both render it.
//
// The create/edit FORM arrived in V2-3e-6b as `roster-form.tsx` — one Radix
// dialog this row and the legacy page both open. The row's own part is two
// affordances: "New agent" in the page actions, and an Edit button per row.
import * as React from "react";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  CalendarClock,
  ChevronDown,
  IdCard,
  Mail,
  Megaphone,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Skull,
  Sparkles,
  Trash2,
  Users,
  Wrench,
  Zap,
} from "lucide-react";
import { fmtDateTime } from "@/app/utils";
import { money } from "@/app/format";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { useRoster } from "@/components/v2/fleet/use-roster";
import { RemoveAgentDialog, RetireAgentDialog } from "@/components/v2/fleet/roster-dialogs";
import { AgentFormDialog } from "@/components/v2/fleet/roster-form";
import { summarizeAgentRuntimeStatus, summarizeConfigOverrides } from "@/lib/agentdetail";
import { openAgent } from "@/lib/agentnav";
import { openIncident } from "@/lib/incidentnav";
import { agentIdentityKind, type AgentProfile } from "@/lib/agentshared";
import {
  ROSTER_ROW_WINDOW,
  filterAgentRoster,
  rosterFilterBuckets,
  type RosterFilter,
} from "@/lib/rosterfilters";
import {
  agentNoisePolicySummary,
  agentSchedulePressurePassport,
  guardianQuietingSummary,
  noisySystemGuardians,
  sharedGuardianNoise,
  sharedSystemPolicy,
  systemGuardianNoiseContract,
  systemGuardianRiskSummary,
  systemGuardianSafetySummary,
} from "@/lib/rosterguardians";
import {
  agentGraveyardCleanupPassport,
  agentGraveyardStats,
  agentHealthIssueSummary,
  agentLifecycleSummary,
  rosterGraveyardAgents,
  rosterRepairIssue,
  rosterWakeIssue,
} from "@/lib/rosterpassports";

const TABLE = "Every identity in the roster, with what it is bound to and what needs attention";

/** The roster's own tones, in the badge vocabulary. */
const TONE: Record<string, BadgeTone> = {
  good: "good",
  warn: "warn",
  bad: "bad",
  accent: "accent",
  muted: "neutral",
  none: "neutral",
};

/** A label/value pair in the expanded row — nothing prints for an empty value. */
function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value == null || value === "") return null;
  return (
    <React.Fragment>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words text-ink-primary">{value}</dd>
    </React.Fragment>
  );
}

/** The identity's own words for what kind of thing it is. */
function kindBadge(p: AgentProfile) {
  const kind = agentIdentityKind(p);
  if (kind === "system") {
    return (
      <Badge tone="accent" title="Shipped internal guardian — protected from removal">
        <ShieldCheck className="size-3" /> guardian
      </Badge>
    );
  }
  if (kind === "subagent") {
    return (
      <Badge tone="good" title="Managed sub-agent — woken by its parent/owner agent">
        managed sub-agent
      </Badge>
    );
  }
  return <Badge title="User-created custom agent identity">custom</Badge>;
}

/** The expanded row: the profile's own configuration, then the soul. */
function RosterDetail({ p }: { p: AgentProfile }) {
  const fallbacks = (p.fallbacks || []).map((m) => m.trim()).filter(Boolean);
  const toolAllowCount = (p.tool_allow || []).filter((x) => x.trim()).length;
  const toolDenyCount = (p.tool_deny || []).filter((x) => x.trim()).length;
  const configOverrideCount = Object.keys(p.config_overrides || {}).length;

  return (
    <div className="space-y-block">
      <dl className="grid gap-field-gap text-xs sm:grid-cols-[10rem_minmax(0,1fr)]">
        <Row label="model" value={p.model && <span className="font-mono">{p.model}</span>} />
        <Row label="fallbacks" value={fallbacks.length > 0 && <span className="font-mono">{fallbacks.join(" → ")}</span>} />
        <Row label="task type" value={p.task_type?.trim()} />
        <Row label="per-run cap" value={(p.max_cost_mc || 0) > 0 ? money(p.max_cost_mc) : undefined} />
        <Row label="daily cap" value={(p.max_daily_mc || 0) > 0 ? money(p.max_daily_mc) : undefined} />
        <Row label="owner" value={p.owner_agent?.trim() && <span className="font-mono">{p.owner_agent.trim()}</span>} />
        <Row label="parent" value={p.parent_agent?.trim() && <span className="font-mono">{p.parent_agent.trim()}</span>} />
        <Row label="memory scope" value={p.memory_scope?.trim() && <span className="font-mono">{p.memory_scope.trim()}</span>} />
        <Row label="workdir" value={p.workdir?.trim() && <span className="font-mono">{p.workdir.trim()}</span>} />
        <Row
          label="tools"
          value={
            toolAllowCount > 0 || toolDenyCount > 0
              ? [toolAllowCount > 0 ? `${toolAllowCount} allow` : "", toolDenyCount > 0 ? `${toolDenyCount} deny` : ""]
                  .filter(Boolean)
                  .join(" · ")
              : undefined
          }
        />
        <Row label="config overrides" value={configOverrideCount > 0 ? String(configOverrideCount) : undefined} />
        <Row label="trust ceiling" value={p.trust_ceiling?.trim()} />
        <Row label="retired reason" value={p.retired && p.retired_reason?.trim() ? p.retired_reason.trim() : undefined} />
      </dl>

      {p.soul ? (
        <div>
          <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">soul</div>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-control border border-line-default bg-surface-sunken p-inline font-mono text-xs text-ink-secondary">
            {p.soul}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

export function RosterV2() {
  const {
    list,
    loaded,
    profilesErr,
    readErrors,
    skillCounts,
    mailboxCounts,
    schedulePressure,
    loading,
    isBusy,
    reload,
    revive,
    setEnabled,
    wake,
    repair,
    quietGuardians,
    pauseFrequentSchedules,
    retiring,
    removing,
    impactErr,
    openRetire,
    openRemove,
    closeRetire,
    closeRemove,
    confirmRetire,
    confirmRemove,
    saved,
    failed,
  } = useRoster();

  const [filter, setFilter] = React.useState<RosterFilter>("all");
  const [openKeys, setOpenKeys] = React.useState<Record<string, boolean>>({});
  const [win, setWin] = React.useState(ROSTER_ROW_WINDOW);
  const [creating, setCreating] = React.useState(false);
  // The identity being edited, held as the OBJECT it was opened with. Deriving
  // it from `list` on every render would hand the form a new profile identity
  // on every poll, and a form that rebuilt its draft from a new identity would
  // wipe what the operator was typing.
  const [editing, setEditing] = React.useState<AgentProfile | null>(null);

  // Reset the render window whenever the bucket changes, so a new filter always
  // starts from the top of its result set.
  React.useEffect(() => {
    setWin(ROSTER_ROW_WINDOW);
  }, [filter]);

  const matched = filterAgentRoster(list, filter, mailboxCounts, schedulePressure);
  const visible = matched.slice(0, win);
  const chips = rosterFilterBuckets(list, mailboxCounts, schedulePressure);

  const guardianRisk = systemGuardianRiskSummary(list);
  const noisy = noisySystemGuardians(list);
  const quieting = guardianQuietingSummary(list, schedulePressure);
  const sharedNoise = sharedGuardianNoise(list, schedulePressure);
  const shared = sharedSystemPolicy(list);
  const graveyardStats = agentGraveyardStats(list);
  const graveyardCleanup = agentGraveyardCleanupPassport(list);
  const graveyardAgents = rosterGraveyardAgents(list);

  const failedReads = [
    { label: "private skills", err: readErrors.skills },
    { label: "the board (inbox counts)", err: readErrors.board },
    { label: "schedules (wake pressure)", err: readErrors.schedules },
  ].filter((r) => !!r.err);

  return (
    <Page
      icon={Users}
      title="Roster"
      description="The durable, named identities — each with its own soul, model, cost ceiling and memory scope — and the governance that pauses, retires or deletes them."
      width="full"
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={() => void reload()} disabled={loading} title="Reload">
            <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
          </Button>
          {quieting.tone === "warn" && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void quietGuardians()}
              disabled={isBusy("guardians")}
              title="Apply quiet policy and pause frequent system guardian schedules"
              aria-label="Quiet noisy guardians"
            >
              <Megaphone className="size-3.5" />
              Quiet guardians
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={() => setCreating(true)} title="Create a named agent">
            <Plus className="size-3.5" />
            New agent
          </Button>
        </>
      }
    >
      {!loaded && profilesErr ? (
        <ErrorState
          title="The roster could not be read"
          message={`${profilesErr} — an empty roster would have meant "no identities", which is not what a failed read means.`}
          onRetry={() => void reload()}
        />
      ) : !loaded ? (
        <LoadingState label="the roster" />
      ) : (
        <>
          {profilesErr && (
            <p className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted">
              <AlertTriangle className="mr-row-gap inline size-3.5 text-status-warn" />
              {profilesErr} — the rows below are the last roster this console read, not the daemon&apos;s current
              answer.
            </p>
          )}

          {failedReads.length > 0 && (
            <section className="space-y-field-gap">
              <div className="flex items-center gap-row-gap">
                <AlertTriangle className="size-4 text-status-warn" />
                <h2 className="text-sm font-semibold text-ink-primary">The roster is incomplete</h2>
                <Badge tone="warn">
                  {failedReads.length} read{failedReads.length === 1 ? "" : "s"} failed
                </Badge>
              </div>
              <ul className="space-y-field-gap">
                {failedReads.map((r) => (
                  <li
                    key={r.label}
                    className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted"
                  >
                    <span className="font-medium text-ink-primary">{r.label}</span> could not be read: {r.err}. The
                    numbers it feeds are the last ones this console had — an empty list here would have meant
                    &ldquo;none exist&rdquo;.
                  </li>
                ))}
              </ul>
              <Button variant="secondary" size="sm" onClick={() => void reload()} title="Read the roster again">
                <RefreshCw className="size-3.5" />
                Try again
              </Button>
            </section>
          )}

          {guardianRisk && (
            <section className="space-y-field-gap rounded-control border border-line-subtle bg-surface-raised px-inline py-block">
              <div className="flex flex-wrap items-center gap-row-gap">
                <ShieldCheck className="size-4 text-ink-muted" />
                <h2 className="text-sm font-semibold text-ink-primary">Guardian noise</h2>
                <Badge tone={quieting.tone === "warn" ? "warn" : quieting.tone === "good" ? "good" : "neutral"}>
                  {noisy.length > 0 ? `${noisy.length} noisy` : quieting.label}
                </Badge>
                {quieting.tone === "warn" && (
                  <>
                    <Badge tone="warn">
                      {quieting.quietTargets} quiet target{quieting.quietTargets === 1 ? "" : "s"}
                    </Badge>
                    <Badge tone={quieting.frequentSchedules > 0 ? "warn" : "neutral"}>
                      {quieting.frequentSchedules} frequent schedule{quieting.frequentSchedules === 1 ? "" : "s"}
                    </Badge>
                    {noisy.slice(0, 4).map((profile) => (
                      <Badge key={profile.slug}>{profile.slug}</Badge>
                    ))}
                    {noisy.length > 4 && <Badge>+{noisy.length - 4}</Badge>}
                  </>
                )}
              </div>
              <p className="text-xs text-ink-muted">{quieting.detail}</p>
            </section>
          )}

          {graveyardStats.count > 0 && (
            <section className="space-y-field-gap rounded-control border border-line-subtle bg-surface-raised px-inline py-block">
              <div className="flex flex-wrap items-start gap-inline">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-row-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
                    <Skull className="size-3" /> Agent graveyard
                  </div>
                  <div className="mt-field-gap text-sm font-medium text-ink-primary">
                    {graveyardStats.count} retired identit{graveyardStats.count === 1 ? "y" : "ies"}
                  </div>
                  <div className="mt-field-gap flex flex-wrap gap-x-inline gap-y-1 text-[11px] text-ink-muted">
                    <span>{graveyardStats.custom} custom</span>
                    <span>{graveyardStats.subagents} sub-agent</span>
                    <span>{graveyardStats.system} system</span>
                    <span>{graveyardStats.withReason} with reason</span>
                    <span>{graveyardCleanup.detail}</span>
                    {graveyardStats.oldest?.retired_ms ? (
                      <span>
                        oldest: {graveyardStats.oldest.slug} · {fmtDateTime(graveyardStats.oldest.retired_ms)}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div
                  className={`rounded-control border px-field-gap py-1 text-xs ${
                    graveyardCleanup.tone === "warn"
                      ? "border-status-warn/40 bg-status-warn/10"
                      : graveyardCleanup.tone === "good"
                        ? "border-status-good/30 bg-status-good/5"
                        : "border-line-default bg-surface-sunken"
                  }`}
                  title={graveyardCleanup.detail}
                >
                  <div
                    className={`text-xs font-semibold uppercase tracking-normal ${
                      graveyardCleanup.tone === "warn"
                        ? "text-status-warn"
                        : graveyardCleanup.tone === "good"
                          ? "text-status-good"
                          : "text-ink-muted"
                    }`}
                  >
                    Cleanup
                  </div>
                  <div className="mt-0.5 font-medium text-ink-primary">{graveyardCleanup.label}</div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setFilter("graveyard")}>
                  <Skull className="size-3.5" /> View graveyard
                </Button>
              </div>
              <div className="grid gap-field-gap md:grid-cols-2 xl:grid-cols-3">
                {graveyardAgents.map((p) => (
                  <div
                    key={p.slug}
                    className="min-w-0 rounded-control border border-line-default bg-surface-sunken p-field-gap"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openAgent(p.slug)}
                        className="truncate font-mono text-xs font-semibold text-ink-primary hover:underline"
                      >
                        {p.slug}
                      </button>
                      {p.retired_reason?.trim() ? (
                        <div className="mt-0.5 truncate text-[11px] text-ink-muted" title={p.retired_reason.trim()}>
                          {p.retired_reason.trim()}
                        </div>
                      ) : null}
                      <div className="mt-field-gap text-xs text-ink-muted">
                        {agentIdentityKind(p)}
                        {p.retired_ms ? ` · ${fmtDateTime(p.retired_ms)}` : ""}
                      </div>
                    </div>
                    <div className="mt-field-gap flex flex-wrap items-center gap-row-gap">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Open graveyard identity ${p.slug}`}
                        onClick={() => openAgent(p.slug)}
                      >
                        <IdCard className="size-3.5" /> Open
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Revive from graveyard ${p.slug}`}
                        disabled={isBusy(p.slug)}
                        onClick={() => void revive(p.slug)}
                      >
                        <ArchiveRestore className="size-3.5" /> Revive
                      </Button>
                      {!p.system && (
                        <Button
                          variant="danger"
                          size="sm"
                          aria-label={`Remove from graveyard ${p.slug}`}
                          disabled={isBusy(p.slug)}
                          onClick={() => void openRemove(p.slug)}
                        >
                          <Trash2 className="size-3.5" /> Remove
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="flex flex-wrap items-center gap-field-gap">
            <FilterChips items={chips} value={filter} onChange={setFilter} ariaLabel="Filter the roster" />
          </div>

          {list.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No agents yet"
              description='Create a named agent — its soul, model, and budget — then run it with "agt run --agent <slug>" or delegate to it by name.'
            />
          ) : matched.length === 0 ? (
            <EmptyState icon={Users} title="No matching agents" description="Try a different roster filter." />
          ) : (
            <Table caption={TABLE}>
              <TableHead>
                <TableHeaderRow>
                  <TableHeaderCell className="w-[22rem]">Identity</TableHeaderCell>
                  <TableHeaderCell className="w-44">State</TableHeaderCell>
                  <TableHeaderCell className="w-72">Bound to</TableHeaderCell>
                  <TableHeaderCell className="w-64">Needs attention</TableHeaderCell>
                  <TableHeaderCell className="w-56" align="right">
                    Actions
                  </TableHeaderCell>
                </TableHeaderRow>
              </TableHead>
              <TableBody>
                {visible.map((p) => {
                  const expanded = !!openKeys[p.slug];
                  const runtime = summarizeAgentRuntimeStatus(p.status);
                  const cfg = summarizeConfigOverrides(p.config_overrides);
                  const invalidOverrides = cfg.runtime.filter((r) => !r.valid).length;
                  const lifecycle = p.lifecycle?.mode || (p.lifecycle?.retire_on_complete ? "retire_on_complete" : "persistent");
                  const lifecycleSummary = agentLifecycleSummary(p);
                  const privateSkillCount = skillCounts[p.slug] || 0;
                  const schedulePassport = schedulePressure[p.slug] || agentSchedulePressurePassport(p, []);
                  const noiseContract = systemGuardianNoiseContract(p, schedulePassport);
                  const noiseSummary = agentNoisePolicySummary(p);
                  const guardianSafety = systemGuardianSafetySummary(p);
                  const wakeIssue = rosterWakeIssue(p);
                  const repairIssue = rosterRepairIssue(p);
                  const healthIssue = agentHealthIssueSummary(runtime);
                  const waitingMailboxCount = mailboxCounts[p.slug.toLowerCase()] || mailboxCounts[p.slug] || 0;
                  const busy = isBusy(p.slug);
                  const overrideCount = Object.keys(p.config_overrides || {}).length;

                  return (
                    <React.Fragment key={p.slug}>
                      <TableRow>
                        <TableCell>
                          <div className="flex min-w-0 flex-wrap items-center gap-row-gap">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              onClick={() => setOpenKeys((m) => ({ ...m, [p.slug]: !m[p.slug] }))}
                              title={`Show ${p.slug}`}
                              className={`inline-flex items-center gap-field-gap font-mono font-medium outline-none transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring ${
                                p.retired ? "text-ink-muted line-through" : "text-ink-primary"
                              }`}
                            >
                              {p.slug}
                              <ChevronDown className={expanded ? "size-3.5 rotate-180" : "size-3.5"} />
                            </button>
                            {kindBadge(p)}
                          </div>
                          {p.name && p.name !== p.slug ? (
                            <p className="mt-field-gap line-clamp-2 text-xs text-ink-muted">
                              {p.description || p.name}
                            </p>
                          ) : p.description ? (
                            <p className="mt-field-gap line-clamp-2 text-xs text-ink-muted">{p.description}</p>
                          ) : null}
                        </TableCell>

                        <TableCell>
                          <div className="flex flex-col gap-field-gap">
                            <Badge tone={p.retired ? "neutral" : p.enabled ? "good" : "warn"}>
                              {p.retired ? "graveyard" : p.enabled ? "enabled" : "paused"}
                            </Badge>
                            {runtime.liveText ? (
                              <span className="text-xs text-accent" title={runtime.liveDetail || "active run"}>
                                {runtime.liveText}
                              </span>
                            ) : runtime.operationalText ? (
                              <span
                                className="text-xs text-ink-muted"
                                title={runtime.lastActivitySummary || "agent operational state"}
                              >
                                {runtime.operationalText}
                              </span>
                            ) : null}
                            {runtime.wakeText ? (
                              <span className="text-xs text-ink-muted" title={runtime.wakeDetail || "wake bindings"}>
                                {runtime.wakeText}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="flex flex-wrap items-center gap-field-gap">
                            {privateSkillCount > 0 && (
                              <Badge tone="accent" title={`${privateSkillCount} skill(s) private to this agent`}>
                                <Sparkles className="size-3" /> {privateSkillCount} skill
                                {privateSkillCount === 1 ? "" : "s"}
                              </Badge>
                            )}
                            {waitingMailboxCount > 0 && (
                              <Badge
                                tone="accent"
                                title={`${waitingMailboxCount} mailbox message${waitingMailboxCount === 1 ? "" : "s"} waiting for this agent`}
                              >
                                <Mail className="size-3" /> inbox {waitingMailboxCount}
                              </Badge>
                            )}
                            {schedulePassport.active > 0 && (
                              <Badge
                                tone={schedulePassport.frequent > 0 ? "warn" : "neutral"}
                                title={schedulePassport.detail}
                              >
                                <CalendarClock className="size-3" />
                                {schedulePassport.frequent > 0
                                  ? `${schedulePassport.frequent}/${schedulePassport.active} frequent`
                                  : `${schedulePassport.active} schedule${schedulePassport.active === 1 ? "" : "s"}`}
                              </Badge>
                            )}
                            {p.system && noiseContract.detail !== sharedNoise && (
                              <Badge tone={TONE[noiseContract.tone]} title={noiseContract.detail}>
                                <Megaphone className="size-3" /> {noiseContract.label}
                              </Badge>
                            )}
                            {noiseSummary && !(p.system && noiseSummary === shared.noise) && (
                              <Badge title={noiseSummary}>quiet policy</Badge>
                            )}
                            {guardianSafety && !(p.system && guardianSafety === shared.safety) && (
                              <Badge
                                tone={guardianSafety.startsWith("review:") ? "warn" : "good"}
                                title={guardianSafety}
                              >
                                system safety
                              </Badge>
                            )}
                            {p.self_repair?.enabled && <Badge>self-repair</Badge>}
                            {p.trust_ceiling &&
                              p.trust_ceiling !== "L4" &&
                              !(p.system && p.trust_ceiling === shared.ceiling) && (
                                <Badge>ceiling {p.trust_ceiling}</Badge>
                              )}
                            {lifecycle !== "persistent" && <Badge title={lifecycleSummary}>{lifecycleSummary}</Badge>}
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="flex flex-wrap items-center gap-field-gap">
                            {runtime.healthText && (
                              <Badge tone={TONE[runtime.healthTone]} title={healthIssue || undefined}>
                                {runtime.healthText}
                              </Badge>
                            )}
                            {runtime.repairText && (
                              <Badge
                                tone={TONE[runtime.repairTone]}
                                title={
                                  runtime.repairDetail ||
                                  (runtime.nextRepairEligibleMs
                                    ? `next eligible ${new Date(runtime.nextRepairEligibleMs).toLocaleString()}`
                                    : "autonomous self-repair state")
                                }
                              >
                                {runtime.repairText}
                              </Badge>
                            )}
                            {runtime.repairKindText && (
                              <Badge tone={TONE[runtime.repairKindTone]} title="repair family">
                                {runtime.repairKindText}
                              </Badge>
                            )}
                            {runtime.routingText && (
                              <Badge
                                tone={TONE[runtime.routingTone]}
                                title={runtime.routingDetail || "recent model-chain fallback pressure"}
                              >
                                {runtime.routingText}
                              </Badge>
                            )}
                            {runtime.retryText && (
                              <Badge
                                tone={TONE[runtime.retryTone]}
                                title={runtime.retryDetail || "recent whole-run retry pressure"}
                              >
                                {runtime.retryText}
                              </Badge>
                            )}
                            {runtime.escalationText && (
                              <Badge tone={TONE[runtime.escalationTone]} title="open owner/escalation workload">
                                {runtime.escalationText}
                              </Badge>
                            )}
                            {overrideCount > 0 && (
                              <Badge
                                tone={invalidOverrides > 0 ? "bad" : "neutral"}
                                title={
                                  invalidOverrides > 0
                                    ? `${invalidOverrides} invalid runtime override(s)`
                                    : "agent config overrides"
                                }
                              >
                                cfg {overrideCount}
                                {invalidOverrides > 0 ? ` !${invalidOverrides}` : ""}
                              </Badge>
                            )}
                            {runtime.repairIncidentText && runtime.repairIncidentId && (
                              <button
                                type="button"
                                onClick={() => openIncident(runtime.repairIncidentId!)}
                                className="inline-flex items-center gap-row-gap rounded-control border border-line-default px-field-gap py-0.5 text-[11px] font-medium text-status-warn transition-colors hover:border-status-warn/40"
                                title={runtime.repairIncidentDetail || "Open repair incident"}
                              >
                                {runtime.repairIncidentText}
                              </button>
                            )}
                            {!runtime.healthText &&
                              !runtime.repairText &&
                              !runtime.repairKindText &&
                              !runtime.routingText &&
                              !runtime.retryText &&
                              !runtime.escalationText &&
                              overrideCount === 0 &&
                              !runtime.repairIncidentText && <span className="text-xs text-ink-muted">—</span>}
                          </div>
                        </TableCell>

                        <TableCell align="right">
                          <span className="inline-flex flex-wrap items-center justify-end gap-row-gap">
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Identity page for ${p.slug}`}
                              title="Open the full identity page (everything about this agent)"
                              onClick={() => openAgent(p.slug)}
                            >
                              <IdCard className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy || !!wakeIssue}
                              aria-label={`Wake ${p.slug}`}
                              title={wakeIssue || "Wake this agent now"}
                              onClick={() => void wake(p.slug)}
                            >
                              <Zap className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={isBusy(`schedule:${p.slug}`) || schedulePassport.frequentIds.length === 0}
                              aria-label={`Pause frequent schedules for ${p.slug}`}
                              title={
                                schedulePassport.frequentIds.length > 0
                                  ? `Pause ${schedulePassport.frequentIds.length} frequent schedule${schedulePassport.frequentIds.length === 1 ? "" : "s"}`
                                  : "No frequent schedules"
                              }
                              onClick={() => void pauseFrequentSchedules(p.slug, schedulePassport.frequentIds)}
                            >
                              <CalendarClock className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy || !!repairIssue}
                              aria-label={`Repair ${p.slug}`}
                              title={repairIssue || "Request a governed doctor/repair run for this agent"}
                              onClick={() => void repair(p.slug)}
                            >
                              <Wrench className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Edit ${p.slug}`}
                              title="Edit this agent's profile"
                              onClick={() => setEditing(p)}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            {!p.retired && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                aria-label={p.enabled ? `Pause ${p.slug}` : `Resume ${p.slug}`}
                                onClick={() => void setEnabled(p.slug, !p.enabled)}
                              >
                                {p.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                              </Button>
                            )}
                            {p.retired ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                aria-label={`Revive ${p.slug}`}
                                title="Revive from the graveyard"
                                onClick={() => void revive(p.slug)}
                              >
                                <ArchiveRestore className="size-3.5" />
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                aria-label={`Retire ${p.slug}`}
                                title="Retire to the graveyard"
                                onClick={() => void openRetire(p.slug)}
                              >
                                <Archive className="size-3.5" />
                              </Button>
                            )}
                            {!p.system && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                aria-label={`Remove ${p.slug}`}
                                onClick={() => void openRemove(p.slug)}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            )}
                          </span>
                        </TableCell>
                      </TableRow>
                      {expanded && (
                        <TableRow>
                          <TableCell colSpan={5}>
                            <RosterDetail p={p} />
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>
          )}

          {matched.length > win && (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setWin((w) => w + ROSTER_ROW_WINDOW)}
                title="Draw more rows"
              >
                Show more rows ({matched.length - win} hidden)
              </Button>
            </div>
          )}
        </>
      )}

      {retiring && (
        <RetireAgentDialog
          key={`retire-${retiring.slug}`}
          open
          onOpenChange={(next) => {
            if (!next) closeRetire();
          }}
          slug={retiring.slug}
          impact={retiring.impact}
          impactErr={impactErr}
          busy={isBusy(retiring.slug)}
          onConfirm={(reason) => void confirmRetire(reason)}
        />
      )}

      {removing && (
        <RemoveAgentDialog
          key={`remove-${removing.slug}`}
          open
          onOpenChange={(next) => {
            if (!next) closeRemove();
          }}
          slug={removing.slug}
          input={removing.input}
          impactErr={impactErr}
          busy={isBusy(removing.slug)}
          onConfirm={(cascade) => void confirmRemove(cascade)}
        />
      )}

      {creating && (
        <AgentFormDialog
          key="agent-form-new"
          open
          onOpenChange={(next) => {
            if (!next) setCreating(false);
          }}
          profile={null}
          onSaved={(slug, created) => {
            setCreating(false);
            void saved(slug, created);
          }}
          onError={failed}
        />
      )}

      {editing && (
        <AgentFormDialog
          key={`agent-form-${editing.slug}`}
          open
          onOpenChange={(next) => {
            if (!next) setEditing(null);
          }}
          profile={editing}
          onSaved={(slug, wasCreated) => {
            setEditing(null);
            void saved(slug, wasCreated);
          }}
          onError={failed}
        />
      )}
    </Page>
  );
}
