// The Roster row's data machine.
//
// WHY THIS EXISTS
//
// V2-3e-6a gives the Fleet section its Roster: the durable, named identities,
// as one table. The rules it draws with already live in `lib/roster*.ts` —
// V2-3e-4 moved them up — so what is left here is the reading, the nine writes
// and the busy state. The legacy page's copy of that carried two defects a
// second copy would have carried twice.
//
// V2-3e-6b adds the tenth and eleventh writes — create and edit — but NOT
// here: the shared form (`components/v2/fleet/roster-form.tsx`) owns the draft
// and the two endpoints, the way `skills-dialogs.tsx` owns `skill_import`. What
// this machine keeps is the SENTENCE and the re-read, so a create from the V2
// row and one from the legacy page say the same words.
//
// THE TWO DEFECTS
//
// **Three failed reads rendered "none of those".** The legacy reload read
// `/api/agents`, `/api/skills`, `/api/board` and `/api/schedules` through one
// `Promise.all`, with a `.catch(() => ({ …: [] }))` on the last three
// (`Roster.tsx:245-247`): a daemon that could not answer the board drew a
// roster with an empty inbox, and one that could not answer the schedules drew
// every identity with no schedule pressure — both indistinguishable from a
// roster that genuinely has none. Each read now carries its own failure, and
// the row says which one could not be answered.
//
// **A hung read froze the whole page.** Those three reads had no client-side
// cap at all, and the one signal they shared was aborted by the NEXT poll — so
// a read that never answered cancelled itself every eight seconds and the page
// never painted. Each read now carries its own timeout as well as the shared
// supersede signal, so a stuck endpoint becomes a named failure instead of a
// blank roster.
//
// THE CADENCES ARE THE LEGACY PAGE'S
//
// The roster every 8 s, an SSE patch folded into the profiles before the list
// is sorted, and a 1200 ms debounced reload on the events that change the
// catalogue. Nothing here is new behaviour; what is new is that a failed read
// says so.
import * as React from "react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { useUI } from "@/components/ui/feedback";
import type { AgentImpactResponse } from "@/app/api/types.generated";
import {
  agentEnableToast,
  agentRemoveToast,
  agentRetireToast,
  agentReviveToast,
  type AgentProfile,
} from "@/lib/agentshared";
import {
  applyAgentLivePatches,
  reduceAgentLivePatchMap,
  shouldReloadAgentCatalog,
  type AgentLivePatchMap,
} from "@/lib/agentlive";
import { sortAgentRoster } from "@/lib/rosterfilters";
import {
  agentSchedulePressurePassport,
  guardianQuietPolicyPayload,
  noisySystemGuardians,
} from "@/lib/rosterguardians";
import { rosterWaitingMailboxCounts } from "@/lib/rosterpassports";
import {
  agentImpactInput,
  agentRemovalDefaultCascade,
  type AgentRemovalPlanInput,
} from "@/lib/rosterremoval";

/** How often the whole roster read repeats. */
const POLL_MS = 8000;
/** How long an event that changes the catalogue waits before it reloads it. */
const DEBOUNCE_MS = 1200;
/**
 * `/api/agents` can drive up to O(11N) journal work behind one request, so it
 * keeps the legacy page's five-second cap. A tick that misses it is a soft "no
 * fresh data": the previous list stays on screen.
 */
const AGENTS_TIMEOUT_MS = 5000;
/**
 * The three catalogue reads had NO cap at all. Six seconds is under the poll
 * period, so a stuck endpoint fails and is named before the next tick supersedes
 * it — which is the difference between a failure the operator can read and a
 * page that never paints.
 */
const CATALOG_TIMEOUT_MS = 6000;

