// The census: everything that runs by itself, grouped by what it is, with what wakes it.
// A row opens in place: how it runs, its settings, and what can be done to it.
//
// A read that failed is named, because a census that drops a kind looks like one that has
// none of it.
import * as React from "react";
import { ArrowUpRight, ChevronRight, Clock, HeartPulse, Pause, Play, Waypoints, Zap } from "lucide-react";
import { cn, fmtDateTime } from "@/app/utils";
import { money } from "@/app/format";
import { Face } from "@/components/Face";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/v2/select";
import { Facts, ReloadButton, Unread, Verbatim } from "@/components/v2/fleet/parts";
import { useFleetDirectory } from "@/components/v2/fleet/use-directory";
import { agentSigns, cadenceWords, count, plain, triggerWords, TRUST_WORDS, wakesOn, whenNext, whenPast } from "@/components/v2/fleet/words";
import type { FaceMood } from "@/lib/agent";
import {
  FLEET_FILTER_LABELS,
  FLEET_ROW_WINDOW,
  filterFleetEntities,
  fleetAgentHealthOpsSummary,
  fleetAgentHierarchyLabel,
  fleetAgentLiveOpsSummary,
  fleetAgentRepairOpsSummary,
  fleetAgentTaskContractLabel,
  fleetCensus,
  fleetEntityCanAct,
  type ApiProfile,
  type FleetEntity,
  type FleetEntityFilter,
  type FleetKind,
  highImpactToolNames,
} from "@/lib/fleet";
import { summarizeAgentRuntimeStatus } from "@/lib/agentdetail";
import { openAgent } from "@/lib/agentnav";
import { recoveryWords } from "@/lib/repair";

const GROUPS: { kind: FleetKind; title: string }[] = [
  { kind: "roster", title: "Agents" },
  { kind: "standing", title: "Standing orders" },
  { kind: "schedule", title: "Schedules" },
  { kind: "workflow", title: "Workflows" },
  { kind: "system", title: "Parts of the system" },
];

/** What stands where a face would, for things that are not an agent. */
const MARK: Record<FleetKind, React.ComponentType<{ className?: string }>> = {
  roster: Zap,
  standing: Zap,
  schedule: Clock,
  workflow: Waypoints,
  system: HeartPulse,
};

function field(e: FleetEntity, key: string): string {
  const v = e.raw && typeof e.raw === "object" ? (e.raw as Record<string, unknown>)[key] : undefined;
  return typeof v === "string" ? v : "";
}

function profileOf(e: FleetEntity): ApiProfile | null {
  return e.kind === "roster" && e.raw && typeof e.raw === "object" ? (e.raw as ApiProfile) : null;
}

/** The agent a thing belongs to or runs as; "" for the ones no agent stands behind. */
function agentOf(e: FleetEntity): string {
  return e.kind === "roster" ? e.slug : field(e, "agent");
}

/** What a row is called. A schedule is its work, not "Wake reporter: ...". */
function titleOf(e: FleetEntity): string {
  if (e.kind !== "schedule") return e.name;
  if (field(e, "agent") && field(e, "intent")) return field(e, "intent");
  return e.name.replace(/^Run system task (.*)$/, (_, task: string) => plain(task.replace(/_/g, " ")));
}

type Row = { mood: FaceMood; line: string; badge: { label: string; tone: BadgeTone; detail?: string } | null; when: string };

