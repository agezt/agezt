// V2 Directory — everything that runs, as one table.
//
// WHY THIS EXISTS
//
// The legacy Agents page answered "what force do I have?" with a wall of glass
// cards: one card per roster identity, standing order, schedule, workflow and
// system engine, each carrying an avatar, a wake band, two info plates, a
// description plate and two quick-action buttons — and a third column beside the
// grid for the live event feed. The shape said the right thing (every archetype
// in one census, with HOW it gets triggered in front) and the pieces did not:
// a failing catalogue read drew a fleet with no workflows in it, a failing
// roster read drew "No agents yet", and the detail for one entity was an aside
// that pushed the grid sideways.
//
// So this is a TABLE of the fleet with the census in tiles above it:
//
//   - the tiles answer "what force is this?" before the operator reads a row —
//     how much exists, how much is roster, how much is running now, how much is
//     armed to fire on its own, how much needs repair and how much is retired;
//   - a row says what the card said (kind, state, wake state, triggers, model,
//     next/last run, issues) in one line, and opens its own details — how it
//     runs, its kind's configuration, and the actions;
//   - every read that could not be answered is NAMED. A census that silently
//     drops a failed read is a census that lies.
//
// THE RULES ARE SHARED
//
// Every rule this row draws with — the census, the filters, the labels, the
// wake-state descriptor and the four ops passports — comes from `lib/fleet.ts`,
// which the legacy card and aside read too (`src/boundaries.test.ts`, R2). The
// reading, the writes and the busy state come from `use-directory.ts`. This row
// draws the answers; it does not fetch them.
import * as React from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  Coins,
  Flame,
  Network,
  PauseCircle,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Wrench,
  Zap,
} from "lucide-react";
import { fmtAgo, fmtDateTime } from "@/app/utils";
import { money } from "@/app/format";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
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
import { useFleetDirectory } from "@/components/v2/fleet/use-directory";
import {
  FLEET_FILTER_LABELS,
  FLEET_KIND_LABEL,
  FLEET_ROW_WINDOW,
  FLEET_STATE_LABEL,
  filterFleetEntities,
  fleetAgentAuthorityLabel,
  fleetAgentCapabilityLabel,
  fleetAgentHealthOpsSummary,
  fleetAgentHierarchyLabel,
  fleetAgentLiveOpsSummary,
  fleetAgentRepairOpsSummary,
  fleetAgentResilienceLabel,
  fleetAgentTaskContractLabel,
  fleetCensus,
  fleetEntityCanAct,
  wakeStateDescriptor,
  type ApiProfile,
  type FleetEntity,
  type FleetEntityFilter,
  type FleetState,
  type FleetTrigger,
} from "@/lib/fleet";
import { fleetCardIssueSummary, summarizeAgentRuntimeStatus } from "@/lib/agentdetail";
import { openAgent } from "@/lib/agentnav";
import type { Tone } from "@/lib/tone";

const BADGE_TONE: Record<Tone, BadgeTone> = {
  muted: "neutral",
  accent: "accent",
  good: "good",
  warn: "warn",
  bad: "bad",
};

/** How many triggers a row's cell draws before it says what it hid. */
const TRIGGER_CELL_WINDOW = 3;

/** The state pill's tone: running is the accent, armed is good, the rest are quiet. */
function stateBadgeTone(state: FleetState): BadgeTone {
  if (state === "running") return "accent";
  if (state === "armed") return "good";
  return "neutral";
}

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

/** The roster identity's own runtime summary, or null for every other kind. */
function runtimeOf(e: FleetEntity) {
  if (e.kind !== "roster" || !e.raw || typeof e.raw !== "object") return null;
  return summarizeAgentRuntimeStatus((e.raw as ApiProfile).status);
}

/** One entity's triggers, in the words the detail block uses. */
function TriggerList({ triggers }: { triggers: FleetTrigger[] }) {
  return (
    <div className="space-y-field-gap">
      {triggers.map((t, i) => (
        <div key={`${t.mode}-${i}`} className="min-w-0">
          <div className="text-sm font-medium text-ink-primary">
            {t.mode}
            {t.label && t.label !== t.mode ? <span className="ml-1 font-mono text-ink-muted">· {t.label}</span> : null}
            {t.via ? <span className="ml-1 text-ink-muted">via {t.via}</span> : null}
          </div>
          <div className="text-sm text-ink-muted">{t.needs}</div>
        </div>
      ))}
    </div>
  );
}

