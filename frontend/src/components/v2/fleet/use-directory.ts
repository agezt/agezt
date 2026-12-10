// The Directory's data machine.
//
// WHY THIS EXISTS
//
// V2-3e-5 gives the Fleet section its Directory: every agent and automation the
// operator owns, as one table. The rules it draws with live in `lib/fleet.ts` —
// V2-3e-4 moved the roster rules up, and this slice moved the four passports,
// the wake-state descriptor and the three label tables. What is left is the
// reading, the two writes and the busy state, and the legacy page's copy of
// that carried two defects a second copy would have carried twice.
//
// THE TWO DEFECTS
//
// **A failed catalogue read rendered "none of those".** The legacy page read the
// four catalogue endpoints through one `Promise.allSettled` and assigned only
// the fulfilled ones (`Agents.tsx:271-281`), so a daemon that could not answer
// `/api/workflows` drew a fleet with no workflows in it — indistinguishable from
// a fleet that has none, which is the one thing a census may not guess. Each
// read now carries its own failure, and the row says which one could not be
// answered.
//
// **A failed roster read rendered "No agents yet".** `useAgentsPager` returns an
// `error`, and the legacy page never destructured it (`Agents.tsx:239-246`): a
// failing `/api/agents` drew an empty census instead of an error. This machine
// surfaces it.
//
// THE CADENCES ARE THE LEGACY PAGE'S
//
// Runs every 6 s, the catalogue and the roster every 30 s, an SSE patch folded
// into the profiles before the census is built, and a 1200 ms debounced
// catalogue reload on the events that change it. Nothing here is new behaviour;
// what is new is that a failed read says so.
import * as React from "react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { useAgentsPager } from "@/app/cursor-pager";
import { useUI } from "@/components/ui/feedback";
import {
  FLEET_ROSTER_PAGE_SIZE,
  FLEET_RUN_LIMIT,
  buildFleet,
  fleetEntityCanAct,
  type ApiOrder,
  type ApiProfile,
  type ApiPulse,
  type ApiSchedule,
  type ApiWorkflow,
  type FleetEntity,
  type FleetRun,
} from "@/lib/fleet";
import {
  applyAgentLivePatches,
  reduceAgentLivePatchMap,
  shouldReloadAgentCatalog,
  type AgentLivePatchMap,
} from "@/lib/agentlive";

/** How often the runs read repeats. The census needs "is it running now". */
const RUNS_POLL_MS = 6000;
/** How often the catalogue and the roster page repeat. */
const CATALOG_POLL_MS = 30000;
/** How long an event that changes the catalogue waits before it reloads it. */
const CATALOG_DEBOUNCE_MS = 1200;

