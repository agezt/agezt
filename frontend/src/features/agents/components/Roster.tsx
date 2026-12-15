import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Users, RefreshCw, Pause, Play, Trash2, Plus, Pencil, Bot, Archive, ArchiveRestore, Skull, Activity, Sparkles, IdCard, ShieldCheck, Zap, Wrench, Megaphone, Mail, CalendarClock, GitBranch, AlertTriangle, Network } from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { openAgent } from "@/lib/agentnav";
import { openIncident } from "@/lib/incidentnav";
import { cn, fmtDateTime } from "@/app/utils";
import { money } from "@/app/format";
import { Button } from "@/components/ui/button";
import { useUI } from "@/components/ui/feedback";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { Page } from "@/components/ui/page";
import { ErrorText, KeyValue } from "@/components/JsonView";
import { Disclosure } from "@/components/ui/disclosure";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AgentActivityPanel } from "@/components/v2/fleet/agent-activity-panel";
import { summarizeConfigOverrides, summarizeAgentRuntimeStatus } from "@/lib/agentdetail";
import { useEvents } from "@/app/events";
import { applyAgentLivePatches, reduceAgentLivePatchMap, shouldReloadAgentCatalog, type AgentLivePatchMap } from "@/lib/agentlive";
import {
  agentEnableToast,
  agentIdentityKind,
  agentRemoveToast,
  agentRetireToast,
  agentReviveToast,
  formatWakeDue,
  type AgentEnableResult,
  type AgentProfile,
  type AgentRemoveResult,
  type AgentRetireResult,
  type AgentReviveResult,
  type RosterBoardMessage,
  type RosterSchedule,
} from "@/lib/agentshared";
import { agentNeedsRepair } from "@/lib/fleet";
import {
  ROSTER_ROW_WINDOW,
  agentNeedsAttention,
  filterAgentRoster,
  rosterFilterBuckets,
  sortAgentRoster,
  type RosterFilter,
} from "@/lib/rosterfilters";
import {
  agentNoiseBudgetPassport,
  agentNoisePolicySummary,
  agentSchedulePressurePassport,
  guardianQuietingSummary,
  guardianQuietPolicyPayload,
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
  agentHierarchySummary,
  agentLifecycleSummary,
  agentTaskContractSummary,
  agentTaskProgressSummary,
  rosterGraveyardAgents,
  rosterRepairIssue,
  rosterWaitingMailboxCounts,
  rosterWakeIssue,
} from "@/lib/rosterpassports";
import {
  agentImpactInput,
  agentRemovalDefaultCascade,
  type AgentRemovalPlanInput,
} from "@/lib/rosterremoval";
import { AgentFormDialog } from "@/components/v2/fleet/roster-form";
import { AgentKindBadge, IdentityPill } from "./roster/cards";
import { RemoveAgentDialog, RetireAgentDialog } from "@/components/v2/fleet/roster-dialogs";

// agentHue maps a slug to a stable hue (0–359) so every agent gets a consistent
// colored identity avatar across the UI. The deterministic hue + monogram live
// in @/lib/agent so the avatar can be shared; re-exported here for existing
// importers.
import { agentHue, initials } from "@/lib/agent";
import { SectionPanel } from "@/components/ui/section-panel";
import { Segmented } from "@/components/ui/segmented";
import type { AgentImpactResponse } from "@/app/api/types.generated";
export { agentHue, initials };

// Re-exports: Roster.tsx remains the public module for the roster domain — the
// pure rules now live in lib/roster{filters,guardians,passports,removal}.ts and
// the components in ./roster/*.
export {
  agentEnableToast,
  agentIdentityKind,
  agentRemoveToast,
  agentRetireToast,
  agentReviveToast,
  formatWakeDue,
  agentNeedsAttention,
  agentNeedsRepair,
  filterAgentRoster,
  sortAgentRoster,
  agentNoiseBudgetPassport,
  agentNoisePolicySummary,
  agentSchedulePressurePassport,
  guardianQuietingSummary,
  guardianQuietPolicyPayload,
  noisySystemGuardians,
  systemGuardianNoiseContract,
  systemGuardianRiskSummary,
  systemGuardianSafetySummary,
  agentGraveyardCleanupPassport,
  agentGraveyardStats,
  agentHealthIssueSummary,
  agentHierarchySummary,
  agentLifecycleSummary,
  agentTaskContractSummary,
  agentTaskProgressSummary,
  rosterRepairIssue,
  rosterWaitingMailboxCounts,
  rosterWakeIssue,
};
export type { AgentEnableResult, AgentProfile, AgentRemoveResult, AgentRetireResult, AgentReviveResult };
export { slugOk, usdToMc } from "@/lib/agentshared";
export { systemGuardianSafetyIssues } from "@/lib/rosterguardians";
// The form's rule and its two components were re-exported from here while the
// form lived in this feature. V2-3e-6b deleted that module: the rule is
// `lib/rosterform.ts` and the form is the shared V2 dialog, so the three names
// left with it rather than being re-pointed — nothing imported them from this
// module except the tests that moved with the rule.
// The removal rules are no longer drawn by this page — the shared V2 dialogs
// are — but this module is still the roster domain's public face, so the names
// its consumers already import from here keep answering.
export {
  agentImpactInput,
  agentRemovalCascadePreset,
  agentRemovalDecisionSummary,
  agentRemovalDefaultCascade,
  agentRemovalImpactSummary,
  agentRemovalPlan,
  agentRemovalToggleItems,
} from "@/lib/rosterremoval";