/** The expanded row: how it runs, then its kind's configuration, then the actions. */
function DirectoryDetail({
  e,
  busy,
  onWake,
  onToggle,
}: {
  e: FleetEntity;
  busy: boolean;
  onWake: () => void;
  onToggle: (next: boolean) => void;
}) {
  const runtime = runtimeOf(e);
  const profile = e.kind === "roster" && e.raw && typeof e.raw === "object" ? (e.raw as ApiProfile) : null;
  const raw = e.raw as Record<string, unknown> | null;
  const str = (k: string) => (raw && typeof raw[k] === "string" ? (raw[k] as string) : undefined);
  const num = (k: string) => (raw && typeof raw[k] === "number" ? (raw[k] as number) : undefined);
  const repairOps = profile ? fleetAgentRepairOpsSummary(profile, runtime) : null;
  const healthOps = profile ? fleetAgentHealthOpsSummary(e, runtime) : null;
  const liveOps = profile ? fleetAgentLiveOpsSummary(e, runtime, e.triggers[0], repairOps) : null;
  const canAct = fleetEntityCanAct(e);
  const webhook = e.kind === "workflow" && raw?.["trigger_kind"] === "webhook";

  return (
    <div className="space-y-block">
      <section className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap">
        <div className="mb-field-gap flex items-center gap-row-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
          <Activity className="size-3.5" /> How does this run?
        </div>
        <TriggerList triggers={e.triggers} />
        {e.nextRunMs && (
          <p className="mt-field-gap text-sm text-ink-muted">
            Next fire: <span className="font-mono text-ink-primary">{fmtDateTime(e.nextRunMs)}</span>
          </p>
        )}
        {webhook && (
          <p className="mt-field-gap text-sm text-ink-muted">
            Endpoint: <span className="font-mono text-ink-primary">POST /api/workflows/webhook</span> — the exact URL
            and secret live in Flow Studio.
          </p>
        )}
      </section>

      <dl className="grid gap-field-gap text-xs sm:grid-cols-[10rem_minmax(0,1fr)]">
        {e.kind === "roster" && profile && (
          <>
            <Row label="live ops" value={liveOps ? `${liveOps.value} — ${liveOps.detail}` : undefined} />
            <Row label="identity" value={fleetAgentHierarchyLabel(profile)} />
            <Row label="tasks" value={fleetAgentTaskContractLabel(profile)} />
            <Row label="tools" value={<span className="font-mono">{fleetAgentCapabilityLabel(profile)}</span>} />
            <Row label="authority" value={fleetAgentAuthorityLabel(profile)} />
            <Row label="repair" value={fleetAgentResilienceLabel(profile)} />
            <Row
              label="health ops"
              value={healthOps ? `${healthOps.value} — ${healthOps.detail}` : undefined}
            />
            <Row
              label="repair ops"
              value={repairOps ? `${repairOps.value} — ${repairOps.detail}` : undefined}
            />
            <Row label="model" value={e.model && <span className="font-mono">{e.model}</span>} />
            <Row label="memory" value={str("memory_scope")} />
            <Row label="workdir" value={str("workdir") && <span className="font-mono">{str("workdir")}</span>} />
            <Row label="max / run" value={num("max_cost_mc") ? money(num("max_cost_mc") as number) : undefined} />
            <Row label="last run" value={e.lastRunMs ? fmtAgo(e.lastRunMs) : "never"} />
          </>
        )}
        {e.kind === "standing" && (
          <>
            <Row label="runs as" value={str("agent") && <span className="font-mono">{str("agent")}</span>} />
            <Row
              label="initiative"
              value={
                raw && raw["initiative"] && typeof (raw["initiative"] as Record<string, unknown>)["mode"] === "string"
                  ? ((raw["initiative"] as Record<string, unknown>)["mode"] as string)
                  : undefined
              }
            />
            <Row label="plan" value={str("plan")} />
          </>
        )}
        {e.kind === "schedule" && (
          <>
            <Row label="cadence" value={str("cadence")} />
            <Row label="mode" value={str("mode") || "interval"} />
            <Row label="source" value={str("source")} />
            <Row label="next fire" value={e.nextRunMs ? fmtDateTime(e.nextRunMs) : "—"} />
            <Row label="fires" value={typeof e.fires === "number" ? String(e.fires) : undefined} />
            <Row label="last" value={str("last_status")} />
            <Row label="intent" value={str("intent")} />
          </>
        )}
        {e.kind === "workflow" && (
          <>
            <Row
              label="trigger"
              value={`${str("trigger_kind") || "manual"}${str("trigger_detail") ? ` (${str("trigger_detail")})` : ""}`}
            />
            <Row label="nodes" value={typeof num("node_count") === "number" ? String(num("node_count")) : undefined} />
          </>
        )}
        {e.kind === "system" && <Row label="status" value={e.running ? "running" : e.state} />}
      </dl>

      {str("soul") && (
        <div>
          <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">soul</div>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-control border border-line-default bg-surface-sunken p-inline font-mono text-xs text-ink-secondary">
            {str("soul")}
          </pre>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-row-gap">
        {canAct && (
          <>
            <Button variant="ghost" size="sm" disabled={busy} onClick={onWake} title={`Wake ${e.name} now`}>
              <Zap className="size-3.5" />
              Wake
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onToggle(!e.enabled)}
              title={e.enabled ? "Pause automatic wakes" : "Resume automatic wakes"}
            >
              {e.enabled ? <PauseCircle className="size-3.5" /> : <Play className="size-3.5" />}
              {e.enabled ? "Pause" : "Resume"}
            </Button>
          </>
        )}
        {e.kind === "roster" && (
          <Button variant="ghost" size="sm" onClick={() => openAgent(e.slug)} title={`Open ${e.name}'s identity page`}>
            Open identity
            <ArrowUpRight className="size-3.5" />
          </Button>
        )}
        {e.manageView && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              location.hash = e.manageView;
            }}
            title={`Manage this ${FLEET_KIND_LABEL[e.kind].toLowerCase()}`}
          >
            Manage
            <ArrowUpRight className="size-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function FleetDirectoryV2() {
  const {
    fleet,
    profilesErr,
    runsErr,
    catalogErrors,
    catalogLoaded,
    loading,
    isBusy,
    wake,
    setEnabled,
    loadMore,
    loadingMore,
    moreError,
    hasMore,
    reload,
  } = useFleetDirectory();
  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState<FleetEntityFilter>("all");
  const [openKeys, setOpenKeys] = React.useState<Record<string, boolean>>({});
  const [win, setWin] = React.useState(FLEET_ROW_WINDOW);

  // Reset the render window whenever the filter changes, so a new query always
  // starts from the top of its result set.
  React.useEffect(() => {
    setWin(FLEET_ROW_WINDOW);
  }, [q, filter]);

  const census = fleetCensus(fleet);
  const query = q.trim();
  const matched = filterFleetEntities(fleet, filter, query);
  const visible = matched.slice(0, win);
  const chips = FLEET_FILTER_LABELS.map((f) => ({
    id: f.id,
    label: f.label,
    count: filterFleetEntities(fleet, f.id).length,
  }));
  const failedReads = [
    { label: "standing orders", err: catalogErrors.standing },
    { label: "schedules", err: catalogErrors.schedules },
    { label: "workflows", err: catalogErrors.workflows },
    { label: "the Pulse engine", err: catalogErrors.pulse },
  ].filter((r) => !!r.err);

  return (
    <Page
      icon={Network}
      title="Agents"
      description="Every agent and automation this console knows about, and how each one gets triggered."
      width="full"
      actions={
        <Button variant="ghost" size="sm" onClick={() => reload()} disabled={loading} title="Reload">
          <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
        </Button>
      }
    >
      {profilesErr ? (
        <ErrorState
          title="The roster could not be read"
          message={`${profilesErr} — an empty census would have meant "no agents", which is not what a failed read means.`}
          onRetry={() => reload()}
        />
      ) : !catalogLoaded ? (
        // The census is not drawn until the catalogue read has ANSWERED. The
        // fleet is never empty — the three system engines are always in it — so
        // "is the fleet empty yet?" was the wrong question to gate on: it let a
        // half-read census (roster 0, workflows 0) render as if it were the
        // daemon's answer.
        <LoadingState label="the fleet" />
      ) : (
        <>
          <StatGrid className="sm:grid-cols-3 lg:grid-cols-6">
            <StatTile icon={Network} label="Everything" value={census.total} hint="Every entity in the census" />
            <StatTile
              icon={ShieldCheck}
              label="Roster"
              value={census.roster}
              hint="Persistent identities — woken by delegation, a standing order or a schedule"
            />
            <StatTile
              icon={Activity}
              label="Running"
              value={runsErr ? "?" : census.running}
              tone={runsErr ? "warn" : census.running > 0 ? "accent" : "muted"}
              hint="Entities with a run in flight right now"
            />
            <StatTile
              icon={Zap}
              label="Armed"
              value={census.armed}
              tone={census.armed > 0 ? "good" : "muted"}
              hint="Enabled, with an automatic trigger — they fire on their own"
            />
            <StatTile
              icon={Wrench}
              label="Needs repair"
              value={census.repair}
              tone={census.repair > 0 ? "bad" : "muted"}
              hint="Roster identities whose daemon status asks for repair"
            />
            <StatTile
              icon={Flame}
              label="Inactive"
              value={census.graveyard}
              tone={census.graveyard > 0 ? "warn" : "muted"}
              hint="Retired identities — inspectable, asleep"
            />
          </StatGrid>

          {runsErr && (
            <p className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted">
              <AlertTriangle className="mr-row-gap inline size-3.5 text-status-warn" />
              {runsErr} — the census above is still the daemon&apos;s own answer, but &ldquo;running&rdquo; could not be
              read, so that tile shows &ldquo;?&rdquo; rather than a number this console cannot stand behind.
            </p>
          )}

          {failedReads.length > 0 && (
            <section className="space-y-field-gap">
              <div className="flex items-center gap-row-gap">
                <AlertTriangle className="size-4 text-status-warn" />
                <h2 className="text-sm font-semibold text-ink-primary">The census is incomplete</h2>
                <Badge tone="warn">{failedReads.length} read{failedReads.length === 1 ? "" : "s"} failed</Badge>
              </div>
              <ul className="space-y-field-gap">
                {failedReads.map((r) => (
                  <li
                    key={r.label}
                    className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted"
                  >
                    <span className="font-medium text-ink-primary">{r.label}</span> could not be read: {r.err}. An empty
                    list here would have meant &ldquo;none exist&rdquo;.
                  </li>
                ))}
              </ul>
              <Button variant="secondary" size="sm" onClick={() => reload()} title="Read the catalogue again">
                <RefreshCw className="size-3.5" />
                Try again
              </Button>
            </section>
          )}

            <div className="flex flex-wrap items-center gap-field-gap">
              <FilterChips
                items={chips}
                value={filter}
                onChange={setFilter}
                ariaLabel="Filter the fleet"
              />
              <div className="relative ml-auto w-64">
                <Search className="pointer-events-none absolute left-inline top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="search the fleet..."
                  aria-label="Search the fleet"
                  className="h-control w-full rounded-control border border-line-control bg-surface-inset pl-8 pr-12 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                />
                {query && (
                  <span className="absolute right-inline top-1/2 -translate-y-1/2 text-xs tabular-nums text-ink-muted">
                    {matched.length}/{fleet.length}
                  </span>
                )}
              </div>
            </div>

            {matched.length === 0 ? (
              <EmptyState
                icon={Search}
                title={`Nothing matches "${query || filter}"`}
                description="The filter reads names, descriptions, models and triggers."
              />
            ) : (
              <Table caption="Every agent and automation in the fleet, with how each one gets triggered">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell className="w-[22rem]">Agent / automation</TableHeaderCell>
                    <TableHeaderCell className="w-40">State</TableHeaderCell>
                    <TableHeaderCell className="w-56">Triggers</TableHeaderCell>
                    <TableHeaderCell className="w-36">Model</TableHeaderCell>
                    <TableHeaderCell className="w-44">Next / last</TableHeaderCell>
                    <TableHeaderCell className="w-28">Issues</TableHeaderCell>
                    <TableHeaderCell className="w-40" align="right">
                      Actions
                    </TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {visible.map((e) => {
                    const expanded = !!openKeys[e.key];
                    const runtime = runtimeOf(e);
                    const issues = fleetCardIssueSummary(runtime);
                    const wakeState = wakeStateDescriptor(e, e.triggers[0]);
                    const shownTriggers = e.triggers.slice(0, TRIGGER_CELL_WINDOW);
                    const hiddenTriggers = e.triggers.length - shownTriggers.length;
                    const busy = isBusy(e.key);
                    const canAct = fleetEntityCanAct(e);
                    const timing = e.nextRunMs
                      ? { label: "next", value: fmtDateTime(e.nextRunMs) }
                      : { label: "last", value: e.lastRunMs ? fmtAgo(e.lastRunMs) : "never" };
                    return (
                      <React.Fragment key={e.key}>
                        <TableRow>
                          <TableCell>
                            <div className="flex min-w-0 flex-wrap items-center gap-row-gap">
                              <button
                                type="button"
                                aria-expanded={expanded}
                                onClick={() => setOpenKeys((m) => ({ ...m, [e.key]: !m[e.key] }))}
                                title={`Show ${e.name}`}
                                className="inline-flex items-center gap-field-gap font-medium text-ink-primary outline-none transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
                              >
                                {e.name}
                                <ChevronDown className={expanded ? "size-3.5 rotate-180" : "size-3.5"} />
                              </button>
                              <Badge tone="neutral">{FLEET_KIND_LABEL[e.kind]}</Badge>
                              {e.system && (
                                <Badge tone="accent" title="Shipped internal guardian — part of the daemon's self-healing fleet">
                                  guardian
                                </Badge>
                              )}
                            </div>
                            {e.description && (
                              <p className="mt-field-gap line-clamp-2 text-xs text-ink-muted">{e.description}</p>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-field-gap">
                              <Badge tone={stateBadgeTone(e.state)}>{FLEET_STATE_LABEL[e.state]}</Badge>
                              <span className="text-xs text-ink-muted" title={wakeState.detail}>
                                {wakeState.label}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell>
                            {shownTriggers.length === 0 ? (
                              <span className="text-xs text-ink-muted">—</span>
                            ) : (
                              <span className="flex flex-wrap items-center gap-field-gap">
                                {shownTriggers.map((t, i) => (
                                  <span
                                    key={`${t.mode}-${i}`}
                                    title={t.needs}
                                    className="rounded-control border border-line-default bg-surface-sunken px-field-gap py-0.5 font-mono text-[11px] text-ink-secondary"
                                  >
                                    {t.mode} · {t.label}
                                  </span>
                                ))}
                                {hiddenTriggers > 0 && (
                                  <span
                                    className="text-[11px] text-ink-muted"
                                    title={`${hiddenTriggers} more trigger${hiddenTriggers === 1 ? "" : "s"} — open the row for all of them`}
                                  >
                                    +{hiddenTriggers} more
                                  </span>
                                )}
                              </span>
                            )}
                          </TableCell>
                          <TableCell mono>{e.model || "—"}</TableCell>
                          <TableCell>
                            <span className="text-xs text-ink-muted">{timing.label}</span>{" "}
                            <span className="text-xs text-ink-primary">{timing.value}</span>
                          </TableCell>
                          <TableCell>
                            {issues.count > 0 ? (
                              <Badge
                                tone={issues.tone === "none" ? "neutral" : issues.tone}
                                title={issues.detail}
                              >
                                {issues.count} issue{issues.count === 1 ? "" : "s"}
                              </Badge>
                            ) : (
                              <span className="text-xs text-ink-muted">—</span>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            {canAct ? (
                              <span className="inline-flex items-center gap-row-gap">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => void wake(e)}
                                  title={`Wake ${e.name} now`}
                                >
                                  <Zap className="size-3.5" />
                                  Wake
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => void setEnabled(e, !e.enabled)}
                                  title={e.enabled ? "Pause automatic wakes" : "Resume automatic wakes"}
                                >
                                  {e.enabled ? <PauseCircle className="size-3.5" /> : <Play className="size-3.5" />}
                                  {e.enabled ? "Pause" : "Resume"}
                                </Button>
                              </span>
                            ) : (
                              <span className="text-xs text-ink-muted">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                        {expanded && (
                          <TableRow>
                            <TableCell colSpan={7}>
                              <DirectoryDetail
                                e={e}
                                busy={busy}
                                onWake={() => void wake(e)}
                                onToggle={(next) => void setEnabled(e, next)}
                              />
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
                  onClick={() => setWin((w) => w + FLEET_ROW_WINDOW)}
                  title="Draw more rows"
                >
                  Show more rows ({matched.length - win} hidden)
                </Button>
              </div>
            )}

            {hasMore && (
              <div className="flex flex-col items-center gap-field-gap">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                  title="Ask the daemon for the next page of roster identities"
                >
                  Load more roster agents
                </Button>
                {moreError && <p className="text-xs text-ink-muted">{moreError}</p>}
              </div>
            )}
        </>
      )}
    </Page>
  );
}