export function useFleetDirectory() {
  const ui = useUI();
  const { events, subscribe } = useEvents();

  const [runs, setRuns] = React.useState<FleetRun[] | null>(null);
  /** The runs read's own failure. */
  const [runsErr, setRunsErr] = React.useState<string | null>(null);
  const [orders, setOrders] = React.useState<ApiOrder[]>([]);
  /** The standing-orders read's own failure — an empty list must never mean "failed". */
  const [ordersErr, setOrdersErr] = React.useState<string | null>(null);
  const [schedules, setSchedules] = React.useState<ApiSchedule[]>([]);
  const [schedulesErr, setSchedulesErr] = React.useState<string | null>(null);
  const [workflows, setWorkflows] = React.useState<ApiWorkflow[]>([]);
  const [workflowsErr, setWorkflowsErr] = React.useState<string | null>(null);
  const [pulse, setPulse] = React.useState<ApiPulse | undefined>(undefined);
  const [pulseErr, setPulseErr] = React.useState<string | null>(null);
  const [catalogLoaded, setCatalogLoaded] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [livePatches, setLivePatches] = React.useState<AgentLivePatchMap>({});
  const [busy, setBusy] = React.useState<Record<string, boolean>>({});

  // The roster pages server-side on the daemon's (CreatedMS, slug) cursor: the
  // first page arrives with the view and the footer pulls the next one.
  const pager = useAgentsPager(FLEET_ROSTER_PAGE_SIZE);
  const profiles = pager.paged as unknown as ApiProfile[];

  async function reloadRuns() {
    setLoading(true);
    try {
      const d = await getJSON("/api/runs", { limit: String(FLEET_RUN_LIMIT) });
      setRuns(d.runs || []);
      setRunsErr(null);
    } catch (e) {
      setRunsErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // One endpoint failing must not blank the rest of the census — but it must
  // SAY so. That is the whole difference from the legacy page's silent
  // `allSettled`: the census is drawn from what answered, and every read that
  // did not answer is named.
  async function reloadCatalog() {
    const [o, s, w, p] = await Promise.allSettled([
      getJSON("/api/standing"),
      getJSON("/api/schedules"),
      getJSON("/api/workflows"),
      getJSON("/api/pulse"),
    ]);
    if (o.status === "fulfilled") {
      setOrders(o.value.orders || []);
      setOrdersErr(null);
    } else {
      setOrdersErr((o.reason as Error).message);
    }
    if (s.status === "fulfilled") {
      setSchedules(s.value.schedules || []);
      setSchedulesErr(null);
    } else {
      setSchedulesErr((s.reason as Error).message);
    }
    if (w.status === "fulfilled") {
      setWorkflows(w.value.workflows || []);
      setWorkflowsErr(null);
    } else {
      setWorkflowsErr((w.reason as Error).message);
    }
    if (p.status === "fulfilled") {
      setPulse(p.value ?? undefined);
      setPulseErr(null);
    } else {
      setPulseErr((p.reason as Error).message);
    }
    setCatalogLoaded(true);
  }

  function reloadAll() {
    void reloadRuns();
    void reloadCatalog();
    pager.reload();
  }

  React.useEffect(() => {
    void reloadRuns();
    void reloadCatalog();
    const runsId = setInterval(() => void reloadRuns(), RUNS_POLL_MS);
    const catalogId = setInterval(() => {
      void reloadCatalog();
      pager.reload();
    }, CATALOG_POLL_MS);
    return () => {
      clearInterval(runsId);
      clearInterval(catalogId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The event feed is the app's own; this surface folds the patches it can and
  // reloads the catalogue when the event says the catalogue changed.
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe((ev) => {
      setLivePatches((prev) => reduceAgentLivePatchMap(prev, ev));
      if (!shouldReloadAgentCatalog(ev)) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        void reloadCatalog();
        pager.reload();
      }, CATALOG_DEBOUNCE_MS);
    });
    return () => {
      if (t) clearTimeout(t);
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]);

  // A run lifecycle event changes what "running" means, so the runs read goes
  // again at once rather than waiting for its poll.
  const head = events[0]?.kind;
  React.useEffect(() => {
    if (head === "task.completed" || head === "task.failed" || head === "subagent.spawned" || head === "task.received")
      void reloadRuns();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [head, events[0]?.id]);

  // The census is built from the profiles the live patches already touched, so
  // an event is visible before the next read answers.
  const liveProfiles = React.useMemo(() => applyAgentLivePatches(profiles, livePatches), [profiles, livePatches]);
  const fleet = React.useMemo(
    () => buildFleet(liveProfiles, orders, schedules, workflows, runs || [], pulse),
    [liveProfiles, orders, schedules, workflows, runs, pulse],
  );

  /** Whether this entity's action is in flight — per entity key, so two rows are two spinners. */
  function isBusy(key: string): boolean {
    return !!busy[key];
  }

  async function act(e: FleetEntity, run: () => Promise<unknown>, okMsg: string) {
    if (!fleetEntityCanAct(e) || isBusy(e.key)) return;
    setBusy((m) => ({ ...m, [e.key]: true }));
    try {
      await run();
      ui.toast(okMsg, "success");
      reloadAll();
    } catch (err) {
      ui.toast((err as Error).message, "error");
    } finally {
      setBusy((m) => {
        const next = { ...m };
        delete next[e.key];
        return next;
      });
    }
  }

  /** Wake a roster identity now. */
  function wake(e: FleetEntity) {
    return act(
      e,
      () => postJSON("/api/agents/wake", { ref: e.slug, reason: "manual operator wake" }),
      `${e.name} wake queued`,
    );
  }

  /** Pause or resume a roster identity's automatic wakes. */
  function setEnabled(e: FleetEntity, next: boolean) {
    return act(
      e,
      () => postAction("/api/agents/enable", { ref: e.slug, enabled: next ? "true" : "false" }),
      `${e.name} ${next ? "resumed" : "paused"}`,
    );
  }

  return {
    fleet,
    /** The roster read's own failure — the legacy page dropped it. */
    profilesErr: pager.error,
    runsErr,
    /** One entry per catalogue read, so a census can say which one is missing. */
    catalogErrors: { standing: ordersErr, schedules: schedulesErr, workflows: workflowsErr, pulse: pulseErr },
    catalogLoaded,
    loading,
    isBusy,
    wake,
    setEnabled,
    loadMore: pager.loadMore,
    loadingMore: pager.loadingMore,
    moreError: pager.moreError,
    hasMore: pager.hasMore,
    reload: reloadAll,
  };
}