function describe(e: FleetEntity, nameOf: (slug: string) => string): Row {
  const p = profileOf(e);
  if (p) {
    const rt = summarizeAgentRuntimeStatus(p.status);
    const signs = agentSigns(p, rt, { state: e.state, nameOf });
    const next = e.running || !p.enabled || p.retired ? 0 : rt.nextWakeMs || 0;
    const last = rt.lastActivityMs || e.lastRunMs || 0;
    return {
      mood: signs.mood,
      line: e.retired || e.running || e.state === "paused" ? signs.line : e.state === "armed" ? wakesOn(e.triggers) : signs.line,
      badge: e.retired
        ? { label: "Retired", tone: "neutral" }
        : signs.off,
      when: next ? whenNext(next) : last ? whenPast(last) : "",
    };
  }
  const owner = agentOf(e);
  const said = wakesOn(e.triggers);
  return {
    mood: "asleep",
    line: owner ? `${nameOf(owner)}, ${said.charAt(0).toLowerCase()}${said.slice(1)}` : said,
    badge: e.state === "paused" ? { label: "Paused", tone: "neutral" } : null,
    when: e.enabled && e.nextRunMs ? whenNext(e.nextRunMs) : "",
  };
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

  React.useEffect(() => {
    setWin(FLEET_ROW_WINDOW);
  }, [q, filter]);

  const census = fleetCensus(fleet);
  const query = q.trim();
  const matched = filterFleetEntities(fleet, filter, query);
  const ordered = GROUPS.flatMap((g) => matched.filter((e) => e.kind === g.kind));
  const visible = ordered.slice(0, win);
  const names = new Map(fleet.filter((e) => e.kind === "roster").map((e) => [e.slug, e.name]));
  const nameOf = (slug: string) => names.get(slug) ?? slug;

  const sums = [
    runsErr ? "" : `${census.running} running now`,
    `${census.armed} waiting to wake`,
    census.repair > 0 ? (census.repair === 1 ? "1 needs repair" : `${census.repair} need repair`) : "",
    census.graveyard > 0 ? `${census.graveyard} retired` : "",
  ].filter(Boolean);

  return (
    <Page
      title="Agents"
      description="Everything that runs by itself, and what wakes it."
      actions={<ReloadButton loading={loading} onClick={() => reload()} />}
    >
      {profilesErr ? (
        <ErrorState title="The agents could not be read" message={profilesErr} onRetry={() => reload()} />
      ) : !catalogLoaded ? (
        // Until the catalogue has answered there is no census: the system's own parts are
        // always in the list, so a half-read one would look complete.
        <LoadingState label="what runs" />
      ) : (
        <>
          <Unread
            reads={[
              { what: "what is running now", error: runsErr },
              { what: "the standing orders", error: catalogErrors.standing },
              { what: "the schedules", error: catalogErrors.schedules },
              { what: "the workflows", error: catalogErrors.workflows },
              { what: "the heartbeat", error: catalogErrors.pulse },
            ]}
            onRetry={() => reload()}
          />

          <div className="flex flex-wrap items-center gap-inline">
            <SearchInput label="Search what runs" value={q} onChange={(e) => setQ(e.target.value)} />
            <Select value={filter} onValueChange={(v) => setFilter(v as FleetEntityFilter)}>
              <SelectTrigger aria-label="Show" className="w-full sm:w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FLEET_FILTER_LABELS.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.label} ({filterFleetEntities(fleet, f.id).length})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-sm text-ink-muted" role="status">
              {query || filter !== "all"
                ? `${matched.length} of ${fleet.length} shown`
                : `${count(census.total, "thing")} in all: ${sums.join(", ")}.`}
            </p>
          </div>

          {matched.length === 0 ? (
            <EmptyState
              title={query ? `Nothing matches "${query}"` : "Nothing here"}
              description="The search looks at names, descriptions, models and what wakes them."
            />
          ) : (
            <div className="grid gap-section pt-inline">
              {GROUPS.map((g) => {
                const rows = visible.filter((e) => e.kind === g.kind);
                if (rows.length === 0) return null;
                return (
                  <Section key={g.kind} title={g.title} aside={matched.filter((e) => e.kind === g.kind).length}>
                    <ul aria-label={g.title} className="divide-y divide-line-subtle">
                      {rows.map((e) => (
                        <CensusRow
                          key={e.key}
                          e={e}
                          nameOf={nameOf}
                          open={!!openKeys[e.key]}
                          busy={isBusy(e.key)}
                          onToggleOpen={() => setOpenKeys((m) => ({ ...m, [e.key]: !m[e.key] }))}
                          onWake={() => void wake(e)}
                          onEnabled={(next) => void setEnabled(e, next)}
                        />
                      ))}
                    </ul>
                  </Section>
                );
              })}
            </div>
          )}

          {(matched.length > win || hasMore) && (
            <div className="flex flex-wrap items-center gap-inline">
              {matched.length > win && (
                <Button onClick={() => setWin((w) => w + FLEET_ROW_WINDOW)}>Show {matched.length - win} more</Button>
              )}
              {hasMore && (
                <Button onClick={() => void loadMore()} disabled={loadingMore}>
                  Load more agents
                </Button>
              )}
              {moreError && (
                <p role="alert" className="text-sm text-status-bad">
                  {moreError}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </Page>
  );
}

function CensusRow({
  e,
  nameOf,
  open,
  busy,
  onToggleOpen,
  onWake,
  onEnabled,
}: {
  e: FleetEntity;
  nameOf: (slug: string) => string;
  open: boolean;
  busy: boolean;
  onToggleOpen: () => void;
  onWake: () => void;
  onEnabled: (next: boolean) => void;
}) {
  const id = React.useId();
  const row = describe(e, nameOf);
  const owner = agentOf(e);
  const Mark = MARK[e.kind];
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-labelledby={id}
        onClick={onToggleOpen}
        className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-inline rounded-lg px-2 py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        {owner ? (
          <Face slug={owner} mood={row.mood} muted={e.retired} size={36} />
        ) : (
          <span className="grid size-9 shrink-0 place-items-center">
            <Mark className="size-5 text-ink-muted" aria-hidden />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
            <span id={id} className="min-w-0 break-words font-medium text-ink-primary">
              {titleOf(e)}
            </span>
            {row.badge && (
              <Badge tone={row.badge.tone} title={row.badge.detail}>
                {row.badge.label}
              </Badge>
            )}
          </span>
          <span className="block break-words text-sm text-ink-muted">{row.line}</span>
        </span>
        {row.when && <span className="hidden shrink-0 text-sm text-ink-muted sm:block">{row.when}</span>}
        <ChevronRight className={cn("size-4 shrink-0 text-ink-muted transition-transform motion-reduce:transition-none", open && "rotate-90")} aria-hidden />
      </button>
      {open && <CensusDetail e={e} nameOf={nameOf} busy={busy} onWake={onWake} onEnabled={onEnabled} />}
    </li>
  );
}

function CensusDetail({
  e,
  nameOf,
  busy,
  onWake,
  onEnabled,
}: {
  e: FleetEntity;
  nameOf: (slug: string) => string;
  busy: boolean;
  onWake: () => void;
  onEnabled: (next: boolean) => void;
}) {
  const raw = e.raw as Record<string, unknown> | null;
  const str = (k: string) => field(e, k);
  const num = (k: string) => (raw && typeof raw[k] === "number" ? (raw[k] as number) : undefined);
  const p = profileOf(e);
  const runtime = p ? summarizeAgentRuntimeStatus(p.status) : null;
  const repair = p ? fleetAgentRepairOpsSummary(p, runtime) : null;
  const health = p ? fleetAgentHealthOpsSummary(e, runtime) : null;
  const live = p ? fleetAgentLiveOpsSummary(e, runtime, e.triggers[0], repair) : null;
  const both = (s: { value: string; detail: string } | null) => s && [plain(s.value), plain(s.detail)].filter(Boolean).join(". ");

  return (
    <div className="grid gap-block pb-block pl-0 sm:pl-12">
      <div>
        <h3 className="text-sm font-medium text-ink-primary">What wakes it</h3>
        <ul className="mt-1 grid gap-1 text-sm">
          {e.triggers.map((t, i) => (
            <li key={`${t.mode}-${i}`}>
              <span className="text-ink-primary">{plain(triggerWords(t))}</span>
              <span className="block text-ink-muted">{t.needs}</span>
            </li>
          ))}
        </ul>
        {e.kind === "workflow" && raw?.["trigger_kind"] === "webhook" && (
          <p className="mt-1 text-sm text-ink-muted">
            The address starts with <code className="font-mono text-xs text-ink-primary">POST /api/workflows/webhook</code>. The full
            one, with its secret, is on the workflow&apos;s own page.
          </p>
        )}
      </div>

      {p && (
        <Facts
          rows={[
            ["What it does", e.description],
            ["Model", e.model && <code className="font-mono text-xs">{e.model}</code>],
            ["Highest cost a run", num("max_cost_mc") ? money(num("max_cost_mc")) : undefined],
            ["Last run", e.lastRunMs ? <span title={fmtDateTime(e.lastRunMs)}>{whenPast(e.lastRunMs)}</span> : "Never"],
          ]}
        />
      )}
      {e.kind === "standing" && (
        <Facts
          rows={[
            ["Runs as", str("agent") && nameOf(str("agent"))],
            [
              "On its own",
              raw?.["initiative"] && typeof (raw["initiative"] as Record<string, unknown>)["mode"] === "string"
                ? plain(((raw["initiative"] as Record<string, unknown>)["mode"] as string).replace("act_or_ask", "acts, and asks first when it may not").replace(/_/g, " "))
                : undefined,
            ],
            ["What it does", str("plan")],
          ]}
        />
      )}
      {e.kind === "schedule" && (
        <Facts
          rows={[
            ["What it does", str("intent") !== titleOf(e) && str("intent")],
            ["Runs as", str("agent") && nameOf(str("agent"))],
            ["How often", str("cadence") && plain(cadenceWords(str("cadence")))],
            ["Next time", e.nextRunMs ? <span title={fmtDateTime(e.nextRunMs)}>{plain(whenNext(e.nextRunMs))}</span> : "Not known"],
            ["Has run", typeof e.fires === "number" ? count(e.fires, "time") : undefined],
            ["Last result", plain(str("last_status"))],
            ["Made by", str("source") === "system" ? "The system" : plain(str("source"))],
          ]}
        />
      )}
      {e.kind === "workflow" && (
        <Facts
          rows={[
            ["What it does", e.description],
            ["Steps", num("node_count")],
          ]}
        />
      )}
      {e.kind === "system" && <Facts rows={[["What it does", e.description]]} />}

      {p && (
        <Disclosure summary="More about it" summaryClassName="-ml-1.5 w-fit text-ink-muted">
          <div className="grid gap-inline pl-block pt-field-gap">
            <Facts
              rows={[
                ["Now", both(live)],
                ["Health", both(health)],
                ["Repair", both(repair)],
                ["Kind", plain(fleetAgentHierarchyLabel(p))],
                ["Tasks", plain(fleetAgentTaskContractLabel(p))],
                ["Tools", toolWords(p)],
                ["Trust", TRUST_WORDS[p.trust_ceiling || "L4"] ?? p.trust_ceiling],
                ["When it fails", recoveryWords(p, nameOf)],
                ["Memory", str("memory_scope") && <code className="font-mono text-xs">{str("memory_scope")}</code>],
                ["Work folder", str("workdir") && <code className="font-mono text-xs">{str("workdir")}</code>],
              ]}
            />
            {str("soul") && <Verbatim className="max-h-40">{str("soul")}</Verbatim>}
          </div>
        </Disclosure>
      )}

      <div className="flex flex-wrap items-center gap-field-gap">
        {e.kind === "roster" && (
          <Button size="sm" onClick={() => openAgent(e.slug)}>
            Open its page
          </Button>
        )}
        {fleetEntityCanAct(e) && (
          <>
            <Button variant="ghost" size="sm" disabled={busy} onClick={onWake}>
              <Zap className="size-3.5" />
              Wake now
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => onEnabled(!e.enabled)}>
              {e.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
              {e.enabled ? "Pause" : "Resume"}
            </Button>
          </>
        )}
        {e.manageView && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              location.hash = e.manageView;
            }}
          >
            Manage
            <ArrowUpRight className="size-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

/** Which tools an agent may use. A short list is named, a long one is counted. */
function toolWords(p: { tool_allow?: string[] | null; tool_deny?: string[] | null }): string {
  const some = (names: string[]) => {
    if (names.length <= 4) return names.join(", ");
    const risky = highImpactToolNames(names);
    return `${count(names.length, "tool")}${risky.length > 0 ? ` (with ${risky.join(", ")})` : ""}`;
  };
  const [only, not] = [p.tool_allow || [], p.tool_deny || []];
  if (only.length > 0) return `Only ${some(only)}${not.length > 0 ? `, and never ${some(not)}` : ""}`;
  return not.length > 0 ? `All but ${some(not)}` : "All";
}
