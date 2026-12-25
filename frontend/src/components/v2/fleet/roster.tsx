// The team: every agent with its face, what it is for and when it wakes next. Opening one
// leads to its page. What can be done to it from here is in its menu.
//
// Built-in guardians stand apart from the agents the person made, and retired ones come
// last: they are still there, and can be brought back.
import * as React from "react";
import { Archive, ArchiveRestore, CalendarClock, Pause, Pencil, Play, Plus, Siren, Trash2, Wrench, Zap } from "lucide-react";
import { Face } from "@/components/Face";
import { Badge, Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { ActionsMenu, ReloadButton, Unread } from "@/components/v2/fleet/parts";
import { AgentFormDialog } from "@/components/v2/fleet/roster-form";
import { RemoveAgentDialog, RetireAgentDialog } from "@/components/v2/fleet/roster-dialogs";
import { useRoster } from "@/components/v2/fleet/use-roster";
import { agentSigns, count, plain, whenPast } from "@/components/v2/fleet/words";
import { summarizeAgentRuntimeStatus } from "@/lib/agentdetail";
import { openAgent } from "@/lib/agentnav";
import { agentIdentityKind, type AgentProfile } from "@/lib/agentshared";
import { openIncident } from "@/lib/incidentnav";
import { ROSTER_ROW_WINDOW, filterAgentRoster, rosterFilterBuckets, type RosterFilter } from "@/lib/rosterfilters";
import {
  agentSchedulePressurePassport,
  guardianQuietingSummary,
  noisySystemGuardians,
  systemGuardianSafetySummary,
} from "@/lib/rosterguardians";
import { rosterRepairIssue, rosterWakeIssue } from "@/lib/rosterpassports";

/** A team this small is read at a glance; a search box would only be one more thing. */
const SEARCH_FROM = 9;

type Group = "own" | "system" | "retired";
const GROUPS: { id: Group; title: string; note?: string }[] = [
  { id: "own", title: "Your agents" },
  { id: "system", title: "Built-in guardians", note: "They came with the system and keep it healthy." },
  { id: "retired", title: "Retired", note: "They never wake. What they wrote and remember is kept, and you can bring them back." },
];

function groupOf(p: AgentProfile): Group {
  return p.retired ? "retired" : agentIdentityKind(p) === "system" ? "system" : "own";
}

/** How the agent ends, where it is not simply here to stay. */
function endsWords(p: AgentProfile): string {
  const l = p.lifecycle;
  const done = l?.completed_cycles || 0;
  if (l?.max_cycles) return `${done} of ${count(l.max_cycles, "round")} done`;
  if (l?.mode === "retire_on_complete" || l?.retire_on_complete) return "Retires when its work is done";
  return "";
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
  const [q, setQ] = React.useState("");
  const [win, setWin] = React.useState(ROSTER_ROW_WINDOW);
  const [creating, setCreating] = React.useState(false);
  // Held as the object it was opened with: a poll brings a new one, and a form rebuilt
  // from it would wipe what the person is typing.
  const [editing, setEditing] = React.useState<AgentProfile | null>(null);

  React.useEffect(() => {
    setWin(ROSTER_ROW_WINDOW);
  }, [filter, q]);

  const nameOf = (slug: string) => list.find((p) => p.slug === slug)?.name || slug;
  const query = q.trim().toLocaleLowerCase();
  const matched = filterAgentRoster(list, filter, mailboxCounts, schedulePressure).filter(
    (p) => !query || [p.name, p.slug, p.description].some((t) => t?.toLocaleLowerCase().includes(query)),
  );
  const ordered = GROUPS.flatMap((g) => matched.filter((p) => groupOf(p) === g.id));
  const visible = ordered.slice(0, win);
  const chips = rosterFilterBuckets(list, mailboxCounts, schedulePressure);

  return (
    <Page
      title="Roster"
      description="Your team: what each agent is for, and when it wakes next."
      width="wide"
      actions={
        <>
          <ReloadButton loading={loading} onClick={() => void reload()} />
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus className="size-4" />
            New agent
          </Button>
        </>
      }
    >
      {!loaded && profilesErr ? (
        <ErrorState title="The roster could not be read" message={profilesErr} onRetry={() => void reload()} />
      ) : !loaded ? (
        <LoadingState label="the roster" />
      ) : (
        <>
          <Unread
            reads={[
              { what: "the agents", error: profilesErr },
              { what: "their private skills", error: readErrors.skills },
              { what: "their messages", error: readErrors.board },
              { what: "their schedules", error: readErrors.schedules },
            ]}
            onRetry={() => void reload()}
          />

          {list.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-inline">
              <FilterChips items={chips} value={filter} onChange={setFilter} ariaLabel="Filter the roster" />
              {(list.length >= SEARCH_FROM || q) && (
                <SearchInput label="Search the team" value={q} onChange={(e) => setQ(e.target.value)} />
              )}
            </div>
          )}

          {list.length === 0 ? (
            <EmptyState
              title="No agents yet"
              description="An agent has a name, a job and a spending limit of its own. It wakes on a schedule, when something happens, or when you ask."
              action={<Button onClick={() => setCreating(true)}>Make the first one</Button>}
            />
          ) : matched.length === 0 ? (
            <EmptyState title="No matching agents" description="Try other words or another filter." />
          ) : (
            <div className="grid gap-section pt-field-gap">
              {GROUPS.map((g) => {
                const members = visible.filter((p) => groupOf(p) === g.id);
                if (members.length === 0) return null;
                return (
                  <Section key={g.id} title={g.title}>
                    {g.note && <p className="-mt-field-gap max-w-prose text-sm text-ink-muted">{g.note}</p>}
                    {g.id === "system" && (
                      <GuardianNoise
                        list={list}
                        pressure={schedulePressure}
                        busy={isBusy("guardians")}
                        onQuiet={() => void quietGuardians()}
                      />
                    )}
                    <ul aria-label={g.title} className="grid gap-inline md:grid-cols-2 2xl:grid-cols-3">
                      {members.map((p) => (
                        <Member
                          key={p.slug}
                          p={p}
                          nameOf={nameOf}
                          messages={mailboxCounts[p.slug.toLowerCase()] || mailboxCounts[p.slug] || 0}
                          skills={skillCounts[p.slug] || 0}
                          pressure={schedulePressure[p.slug] || agentSchedulePressurePassport(p, [])}
                          busy={isBusy(p.slug)}
                          pausing={isBusy(`schedule:${p.slug}`)}
                          onWake={() => void wake(p.slug)}
                          onEnabled={(on) => void setEnabled(p.slug, on)}
                          onEdit={() => setEditing(p)}
                          onRepair={() => void repair(p.slug)}
                          onPauseSchedules={(ids) => void pauseFrequentSchedules(p.slug, ids)}
                          onRetire={() => void openRetire(p.slug)}
                          onRevive={() => void revive(p.slug)}
                          onRemove={() => void openRemove(p.slug)}
                        />
                      ))}
                    </ul>
                  </Section>
                );
              })}
            </div>
          )}

          {matched.length > win && (
            <Button className="self-start" onClick={() => setWin((w) => w + ROSTER_ROW_WINDOW)}>
              Show {matched.length - win} more
            </Button>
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
          name={nameOf(retiring.slug)}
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
          name={nameOf(removing.slug)}
          input={removing.input}
          impactErr={impactErr}
          onReload={() => void openRemove(removing.slug)}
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

/** One agent. The whole card opens its page; the menu stays on top of that. */
function Member({
  p,
  nameOf,
  messages,
  skills,
  pressure,
  busy,
  pausing,
  onWake,
  onEnabled,
  onEdit,
  onRepair,
  onPauseSchedules,
  onRetire,
  onRevive,
  onRemove,
}: {
  p: AgentProfile;
  nameOf: (slug: string) => string;
  messages: number;
  skills: number;
  pressure: ReturnType<typeof agentSchedulePressurePassport>;
  busy: boolean;
  pausing: boolean;
  onWake: () => void;
  onEnabled: (on: boolean) => void;
  onEdit: () => void;
  onRepair: () => void;
  onPauseSchedules: (ids: string[]) => void;
  onRetire: () => void;
  onRevive: () => void;
  onRemove: () => void;
}) {
  const name = p.name || p.slug;
  const rt = summarizeAgentRuntimeStatus(p.status);
  const signs = agentSigns(p, rt, { nameOf });
  const often = !p.system && pressure.frequent > 0;
  const off = signs.off ?? (often ? { label: "Wakes often", tone: "warn" as const, detail: plain(pressure.detail) } : null);
  const wakeIssue = rosterWakeIssue(p);
  const repairIssue = rosterRepairIssue(p);
  const extra = [
    messages > 0 && `${count(messages, "message")} waiting`,
    skills > 0 && count(skills, "private skill"),
    endsWords(p),
  ].filter(Boolean);
  const line = p.retired
    ? [p.retired_ms ? `Retired ${whenPast(p.retired_ms)}` : "Retired", p.retired_reason?.trim()].filter(Boolean).join(": ")
    : signs.line;
  return (
    <li className="group relative flex min-w-0 items-start gap-inline rounded-xl border border-line-subtle bg-surface-raised p-block transition-colors hover:border-line-control">
      <Face slug={p.slug} mood={signs.mood} muted={p.retired} size={56} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-row-gap gap-y-1">
          <button
            type="button"
            onClick={() => openAgent(p.slug)}
            className="min-w-0 break-words text-left font-display text-lg font-semibold leading-snug text-ink-primary outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-focus-ring"
          >
            {name}
          </button>
          {off && (
            <Badge tone={off.tone} title={off.detail}>
              {off.label}
            </Badge>
          )}
        </div>
        {p.description?.trim() && <p className="mt-0.5 line-clamp-2 text-sm text-ink-secondary">{p.description}</p>}
        <p className="mt-field-gap text-sm text-ink-muted">{line}</p>
        {extra.length > 0 && !p.retired && <p className="text-sm text-ink-muted">{extra.join(", ")}</p>}
      </div>
      <ActionsMenu
        of={name}
        className="relative z-10 -mr-2 -mt-1"
        actions={[
          !p.retired && { label: "Wake now", icon: Zap, onSelect: onWake, disabled: busy || !!wakeIssue, why: plain(wakeIssue) },
          !p.retired &&
            (p.enabled
              ? { label: "Pause", icon: Pause, onSelect: () => onEnabled(false), disabled: busy }
              : { label: "Resume", icon: Play, onSelect: () => onEnabled(true), disabled: busy }),
          p.retired && { label: "Bring back", icon: ArchiveRestore, onSelect: onRevive, disabled: busy },
          { label: "Edit", icon: Pencil, onSelect: onEdit },
          !p.retired && {
            label: "Repair",
            icon: Wrench,
            onSelect: onRepair,
            disabled: busy || !!repairIssue,
            why: plain(repairIssue) || "A doctor looks at what went wrong",
          },
          pressure.frequentIds.length > 0 && {
            label: "Pause frequent schedules",
            icon: CalendarClock,
            onSelect: () => onPauseSchedules(pressure.frequentIds),
            disabled: pausing,
          },
          !!rt.repairIncidentId && {
            label: "Open the repair incident",
            icon: Siren,
            onSelect: () => openIncident(rt.repairIncidentId!),
          },
          !p.retired && { label: "Retire", icon: Archive, onSelect: onRetire, disabled: busy },
          !p.system && { label: "Remove", icon: Trash2, onSelect: onRemove, disabled: busy, danger: true },
        ]}
      />
    </li>
  );
}

/** Shown only while some guardian may be louder than a guardian should be. */
function GuardianNoise({
  list,
  pressure,
  busy,
  onQuiet,
}: {
  list: AgentProfile[];
  pressure: Record<string, ReturnType<typeof agentSchedulePressurePassport>>;
  busy: boolean;
  onQuiet: () => void;
}) {
  const quieting = guardianQuietingSummary(list, pressure);
  if (quieting.tone !== "warn") return null;
  const noisy = noisySystemGuardians(list);
  return (
    <div className="grid gap-field-gap">
      <div className="flex flex-wrap items-center gap-x-block gap-y-field-gap text-sm text-ink-secondary">
        <p className="min-w-0 max-w-prose">
          {noisy.length > 0
            ? `${count(noisy.length, "guardian")} can spend, remember or notify you more than needed.`
            : `${count(quieting.frequentSchedules, "schedule")} wake guardians more often than needed.`}
        </p>
        <Button size="sm" onClick={onQuiet} disabled={busy}>
          Quiet guardians
        </Button>
      </div>
      <Disclosure summary="What this changes" summaryClassName="text-ink-muted -ml-1.5 w-fit">
        <ul className="grid gap-1 pl-block text-sm text-ink-secondary">
          <li>They stop writing to shared memory and keep their own notes apart.</li>
          <li>They tell you only about warnings, at most once every 8 hours.</li>
          <li>They ask before most actions, and get a spending limit per run and per day.</li>
          {quieting.frequentSchedules > 0 && (
            <li>{count(quieting.frequentSchedules, "schedule")} that wake them too often are paused.</li>
          )}
        </ul>
        {noisy.length > 0 && (
          <ul className="mt-inline grid gap-1 pl-block text-sm text-ink-muted">
            {noisy.map((p) => (
              <li key={p.slug}>
                <span className="text-ink-primary">{p.name || p.slug}</span>: {systemGuardianSafetySummary(p).replace(/^review:\s*/, "")}
              </li>
            ))}
          </ul>
        )}
      </Disclosure>
    </div>
  );
}