export function useRoster() {
  const ui = useUI();
  const { subscribe } = useEvents();

  const [profiles, setProfiles] = React.useState<AgentProfile[] | null>(null);
  /** The roster read's own failure — an empty list must never mean "failed". */
  const [profilesErr, setProfilesErr] = React.useState<string | null>(null);
  /** The per-agent private-skill counts read's own failure. */
  const [skillsErr, setSkillsErr] = React.useState<string | null>(null);
  /** The board read's own failure — the inbox counts come from it. */
  const [boardErr, setBoardErr] = React.useState<string | null>(null);
  /** The schedules read's own failure — the schedule pressure comes from it. */
  const [schedulesErr, setSchedulesErr] = React.useState<string | null>(null);
  const [skillCounts, setSkillCounts] = React.useState<Record<string, number>>({});
  const [mailboxCounts, setMailboxCounts] = React.useState<Record<string, number>>({});
  const [schedulePressure, setSchedulePressure] = React.useState<
    Record<string, ReturnType<typeof agentSchedulePressurePassport>>
  >({});
  const [livePatches, setLivePatches] = React.useState<AgentLivePatchMap>({});
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState<Record<string, boolean>>({});
  const [retiring, setRetiring] = React.useState<{
    slug: string;
    impact: Omit<AgentRemovalPlanInput, "cascade">;
  } | null>(null);
  const [removing, setRemoving] = React.useState<{ slug: string; input: AgentRemovalPlanInput } | null>(null);
  /** The impact read's own failure — the dialogs say what they could not see. */
  const [impactErr, setImpactErr] = React.useState<string | null>(null);

  // Per-reload AbortController: the next reload cancels the one in flight, so
  // an over-budget request cannot accumulate behind an 8-second poll.
  const reloadAbortRef = React.useRef<AbortController | null>(null);

  async function reload() {
    if (reloadAbortRef.current) {
      try {
        reloadAbortRef.current.abort();
      } catch {
        /* already aborted */
      }
    }
    const ac = new AbortController();
    reloadAbortRef.current = ac;
    setLoading(true);
    try {
      const [agents, skills, board, schedules] = await Promise.allSettled([
        getJSON("/api/agents", undefined, { signal: ac.signal, timeoutMs: AGENTS_TIMEOUT_MS }),
        getJSON("/api/skills", { signal: ac.signal, timeoutMs: CATALOG_TIMEOUT_MS }),
        getJSON("/api/board", undefined, { signal: ac.signal, timeoutMs: CATALOG_TIMEOUT_MS }),
        getJSON("/api/schedules", { signal: ac.signal, timeoutMs: CATALOG_TIMEOUT_MS }),
      ]);
      // A superseded tick has nothing to say: the newer one owns the state.
      if (reloadAbortRef.current !== ac) return;

      let nextProfiles: AgentProfile[] | null = null;
      if (agents.status === "fulfilled") {
        nextProfiles = agents.value.profiles || [];
        setProfiles(nextProfiles);
        setProfilesErr(null);
      } else {
        setProfilesErr((agents.reason as Error).message);
      }

      if (skills.status === "fulfilled") {
        const counts: Record<string, number> = {};
        for (const s of skills.value.skills || []) {
          if (s.agent) counts[s.agent] = (counts[s.agent] || 0) + 1;
        }
        setSkillCounts(counts);
        setSkillsErr(null);
      } else {
        setSkillsErr((skills.reason as Error).message);
      }

      // A read that failed leaves the number it fed ALONE and is named instead:
      // wiping the inbox count to zero would draw "no messages" for a daemon
      // that simply did not answer.
      if (board.status === "fulfilled") {
        setBoardErr(null);
        if (nextProfiles) {
          setMailboxCounts(
            rosterWaitingMailboxCounts(
              board.value.messages || [],
              nextProfiles.map((p) => p.slug),
            ),
          );
        }
      } else {
        setBoardErr((board.reason as Error).message);
      }

      if (schedules.status === "fulfilled") {
        setSchedulesErr(null);
        if (nextProfiles) {
          setSchedulePressure(
            Object.fromEntries(
              nextProfiles.map((p) => [p.slug, agentSchedulePressurePassport(p, schedules.value.schedules || [])]),
            ),
          );
        }
      } else {
        setSchedulesErr((schedules.reason as Error).message);
      }
    } finally {
      if (reloadAbortRef.current === ac) {
        reloadAbortRef.current = null;
        setLoading(false);
      }
    }
  }

  React.useEffect(() => {
    void reload();
    const id = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The event feed is the app's own; this surface folds the patches it can and
  // reloads when the event says the catalogue changed.
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe((ev) => {
      setLivePatches((prev) => reduceAgentLivePatchMap(prev, ev));
      if (!shouldReloadAgentCatalog(ev)) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => void reload(), DEBOUNCE_MS);
    });
    return () => {
      if (t) clearTimeout(t);
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]);

  // The census and the rows are built from the profiles the live patches
  // already touched, so an event is visible before the next read answers.
  const list = React.useMemo(
    () => sortAgentRoster(applyAgentLivePatches(profiles || [], livePatches)),
    [profiles, livePatches],
  );

  /** Whether this identity's action is in flight — per key, so two rows are two spinners. */
  function isBusy(key: string): boolean {
    return !!busy[key];
  }

  function mark(key: string, on: boolean) {
    setBusy((m) => {
      const next = { ...m };
      if (on) next[key] = true;
      else delete next[key];
      return next;
    });
  }

  /** Run one write under its key: the button it belongs to is disabled meanwhile. */
  async function act(key: string, run: () => Promise<void>) {
    if (isBusy(key)) return;
    mark(key, true);
    try {
      await run();
    } finally {
      mark(key, false);
    }
  }

  /** Retire an identity to the graveyard — recoverable. */
  function revive(slug: string) {
    return act(slug, async () => {
      try {
        const res = await postAction("/api/agents/revive", { ref: slug });
        ui.toast(agentReviveToast(slug, res), "success");
        await reload();
      } catch (e) {
        ui.toast((e as Error).message, "error");
      }
    });
  }

  /** Pause or resume an identity's automatic wakes. */
  function setEnabled(slug: string, enabled: boolean) {
    return act(slug, async () => {
      try {
        const res = await postAction("/api/agents/enable", { ref: slug, enabled: enabled ? "true" : "false" });
        ui.toast(agentEnableToast(slug, enabled, res), "success");
        await reload();
      } catch (e) {
        ui.toast((e as Error).message, "error");
      }
    });
  }

  /** Wake an identity now. */
  function wake(slug: string) {
    return act(slug, async () => {
      try {
        await postJSON("/api/agents/wake", { ref: slug, reason: "manual operator wake" });
        ui.toast(`${slug} wake queued`, "success");
        await reload();
      } catch (e) {
        ui.toast((e as Error).message, "error");
      }
    });
  }

  /** Ask the daemon for a governed doctor/repair run. */
  function repair(slug: string) {
    return act(slug, async () => {
      try {
        // The reason is the legacy page's wording, kept so the daemon's journal
        // carries ONE sentence for one operator action from either shell.
        const res = await postJSON("/api/agents/repair", {
          ref: slug,
          reason: `operator requested repair from ${slug} roster card`,
        });
        ui.toast(
          res?.correlation_id ? `${slug} repair accepted (${res.correlation_id})` : `${slug} repair accepted`,
          "success",
        );
        await reload();
      } catch (e) {
        ui.toast((e as Error).message, "error");
      }
    });
  }

  /** Quiet every noisy system guardian and pause the frequent schedules behind them. */
  function quietGuardians() {
    return act("guardians", async () => {
      const targets = noisySystemGuardians(list);
      const activeGuardians = list.filter((profile) => profile.system && !profile.retired);
      const frequentScheduleIds = Array.from(
        new Set(activeGuardians.flatMap((profile) => schedulePressure[profile.slug]?.frequentIds || [])),
      );
      if (targets.length === 0 && frequentScheduleIds.length === 0) return;
      try {
        // Two kinds of work: quiet the guardian, pause its frequent schedules.
        // The answers differ, so the batch is a list of promises, not a
        // concatenation of two lists of different shapes.
        const jobs: Promise<unknown>[] = [
          ...targets.map((profile) => postJSON("/api/agents/capabilities", guardianQuietPolicyPayload(profile))),
          ...frequentScheduleIds.map((id) => postAction("/api/schedule/enable", { id, enabled: "false" })),
        ];
        await Promise.all(jobs);
        ui.toast(
          `${targets.length} system guardian${targets.length === 1 ? "" : "s"} quieted${
            frequentScheduleIds.length > 0
              ? `; ${frequentScheduleIds.length} frequent schedule${frequentScheduleIds.length === 1 ? "" : "s"} paused`
              : ""
          }`,
          "success",
        );
        await reload();
      } catch (e) {
        ui.toast((e as Error).message, "error");
      }
    });
  }

  /** Stop an identity's frequent schedules from waking it automatically. */
  async function pauseFrequentSchedules(slug: string, scheduleIds: string[]) {
    const ids = Array.from(new Set(scheduleIds.filter(Boolean)));
    if (ids.length === 0) return;
    const ok = await ui.confirm({
      title: `Pause frequent schedules for ${slug}?`,
      message: `${ids.length} schedule${ids.length === 1 ? "" : "s"} will stop waking this agent automatically. Manual wake, mailbox wake, and delegation remain available.`,
      confirmLabel: "Pause schedules",
      danger: false,
    });
    if (!ok) return;
    await act(`schedule:${slug}`, async () => {
      try {
        await Promise.all(ids.map((id) => postAction("/api/schedule/enable", { id, enabled: "false" })));
        ui.toast(`${ids.length} frequent schedule${ids.length === 1 ? "" : "s"} paused for ${slug}`, "success");
        await reload();
      } catch (e) {
        ui.toast((e as Error).message, "error");
      }
    });
  }

  /** Read what this identity is bound to, then open the retirement confirmation. */
  async function openRetire(slug: string) {
    let impact: Partial<AgentImpactResponse> = {};
    let err: string | null = null;
    try {
      impact = await getJSON("/api/agents/impact", { ref: slug });
    } catch (e) {
      err = (e as Error).message;
    }
    setImpactErr(err);
    setRetiring({ slug, impact: agentImpactInput(impact) });
  }

  /** Read what this identity is bound to, then open the removal confirmation. */
  async function openRemove(slug: string) {
    let impact: Partial<AgentImpactResponse> = {};
    let err: string | null = null;
    try {
      impact = await getJSON("/api/agents/impact", { ref: slug });
    } catch (e) {
      err = (e as Error).message;
    }
    const input = agentImpactInput(impact);
    setImpactErr(err);
    setRemoving({ slug, input: { ...input, cascade: agentRemovalDefaultCascade(input) } });
  }

  /**
   * Retire, with the operator's reason. The dialog stays open until the write
   * has ANSWERED — the legacy page closed it first, so a failed retirement left
   * the operator looking at a roster that still had the identity with no way to
   * see why.
   */
  function confirmRetire(reason: string) {
    const target = retiring;
    if (!target) return;
    return act(target.slug, async () => {
      try {
        const res = await postAction(
          "/api/agents/retire",
          reason ? { ref: target.slug, reason } : { ref: target.slug },
        );
        ui.toast(agentRetireToast(target.slug, res), "success");
        setRetiring(null);
        await reload();
      } catch (e) {
        ui.toast((e as Error).message, "error");
      }
    });
  }

  /** Remove, with the cascade the dialog built. */
  function confirmRemove(cascade: AgentRemovalPlanInput["cascade"]) {
    const target = removing;
    if (!target) return;
    return act(target.slug, async () => {
      try {
        const res = await postJSON("/api/agents/remove", { ref: target.slug, cascade });
        ui.toast(agentRemoveToast(target.slug, res), res.removed ? "success" : "info");
        setRemoving(null);
        await reload();
      } catch (e) {
        ui.toast((e as Error).message, "error");
      }
    });
  }

  /**
   * A create/edit write ANSWERED. The shared form makes the write itself — it
   * owns the draft and the two endpoints — so what is left here is the
   * sentence and the re-read, in the same words the legacy page used.
   */
  function saved(slug: string, created: boolean) {
    ui.toast(created ? `agent ${slug} created` : `agent ${slug} updated`, "success");
    return reload();
  }

  /** A create/edit write FAILED, or the form refused the draft before writing. */
  function failed(message: string) {
    ui.toast(message, "error");
  }

  return {
    /** The roster, sorted, with the live patches already folded in. */
    list,
    /** Whether the first read has answered — an unanswered roster is not an empty one. */
    loaded: profiles !== null,
    profilesErr,
    /** One entry per catalogue read, so the row can say which one is missing. */
    readErrors: { skills: skillsErr, board: boardErr, schedules: schedulesErr },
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
    closeRetire: () => setRetiring(null),
    closeRemove: () => setRemoving(null),
    confirmRetire,
    confirmRemove,
    saved,
    failed,
  };
}