// ROSTER_ROW_WINDOW — how many rows a surface draws at once — lives in
// `lib/rosterfilters.ts`, so the V2 table and this card read ONE window.

// The icon each filter bucket wears. The buckets themselves — their order,
// their labels and their counts — live in `lib/rosterfilters.ts`.
const FILTER_ICON = {
  all: Network,
  attention: AlertTriangle,
  direct: Bot,
  subagents: GitBranch,
  system: ShieldCheck,
  repair: Wrench,
  mailbox: Mail,
  paused: Pause,
  graveyard: Skull,
} as const;

// Roster is the agent-identity console (M785): the durable, named agents
// (M783) — each with its own soul, model, cost ceiling, and memory scope —
// with create/edit/pause/resume/remove governance. Run one from chat or the
// CLI with `agt run --agent <slug>`; the lead delegates to them by name.
export function Roster() {
  const ui = useUI();
  const { subscribe } = useEvents();
  const [profiles, setProfiles] = useState<AgentProfile[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  // The identity being edited, held as the OBJECT it was opened with — a dialog
  // that rebuilt its draft from a fresh `list` entry on every poll would wipe
  // what the operator was typing.
  const [editing, setEditing] = useState<AgentProfile | null>(null);
  const [activityFor, setActivityFor] = useState<string | null>(null);
  const [activityFocus, setActivityFocus] = useState<Record<string, string>>({});
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>("all");
  const [cardWin, setCardWin] = useState(ROSTER_ROW_WINDOW);

  // Reset the render window whenever the roster tab changes so a new filter
  // always starts from the top of its result set.
  useEffect(() => {
    setCardWin(ROSTER_ROW_WINDOW);
  }, [rosterFilter]);
  // The two confirmations are the SHARED V2 dialogs
  // (`components/v2/fleet/roster-dialogs.tsx`): this page keeps only what it
  // was opened WITH — the identity and the impact the daemon answered — and the
  // dialog owns the draft (the reason, the cascade) it will hand back.
  const [retiring, setRetiring] = useState<{
    slug: string;
    impact: Omit<AgentRemovalPlanInput, "cascade">;
  } | null>(null);
  const [removing, setRemoving] = useState<{ slug: string; input: AgentRemovalPlanInput } | null>(null);
  const [impactErr, setImpactErr] = useState<string | null>(null);
  // Per-agent private-skill counts (M943): how many skills each agent owns
  // (Skill.Agent == slug), so an operator sees who has learned what before
  // sharing/reassigning (M942) or exporting (`agt skill export --all --agent`).
  const [skillCounts, setSkillCounts] = useState<Record<string, number>>({});
  const [mailboxCounts, setMailboxCounts] = useState<Record<string, number>>({});
  const [schedulePressure, setSchedulePressure] = useState<Record<string, ReturnType<typeof agentSchedulePressurePassport>>>({});
  const [livePatches, setLivePatches] = useState<AgentLivePatchMap>({});
  // Keep the interval handle so a refresh-on-event nudge can coexist with the
  // poll without leaking timers (preserves the original useRef import).
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Per-poll AbortController. We cancel any in-flight reload the next time
  // reload runs so an over-budget request can't accumulate (the original
  // 8-second setInterval would stack up aborted-but-unmounted fetches if
  // the backend ever took longer than the poll period; on a large journal
  // the 11× journal.Range walk in `agentStatusViews` could realistically
  // trip the kernel's 10-minute per-connection read deadline, leading to a
  // hung reload that prevented the next poll from doing anything useful).
  const reloadAbortRef = useRef<AbortController | null>(null);

  async function reload() {
    // Cancel any in-flight previous reload before starting the next one.
    if (reloadAbortRef.current) {
      try { reloadAbortRef.current.abort(); } catch { /* noop */ }
    }
    const ac = new AbortController();
    reloadAbortRef.current = ac;
    // Soft client-side cap so a stuck `/api/agents` (which itself can drive
    // up to O(11N) journal work) can't freeze the page. We treat any abort
    // as "this tick had no fresh data", keeping the previous rendered list
    // and merely bumping `err` so the operator sees a non-fatal warning.
    // Five seconds covers a worst-case healthy journal; the polling cadence
    // (8s) means we don't even visibly flicker.
    const timeoutMs = 5000;
    setLoading(true);
    try {
      const [d, sk, bd, sch] = await Promise.all([
        getJSON("/api/agents", undefined, { signal: ac.signal, timeoutMs }),
        getJSON("/api/skills", { signal: ac.signal }).catch(() => ({ skills: [] })),
        getJSON("/api/board", undefined, { signal: ac.signal }).catch(() => ({ messages: [] })),
        getJSON("/api/schedules", { signal: ac.signal }).catch(() => ({ schedules: [] })),
      ]);
      // If the user navigated or another reload fired, drop this tick's data.
      if (reloadAbortRef.current !== ac) return;
      const nextProfiles = d.profiles || [];
      setProfiles(nextProfiles);
      const counts: Record<string, number> = {};
      for (const s of sk.skills || []) {
        if (s.agent) counts[s.agent] = (counts[s.agent] || 0) + 1;
      }
      setSkillCounts(counts);
      setMailboxCounts(rosterWaitingMailboxCounts(bd?.messages || [], nextProfiles.map((p) => p.slug)));
      setSchedulePressure(Object.fromEntries(nextProfiles.map((p) => [p.slug, agentSchedulePressurePassport(p, sch?.schedules || [])])));
      setErr(null);
    } catch (e) {
      // Aborted (timeout or superseded poll) is a soft "no fresh data" — the
      // previous list stays on screen and we don't surface it as a hard error.
      const err2 = e as (Error & { status?: number });
      const aborted = err2?.name === "AbortError" || ac.signal.aborted || err2?.status === 0;
      if (aborted) return;
      if (reloadAbortRef.current !== ac) return;
      setErr(err2.message);
    } finally {
      if (reloadAbortRef.current === ac) {
        reloadAbortRef.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    reload();
    pollRef.current = setInterval(reload, 8000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe((ev) => {
      setLivePatches((prev) => reduceAgentLivePatchMap(prev, ev));
      if (!shouldReloadAgentCatalog(ev)) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => void reload(), 1200);
    });
    return () => {
      if (t) clearTimeout(t);
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]);

  // retire moves an agent to the graveyard (M846): fetch the impact first (which
  // standing orders fire it) and show it in the confirm, so the effects are
  // explicit before the agent is retired. Recoverable via Revive.
  async function retire(slug: string) {
    let impact: Partial<AgentImpactResponse> = {};
    let err: string | null = null;
    try {
      impact = await getJSON("/api/agents/impact", { ref: slug });
    } catch (e) {
      // Impact is advisory; proceed without it if the lookup fails — and say so
      // in the dialog, rather than drawing an empty impact as if it were the
      // daemon's own answer.
      err = (e as Error).message;
    }
    setImpactErr(err);
    setRetiring({ slug, impact: agentImpactInput(impact) });
  }

  async function confirmRetire(reason: string) {
    if (!retiring) return;
    const { slug } = retiring;
    setBusy(slug);
    try {
      const res = await postAction(
        "/api/agents/retire",
        reason ? { ref: slug, reason } : { ref: slug },
      );
      ui.toast(agentRetireToast(slug, res), "success");
      setRetiring(null);
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function revive(slug: string) {
    setBusy(slug);
    try {
      const res = await postAction("/api/agents/revive", { ref: slug });
      ui.toast(agentReviveToast(slug, res), "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function setAgentEnabled(slug: string, enabled: boolean) {
    setBusy(slug);
    try {
      const res = await postAction("/api/agents/enable", {
        ref: slug,
        enabled: enabled ? "true" : "false",
      });
      ui.toast(agentEnableToast(slug, enabled, res), "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function wakeAgent(slug: string) {
    setBusy(slug);
    try {
      const res = await postJSON("/api/agents/wake", { ref: slug, reason: "manual operator wake" });
      ui.toast(`${slug} wake queued`, "success");
      if (res?.correlation_id) setActivityFocus((prev) => ({ ...prev, [slug]: res.correlation_id || "" }));
      setActivityFor(slug);
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function repairAgent(slug: string) {
    setBusy(slug);
    try {
      const res = await postJSON("/api/agents/repair", {
        ref: slug,
        reason: `operator requested repair from ${slug} roster card`,
      });
      ui.toast(res?.correlation_id ? `${slug} repair accepted (${res.correlation_id})` : `${slug} repair accepted`, "success");
      if (res?.correlation_id) setActivityFocus((prev) => ({ ...prev, [slug]: res.correlation_id || "" }));
      setActivityFor(slug);
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function removeAgent(slug: string) {
    let impact: Partial<AgentImpactResponse> = {};
    let err: string | null = null;
    try {
      impact = await getJSON("/api/agents/impact", { ref: slug });
    } catch (e) {
      // Impact is advisory; the remove call itself remains authoritative — and
      // the dialog says which of the two it is looking at.
      err = (e as Error).message;
    }
    const input = agentImpactInput(impact);
    setImpactErr(err);
    setRemoving({ slug, input: { ...input, cascade: agentRemovalDefaultCascade(input) } });
  }

  async function confirmRemove(cascade: AgentRemovalPlanInput["cascade"]) {
    if (!removing) return;
    const target = removing;
    setBusy(target.slug);
    try {
      const res = await postJSON("/api/agents/remove", { ref: target.slug, cascade });
      setRemoving(null);
      ui.toast(
        agentRemoveToast(target.slug, res),
        res.removed ? "success" : "info",
      );
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function quietNoisyGuardians() {
    const targets = noisySystemGuardians(list);
    const activeGuardians = list.filter((profile) => profile.system && !profile.retired);
    const frequentScheduleIds = Array.from(new Set(
      activeGuardians.flatMap((profile) => schedulePressure[profile.slug]?.frequentIds || []),
    ));
    if (targets.length === 0 && frequentScheduleIds.length === 0) return;
    setBusy("guardians");
    try {
      // Two kinds of work: quiet the guardian, pause its frequent schedules.
      // The answers differ, so the batch is a list of promises, not a
      // concatenation of two lists of different shapes.
      const jobs: Promise<unknown>[] = [
        ...targets.map((profile) =>
          postJSON("/api/agents/capabilities", guardianQuietPolicyPayload(profile)),
        ),
        ...frequentScheduleIds.map((id) => postAction("/api/schedule/enable", { id, enabled: "false" })),
      ];
      await Promise.all(jobs);
      ui.toast(
        `${targets.length} system guardian${targets.length === 1 ? "" : "s"} quieted${frequentScheduleIds.length > 0 ? `; ${frequentScheduleIds.length} frequent schedule${frequentScheduleIds.length === 1 ? "" : "s"} paused` : ""}`,
        "success",
      );
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function pauseFrequentSchedules(slug: string, scheduleIds: string[]) {
    const ids = Array.from(new Set(scheduleIds.filter(Boolean)));
    if (ids.length === 0) return;
    if (!(await ui.confirm({
      title: `Pause frequent schedules for ${slug}?`,
      message: `${ids.length} schedule${ids.length === 1 ? "" : "s"} will stop waking this agent automatically. Manual wake, mailbox wake, and delegation remain available.`,
      confirmLabel: "Pause schedules",
      danger: false,
    }))) return;
    setBusy(`schedule:${slug}`);
    try {
      await Promise.all(ids.map((id) => postAction("/api/schedule/enable", { id, enabled: "false" })));
      ui.toast(`${ids.length} frequent schedule${ids.length === 1 ? "" : "s"} paused for ${slug}`, "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const list = useMemo(() => sortAgentRoster(applyAgentLivePatches(profiles || [], livePatches)), [profiles, livePatches]);
  const shownList = useMemo(() => filterAgentRoster(list, rosterFilter, mailboxCounts, schedulePressure), [list, mailboxCounts, rosterFilter, schedulePressure]);
  const visibleList = useMemo(() => shownList.slice(0, cardWin), [shownList, cardWin]);
  const guardianRisk = systemGuardianRiskSummary(list);
  const noisyGuardians = noisySystemGuardians(list);
  const guardianQuieting = guardianQuietingSummary(list, schedulePressure);
  // The two "what every guardian says" roll-ups and the filter buckets' own
  // counts come from `lib/` now: the V2 table reads the same three answers, and
  // a count that only one shell can produce is a count that drifts.
  const sharedNoise = sharedGuardianNoise(list, schedulePressure);
  const shared = sharedSystemPolicy(list);
  const filterBuckets = rosterFilterBuckets(list, mailboxCounts, schedulePressure);
  const graveyardStats = agentGraveyardStats(list);
  const graveyardCleanup = agentGraveyardCleanupPassport(list);
  const graveyardAgents = useMemo(() => rosterGraveyardAgents(list), [list]);

  return (
    <Page
      icon={Users}
      title="Agent roster"
      width="wide"
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={reload} disabled={loading} aria-label="Refresh">
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </Button>
          {guardianQuieting.tone === "warn" && (
            <Button
              size="sm"
              variant="ghost"
              onClick={quietNoisyGuardians}
              disabled={busy === "guardians"}
              title="Apply quiet policy and pause frequent system guardian schedules"
              aria-label="Quiet noisy guardians"
            >
              <Megaphone className="h-3.5 w-3.5" />
              Quiet guardians
            </Button>
          )}
          <Button size="sm" onClick={() => setShowForm(true)}>
            <Plus className="h-3.5 w-3.5" />
            New agent
          </Button>
        </>
      }
    >

      {showForm && (
        <AgentFormDialog
          key="agent-form-new"
          open
          onOpenChange={(next) => {
            if (!next) setShowForm(false);
          }}
          profile={null}
          onSaved={(slug, created) => {
            setShowForm(false);
            ui.toast(created ? `agent ${slug} created` : `agent ${slug} updated`, "success");
            reload();
          }}
          onError={(msg) => ui.toast(msg, "error")}
        />
      )}

      {/* No metric row. The filter below is the census — it prints the same
          counts AND hides the empty buckets, so eight cards (five of them zero,
          the eighth stranded alone on a second row) said less than the chips do.
          Third time this duplication turned up: Alerts and Runs had it too. */}

      {guardianRisk && (
        <SectionPanel
          icon={ShieldCheck}
          title="Guardian noise"
          status={noisyGuardians.length > 0 ? `${noisyGuardians.length} noisy` : guardianQuieting.label}
          tone={guardianQuieting.tone === "warn" ? "warn" : guardianQuieting.tone === "good" ? "good" : "muted"}
        >
          <p className="text-xs text-muted">{guardianQuieting.detail}</p>
          {guardianQuieting.tone === "warn" && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Badge variant="warn">{guardianQuieting.quietTargets} quiet target{guardianQuieting.quietTargets === 1 ? "" : "s"}</Badge>
              <Badge variant={guardianQuieting.frequentSchedules > 0 ? "warn" : "default"}>
                {guardianQuieting.frequentSchedules} frequent schedule{guardianQuieting.frequentSchedules === 1 ? "" : "s"}
              </Badge>
              {noisyGuardians.slice(0, 4).map((profile) => (
                <Badge key={profile.slug} variant="default">{profile.slug}</Badge>
              ))}
              {noisyGuardians.length > 4 && <Badge variant="default">+{noisyGuardians.length - 4}</Badge>}
            </div>
          )}
        </SectionPanel>
      )}

      {profiles && profiles.length > 0 && (
        <Segmented
          ariaLabel="Filter the roster"
          className="flex-wrap"
          value={rosterFilter}
          onChange={setRosterFilter}
          // An empty bucket is not a choice — only "All" is always offered. The
          // buckets, their order and their counts come from
          // `lib/rosterfilters.ts`, which the V2 table reads too; this page only
          // chooses the icon each one wears.
          options={filterBuckets.map((b) => ({ value: b.id, label: b.label, icon: FILTER_ICON[b.id], count: b.count }))}
        />
      )}

      {graveyardStats.count > 0 && (
        <section className="rounded-xl border border-border bg-card/45 p-3" aria-label="Agent graveyard">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-normal text-muted">
                <Skull className="h-3 w-3" /> Agent graveyard
              </div>
              <div className="mt-1 text-sm font-medium text-foreground">
                {graveyardStats.count} retired identit{graveyardStats.count === 1 ? "y" : "ies"}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
                <span>{graveyardStats.custom} custom</span>
                <span>{graveyardStats.subagents} sub-agent</span>
                <span>{graveyardStats.system} system</span>
                <span>{graveyardStats.withReason} with reason</span>
                <span>{graveyardCleanup.detail}</span>
                {graveyardStats.oldest?.retired_ms && (
                  <span>oldest: {graveyardStats.oldest.slug} · {fmtDateTime(graveyardStats.oldest.retired_ms)}</span>
                )}
              </div>
            </div>
            <div
              className={cn(
                "rounded-lg border px-2 py-1.5 text-xs",
                graveyardCleanup.tone === "warn"
                  ? "border-warn/40 bg-warn/10"
                  : graveyardCleanup.tone === "good"
                    ? "border-good/30 bg-good/5"
                    : "border-border bg-panel/50",
              )}
              title={graveyardCleanup.detail}
            >
              <div className={cn("text-xs font-semibold uppercase tracking-normal", graveyardCleanup.tone === "warn" ? "text-warn" : graveyardCleanup.tone === "good" ? "text-good" : "text-muted")}>
                Cleanup
              </div>
              <div className="mt-0.5 font-medium text-foreground/85">{graveyardCleanup.label}</div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setRosterFilter("graveyard")}>
              <Skull className="h-3.5 w-3.5" /> View graveyard
            </Button>
          </div>
          <div className="mt-2 grid gap-1.5 md:grid-cols-2 xl:grid-cols-3">
            {graveyardAgents.map((p) => (
              <div key={p.slug} className="min-w-0 rounded-lg border border-border bg-panel/45 p-2">
                <div className="flex min-w-0 items-start gap-2">
                  <AgentAvatar slug={p.slug} name={p.name} size={28} status="retired" />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => openAgent(p.slug)}
                      className="truncate font-mono text-xs font-semibold text-foreground hover:underline"
                    >
                      {p.slug}
                    </button>
                    {p.retired_reason?.trim() && (
                      <div className="mt-0.5 truncate text-[11px] text-muted" title={p.retired_reason.trim()}>
                        {p.retired_reason.trim()}
                      </div>
                    )}
                    <div className="mt-1 text-xs text-muted">
                      {agentIdentityKind(p)}{p.retired_ms ? ` · ${fmtDateTime(p.retired_ms)}` : ""}
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Open graveyard identity ${p.slug}`}
                    onClick={() => openAgent(p.slug)}
                  >
                    <IdCard className="h-3.5 w-3.5" /> Open
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Revive from graveyard ${p.slug}`}
                    disabled={busy === p.slug}
                    onClick={() => revive(p.slug)}
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" /> Revive
                  </Button>
                  {!p.system && (
                    <Button
                      size="sm"
                      variant="danger"
                      aria-label={`Remove from graveyard ${p.slug}`}
                      disabled={busy === p.slug}
                      onClick={() => removeAgent(p.slug)}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {retiring && (
        <RetireAgentDialog
          key={`retire-${retiring.slug}`}
          open
          onOpenChange={(next) => {
            if (!next) setRetiring(null);
          }}
          slug={retiring.slug}
          impact={retiring.impact}
          impactErr={impactErr}
          busy={busy === retiring.slug}
          onConfirm={(reason) => void confirmRetire(reason)}
        />
      )}

      {removing && (
        <RemoveAgentDialog
          key={`remove-${removing.slug}`}
          open
          onOpenChange={(next) => {
            if (!next) setRemoving(null);
          }}
          slug={removing.slug}
          input={removing.input}
          impactErr={impactErr}
          busy={busy === removing.slug}
          onConfirm={(cascade) => void confirmRemove(cascade)}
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
          onSaved={(slug, created) => {
            setEditing(null);
            ui.toast(created ? `agent ${slug} created` : `agent ${slug} updated`, "success");
            reload();
          }}
          onError={(msg) => ui.toast(msg, "error")}
        />
      )}

      {err && <ErrorText>{err}</ErrorText>}
      {!profiles && !err && <SkeletonList count={3} />}
      {profiles && profiles.length === 0 && !showForm && (
        <EmptyState
          icon={Bot}
          title="No agents yet"
          hint='Create a named agent — its soul, model, and budget — then run it with "agt run --agent <slug>" or delegate to it by name.'
        />
      )}

      {profiles && profiles.length > 0 && shownList.length === 0 && (
        <EmptyState icon={Users} title="No matching agents" hint="Try a different roster filter." />
      )}

      <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {visibleList.map((p) => {
          const open = editing?.slug === p.slug || activityFor === p.slug;
          const lifecycle = p.lifecycle?.mode || (p.lifecycle?.retire_on_complete ? "retire_on_complete" : "persistent");
          const cfgSummary = summarizeConfigOverrides(p.config_overrides);
          const invalidRuntimeOverrides = cfgSummary.runtime.filter((r) => !r.valid).length;
          const runtimeStatus = summarizeAgentRuntimeStatus(p.status);
          const healthIssueSummary = agentHealthIssueSummary(runtimeStatus);
          const noiseSummary = agentNoisePolicySummary(p);
          const guardianSafety = systemGuardianSafetySummary(p);
          const lifecycleSummary = agentLifecycleSummary(p);
          const privateSkillCount = skillCounts[p.slug] || 0;
          const schedulePassport = schedulePressure[p.slug] || agentSchedulePressurePassport(p, []);
          const guardianNoiseContract = systemGuardianNoiseContract(p, schedulePassport);
          const wakeIssue = rosterWakeIssue(p);
          const repairIssue = rosterRepairIssue(p);
          const avatarStatus = p.retired
            ? "retired"
            : runtimeStatus.activeRunCount > 0
              ? "running"
              : runtimeStatus.operationalState === "paused" || !p.enabled
                ? "paused"
                : "sleeping";
          const waitingMailboxCount = mailboxCounts[p.slug.toLowerCase()] || mailboxCounts[p.slug] || 0;
          const fallbacks = (p.fallbacks || []).map((m) => m.trim()).filter(Boolean);
          const toolAllowCount = (p.tool_allow || []).filter((x) => x.trim()).length;
          const toolDenyCount = (p.tool_deny || []).filter((x) => x.trim()).length;
          const configOverrideCount = Object.keys(p.config_overrides || {}).length;
          return (
          <li
            key={p.id}
            className={cn(
              // No min-height. It was pinned at 420px so every footer lined
              // up, but a guardian card's content is ~170px — the other 250
              // were empty, on every card, and the page read as six windows
              // onto nothing. Grid rows still align the cards beside each
              // other; they just stop reserving room for content that is not
              // there.
              "glass flex flex-col overflow-hidden rounded-xl shadow-e1 transition-[box-shadow,border-color] hover:shadow-e2",
              open && "sm:col-span-2 xl:col-span-3",
            )}
          >
            <div className="border-b border-border/70 bg-card/35 p-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <button onClick={() => openAgent(p.slug)} title="Open identity page" className="shrink-0">
                  <AgentAvatar slug={p.slug} name={p.name} size={38} status={avatarStatus} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      onClick={() => openAgent(p.slug)}
                      title="Open identity page"
                      className={cn("truncate font-mono text-sm font-semibold hover:underline", p.retired ? "text-muted line-through" : "text-foreground")}
                    >
                      {p.slug}
                    </button>
                    {p.retired ? (
                      <Badge variant="default" className="inline-flex shrink-0 items-center gap-1 text-muted">
                        <Skull className="h-3 w-3" /> graveyard
                      </Badge>
                    ) : (
                      <Badge variant={p.enabled ? "good" : "default"} className="shrink-0">
                        {p.enabled ? "enabled" : "paused"}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 min-h-[1rem] truncate text-xs text-muted">
                    {p.name && p.name !== p.slug ? p.name : p.description || "identity profile"}
                  </div>
                </div>
              </div>
              {p.system && guardianNoiseContract.detail !== sharedNoise && (
                <div
                  className={cn(
                    "mt-2 flex min-w-0 items-start gap-1.5 rounded-md border px-2 py-1.5 text-[11px]",
                    guardianNoiseContract.tone === "warn"
                      ? "border-warn/40 bg-warn/10 text-warn"
                      : guardianNoiseContract.tone === "good"
                        ? "border-good/30 bg-good/5 text-good"
                        : "border-border bg-card/45 text-muted",
                  )}
                  title={guardianNoiseContract.detail}
                >
                  <Megaphone className="mt-0.5 h-3 w-3 shrink-0" />
                  <span className="shrink-0 font-medium">{guardianNoiseContract.label}</span>
                  <span className="min-w-0 truncate text-muted">{guardianNoiseContract.detail}</span>
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <AgentKindBadge profile={p} />
                {privateSkillCount > 0 && (
                  <IdentityPill className="bg-accent/10 text-accent" title={`${privateSkillCount} skill(s) private to this agent`}>
                    <Sparkles className="h-2.5 w-2.5" /> {privateSkillCount} skill{privateSkillCount === 1 ? "" : "s"}
                  </IdentityPill>
                )}
                {noiseSummary && !(p.system && noiseSummary === shared.noise) && (
                  <IdentityPill title={noiseSummary}>quiet policy</IdentityPill>
                )}
                {guardianSafety && !(p.system && guardianSafety === shared.safety) && (
                  <IdentityPill className={cn(guardianSafety.startsWith("review:") ? "bg-warn/10 text-warn" : "bg-good/10 text-good")} title={guardianSafety}>
                    system safety
                  </IdentityPill>
                )}
                {p.self_repair?.enabled && <IdentityPill>self-repair</IdentityPill>}
                {p.trust_ceiling && p.trust_ceiling !== "L4" && !(p.system && p.trust_ceiling === shared.ceiling) && (
                  <IdentityPill>ceiling {p.trust_ceiling}</IdentityPill>
                )}
                {runtimeStatus.healthText && (
                  <IdentityPill
                    className={cn(runtimeStatus.healthTone === "bad" && "bg-bad/10 text-bad", runtimeStatus.healthTone === "muted" && "bg-panel text-muted")}
                    title={healthIssueSummary || undefined}
                  >
                    {runtimeStatus.healthText}
                  </IdentityPill>
                )}
                {runtimeStatus.repairText && (
                  <IdentityPill
                    className={cn(
                      runtimeStatus.repairTone === "accent" && "bg-accent/10 text-accent",
                      runtimeStatus.repairTone === "good" && "bg-good/10 text-good",
                      runtimeStatus.repairTone === "bad" && "bg-bad/10 text-bad",
                    )}
                    title={runtimeStatus.repairDetail || (runtimeStatus.nextRepairEligibleMs ? `next eligible ${new Date(runtimeStatus.nextRepairEligibleMs).toLocaleString()}` : "autonomous self-repair state")}
                  >
                    {runtimeStatus.repairText}
                  </IdentityPill>
                )}
                {runtimeStatus.repairKindText && (
                  <IdentityPill
                    className={cn(
                      runtimeStatus.repairKindTone === "accent" && "bg-accent/10 text-accent",
                      runtimeStatus.repairKindTone === "warn" && "bg-warn/10 text-warn",
                    )}
                    title="repair family"
                  >
                    {runtimeStatus.repairKindText}
                  </IdentityPill>
                )}
                {runtimeStatus.repairIncidentText && runtimeStatus.repairIncidentId && (
                  <button
                    type="button"
                    onClick={() => openIncident(runtimeStatus.repairIncidentId!)}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-warn/10 px-1.5 py-0.5 text-xs font-medium text-warn transition-colors hover:border-warn/40 hover:bg-warn/15"
                    title={runtimeStatus.repairIncidentDetail || "Open repair incident"}
                  >
                    {runtimeStatus.repairIncidentText}
                  </button>
                )}
                {runtimeStatus.routingText && (
                  <IdentityPill
                    className={cn(runtimeStatus.routingTone === "bad" && "bg-bad/10 text-bad")}
                    title={runtimeStatus.routingDetail || "recent model-chain fallback pressure"}
                  >
                    {runtimeStatus.routingText}
                  </IdentityPill>
                )}
                {runtimeStatus.retryText && (
                  <IdentityPill
                    className={cn(runtimeStatus.retryTone === "bad" && "bg-bad/10 text-bad")}
                    title={runtimeStatus.retryDetail || "recent whole-run retry pressure"}
                  >
                    {runtimeStatus.retryText}
                  </IdentityPill>
                )}
                {runtimeStatus.escalationText && (
                  <IdentityPill
                    className={cn(
                      runtimeStatus.escalationTone === "bad" && "bg-bad/10 text-bad",
                      runtimeStatus.escalationTone === "accent" && "bg-accent/10 text-accent",
                    )}
                    title="open owner/escalation workload"
                  >
                    {runtimeStatus.escalationText}
                  </IdentityPill>
                )}
                {waitingMailboxCount > 0 && (
                  <IdentityPill className="bg-accent/10 text-accent" title={`${waitingMailboxCount} mailbox message${waitingMailboxCount === 1 ? "" : "s"} waiting for this agent`}>
                    <Mail className="h-2.5 w-2.5" /> inbox {waitingMailboxCount}
                  </IdentityPill>
                )}
                {runtimeStatus.liveText && (
                  <IdentityPill
                    className={cn(runtimeStatus.liveTone === "accent" && "bg-accent/10 text-accent")}
                    title={[
                      runtimeStatus.liveDetail || "active run",
                      runtimeStatus.activeStartedMs ? `since ${new Date(runtimeStatus.activeStartedMs).toLocaleString()}` : "",
                      runtimeStatus.activeLastEventMs ? `last ${new Date(runtimeStatus.activeLastEventMs).toLocaleString()}` : "",
                    ].filter(Boolean).join(" · ")}
                  >
                    {runtimeStatus.liveText}
                  </IdentityPill>
                )}
                {!runtimeStatus.liveText && runtimeStatus.operationalText && (
                  <IdentityPill
                    className={cn(
                      runtimeStatus.operationalState === "paused" && "bg-warn/10 text-warn",
                      runtimeStatus.operationalState === "sleeping" && "bg-panel text-muted",
                    )}
                    title={runtimeStatus.lastActivitySummary || "agent operational state"}
                  >
                    {runtimeStatus.operationalText}
                  </IdentityPill>
                )}
                {runtimeStatus.wakeText && (
                  <IdentityPill
                    className={cn(runtimeStatus.wakeTone === "accent" && "bg-accent/10 text-accent")}
                    title={runtimeStatus.nextWakeMs ? `${runtimeStatus.wakeDetail || "wake bindings"} · next ${new Date(runtimeStatus.nextWakeMs).toLocaleString()}` : runtimeStatus.wakeDetail || "wake bindings"}
                  >
                    {runtimeStatus.wakeText}
                  </IdentityPill>
                )}
                {(p.config_overrides && Object.keys(p.config_overrides).length > 0) && (
                  <IdentityPill className={cn(invalidRuntimeOverrides > 0 && "bg-bad/10 text-bad")} title={invalidRuntimeOverrides > 0 ? `${invalidRuntimeOverrides} invalid runtime override(s)` : "agent config overrides"}>
                    cfg {Object.keys(p.config_overrides).length}{invalidRuntimeOverrides > 0 ? ` !${invalidRuntimeOverrides}` : ""}
                  </IdentityPill>
                )}
                {lifecycle !== "persistent" && <IdentityPill>{lifecycleSummary}</IdentityPill>}
              </div>
            </div>

            <div className="flex flex-1 flex-col p-3">
              {p.description && p.name && p.name !== p.slug && <div className="text-xs text-muted">{p.description}</div>}
              {/* The soul is the agent's full system prompt. Clamped to three
                  lines it read as a paragraph chopped mid-word under the
                  one-line description that already says the same thing in
                  human terms — so it waits for the card to be opened. */}
              {p.soul && open && (
                <div className="mt-2 whitespace-pre-wrap rounded-md bg-panel px-2 py-1.5 text-xs text-muted">
                  {p.soul}
                </div>
              )}
              <Disclosure className="mt-2" summary={<span className="text-xs text-muted">details</span>}>
                <div className="rounded-md border border-border/60 bg-panel/40 p-2 text-xs">
                  <KeyValue
                    pairs={([
                      p.model ? ["model", <span key="model" className="font-mono">{p.model}</span>] : null,
                      fallbacks.length > 0
                        ? ["fallbacks", <span key="fallbacks" className="font-mono">{fallbacks.join(" → ")}</span>]
                        : null,
                      p.task_type?.trim() ? ["task type", p.task_type.trim()] : null,
                      (p.max_cost_mc || 0) > 0 ? ["per-run cap", money(p.max_cost_mc)] : null,
                      (p.max_daily_mc || 0) > 0 ? ["daily cap", money(p.max_daily_mc)] : null,
                      p.owner_agent?.trim() ? ["owner", <span key="owner" className="font-mono">{p.owner_agent.trim()}</span>] : null,
                      p.parent_agent?.trim() ? ["parent", <span key="parent" className="font-mono">{p.parent_agent.trim()}</span>] : null,
                      p.memory_scope?.trim() ? ["memory scope", <span key="scope" className="font-mono">{p.memory_scope.trim()}</span>] : null,
                      p.workdir?.trim() ? ["workdir", <span key="workdir" className="font-mono">{p.workdir.trim()}</span>] : null,
                      toolAllowCount > 0 || toolDenyCount > 0
                        ? ["tools", [
                            toolAllowCount > 0 ? `${toolAllowCount} allow` : "",
                            toolDenyCount > 0 ? `${toolDenyCount} deny` : "",
                          ].filter(Boolean).join(" · ")]
                        : null,
                      configOverrideCount > 0 ? ["config overrides", String(configOverrideCount)] : null,
                      p.trust_ceiling?.trim() ? ["trust ceiling", p.trust_ceiling.trim()] : null,
                      p.retired && p.retired_reason?.trim() ? ["retired reason", p.retired_reason.trim()] : null,
                    ] as ([string, ReactNode] | null)[]).filter((pair): pair is [string, ReactNode] => pair !== null)}
                  />
                </div>
              </Disclosure>
            </div>

            <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/70 bg-panel/30 px-3 py-2">
              <span className="truncate font-mono text-xs text-muted">{p.id}</span>
              <span className="flex shrink-0 items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Identity page for ${p.slug}`}
                  title="Open the full identity page (everything about this agent)"
                  onClick={() => openAgent(p.slug)}
                >
                  <IdCard className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Activity for ${p.slug}`}
                  title="What this agent did (runs, consults, memory, messages)"
                  onClick={() => setActivityFor(activityFor === p.slug ? null : p.slug)}
                >
                  <Activity className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === p.slug || !!wakeIssue}
                  aria-label={`Wake ${p.slug}`}
                  title={wakeIssue || "Wake this agent now"}
                  onClick={() => wakeAgent(p.slug)}
                >
                  <Zap className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === `schedule:${p.slug}` || schedulePassport.frequentIds.length === 0}
                  aria-label={`Pause frequent schedules for ${p.slug}`}
                  title={schedulePassport.frequentIds.length > 0 ? `Pause ${schedulePassport.frequentIds.length} frequent schedule${schedulePassport.frequentIds.length === 1 ? "" : "s"}` : "No frequent schedules"}
                  onClick={() => pauseFrequentSchedules(p.slug, schedulePassport.frequentIds)}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === p.slug || !!repairIssue}
                  aria-label={`Repair ${p.slug}`}
                  title={repairIssue || "Request a governed doctor/repair run for this agent"}
                  onClick={() => repairAgent(p.slug)}
                >
                  <Wrench className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Edit ${p.slug}`}
                  onClick={() => setEditing(p)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                {!p.retired && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === p.slug}
                    aria-label={p.enabled ? `Pause ${p.slug}` : `Resume ${p.slug}`}
                    onClick={() => setAgentEnabled(p.slug, !p.enabled)}
                  >
                    {p.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </Button>
                )}
                {p.retired ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === p.slug}
                    aria-label={`Revive ${p.slug}`}
                    title="Revive from the graveyard"
                    onClick={() => revive(p.slug)}
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" />
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === p.slug}
                    aria-label={`Retire ${p.slug}`}
                    title="Retire to the graveyard"
                    onClick={() => retire(p.slug)}
                  >
                    <Archive className="h-3.5 w-3.5" />
                  </Button>
                )}
                {!p.system && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === p.slug}
                    aria-label={`Remove ${p.slug}`}
                    onClick={() => removeAgent(p.slug)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </span>
            </div>
            {activityFor === p.slug && (
              <div className="border-t border-border/70 p-3">
                <AgentActivityPanel slug={p.slug} initialOpenRun={activityFocus[p.slug]} initialTab={activityFocus[p.slug] ? "runs" : "activity"} />
              </div>
            )}
          </li>
          );
        })}
      </ul>
      {shownList.length > ROSTER_ROW_WINDOW && (
        <LoadMoreFooter
          hasMore={cardWin < shownList.length}
          loadingMore={false}
          onLoadMore={() => setCardWin((w) => w + ROSTER_ROW_WINDOW)}
          pageSize={Math.min(ROSTER_ROW_WINDOW, Math.max(1, shownList.length - cardWin))}
          label="agents"
        />
      )}
    </Page>
  );
}
