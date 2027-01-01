// The AgentDetail shell's data — the fifteen reads, the live nudge, every
// derivation the six tabs and the glance layer are drawn from, and the writes
// the header's action rail performs.
//
// WHY THIS EXISTS
//
// V2-3e-7a moved the surface's RULES up into `lib/agentdetail*.ts`; V2-3e-7b
// moves the SHELL — and the shell is not only the header and the tab strip: it
// is the component that owns the reads. Every one of the six panels is drawn
// from this data, and the tab badges (`tabCount`) are folded from it, so a
// split where each panel read its own feed would not be a shell and six panels
// — it would be six shells that disagree about the counts.
//
// R2 (`src/boundaries.test.ts`): `components/` may not import `features/`, so
// the shell cannot reach `features/agents/components/Roster` for the toasts or
// the guardian payload, nor `agentdetail/*` for the panels. The rules it needs
// already live in `lib/agentshared.ts` and `lib/rosterguardians.ts`; the panels
// arrive as a slot the caller fills (`renderPanel` in `agent-detail.tsx`).
//
// WHAT DID NOT CHANGE
//
// The endpoints, the wire shapes, the payloads and the refusals are the ones
// the legacy surface wrote: one failing endpoint still never blanks the rest
// (`Promise.allSettled`), and a write still bumps the reads and tells the
// caller.
import { useEffect, useMemo, useState } from "react";
import { getJSON, postAction, postJSON, type NativeWritePath, type WritePath } from "@/app/api";
import { useEvents } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import { useUI, type ConfirmOptions } from "@/components/feedback";
import { useAgents } from "@/components/v2/observe/people";
import {
  agentEnableToast,
  agentRetireToast,
  agentReviveToast,
  type AgentProfile,
} from "@/lib/agentshared";
import {
  agentSchedulePressurePassport,
  guardianQuietPolicyPayload,
} from "@/lib/rosterguardians";
import { agentManagedSubagent, summarizeWakeAccess } from "@/lib/agentdetailcapability";
import { agentBoardMessages, operatorWakeIssue } from "@/lib/agentdetailcomms";
import {
  agentCorrelations,
  agentRunTrend,
  escalationOperationalTasks,
  filterAgentMemory,
  filterAgentSkills,
  filterByCorrelation,
  healthSnapshot,
  lastFailure,
  summarizeAgent,
  summarizeAgentRuntimeStatus,
  summarizeAutoRepair,
  summarizeConfigOverrides,
  summarizeEscalations,
  type AgentEscalation,
  type AgentRepairStatus,
  type MemoryRecord,
  type ProviderRoutingRow,
  type ReaperReport,
  type RunLite,
  type SkillLite,
} from "@/lib/agentdetail";
import {
  editableAgentProfile,
  type AgentPermissionsSnapshot,
  type ApprovalDecision,
  type BoardMessage,
  type DetailTab,
  type PolicyDecision,
  type PolicyStats,
  type RoutingInfo,
  type ToolCatalogRow,
  type ToolInvocation,
} from "@/lib/agentdetailshared";
import { scheduleAgentSlug, type ApiOrder, type ApiSchedule } from "@/lib/fleet";
import { chainName, isChainRef } from "@/lib/chains";

/**
 * Everything the shell reads, derives and writes for one agent.
 *
 * The panels do not read their own feeds: they are handed this, so a count on
 * a tab badge and the list under the tab can never be two different answers.
 */
export function useAgentDetail({
  slug,
  profile,
  runs,
  orders,
  schedules = [],
  onChanged,
}: {
  slug: string;
  profile: AgentProfile;
  runs: RunLite[];
  orders: ApiOrder[];
  /** Schedules that may run as this agent — the Triggers "upcoming fires" forecast. */
  schedules?: ApiSchedule[];
  onChanged?: () => void;
}) {
  const ui = useUI();
  const { subscribe } = useEvents();
  const [tab, setTab] = useState<DetailTab>("overview");
  const [bump, setBump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [taskBusy, setTaskBusy] = useState<string | null>(null);
  const [activityFocusRun, setActivityFocusRun] = useState<string | undefined>();

  // Aux data fetched best-effort on mount / agent change / live nudge. One
  // failing endpoint never blanks the rest (Promise.allSettled).
  const [memory, setMemory] = useState<MemoryRecord[] | null>(null);
  const [skills, setSkills] = useState<SkillLite[] | null>(null);
  const [policy, setPolicy] = useState<PolicyDecision[] | null>(null);
  const [tools, setTools] = useState<ToolInvocation[] | null>(null);
  const [approvals, setApprovals] = useState<ApprovalDecision[] | null>(null);
  const [posture, setPosture] = useState<PolicyStats | null>(null);
  const [askPolicy, setAskPolicy] = useState<string | null>(null);
  const [edictLevels, setEdictLevels] = useState<Record<string, string>>({});
  const [toolCatalog, setToolCatalog] = useState<ToolCatalogRow[] | null>(null);
  const [agentPermissions, setAgentPermissions] = useState<AgentPermissionsSnapshot | null>(null);
  const [board, setBoard] = useState<BoardMessage[] | null>(null);
  const [routing, setRouting] = useState<RoutingInfo | null>(null);
  const [provLog, setProvLog] = useState<ProviderRoutingRow[] | null>(null);
  const [reaper, setReaper] = useState<ReaperReport | null>(null);
  const [repairStatus, setRepairStatus] = useState<AgentRepairStatus | null>(null);
  const [escalations, setEscalations] = useState<AgentEscalation[] | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.allSettled([
      getJSON("/api/memory", { limit: "200" }),
      getJSON("/api/skills"),
      getJSON("/api/policy_log", {
        limit: "200",
      }),
      getJSON("/api/tool_log", {
        limit: "200",
      }),
      getJSON("/api/approvals_log", {
        limit: "200",
      }),
      getJSON("/api/policy"),
      getJSON("/api/edict_show"),
      getJSON("/api/tools_catalog"),
      getJSON("/api/agents/permissions", { ref: slug }),
      getJSON("/api/board", { limit: "200" }),
      getJSON("/api/routing"),
      getJSON("/api/provider_log", {
        limit: "200",
      }),
      getJSON("/api/reaper/scan"),
      getJSON("/api/agents/repair_status", {
        ref: slug,
        limit: "12",
      }),
      getJSON("/api/agents/escalations", {
        ref: slug,
        limit: "12",
      }),
    ]).then((res) => {
      if (!alive) return;
      const [m, sk, pl, tl, al, po, ed, tc, ap, bd, rt, pv, rp, rs, es] = res;
      setMemory(m.status === "fulfilled" ? m.value.records || [] : []);
      setSkills(sk.status === "fulfilled" ? sk.value.skills || [] : []);
      setPolicy(pl.status === "fulfilled" ? pl.value.decisions || [] : []);
      setTools(tl.status === "fulfilled" ? tl.value.invocations || [] : []);
      setApprovals(al.status === "fulfilled" ? al.value.approvals || [] : []);
      setPosture(po.status === "fulfilled" ? po.value : null);
      setAskPolicy(
        ed.status === "fulfilled" ? (ed.value.ask_policy ?? null) : null,
      );
      setEdictLevels(ed.status === "fulfilled" ? ed.value.levels || {} : {});
      setToolCatalog(tc.status === "fulfilled" ? tc.value.tools || [] : []);
      setAgentPermissions(ap.status === "fulfilled" ? ap.value : null);
      setBoard(bd.status === "fulfilled" ? bd.value.messages || [] : []);
      setRouting(rt.status === "fulfilled" ? rt.value : null);
      setProvLog(pv.status === "fulfilled" ? pv.value.events || [] : []);
      setReaper(rp.status === "fulfilled" ? rp.value : null);
      setRepairStatus(rs.status === "fulfilled" ? rs.value : null);
      setEscalations(
        es.status === "fulfilled" ? es.value.escalations || [] : [],
      );
    });
    return () => {
      alive = false;
    };
  }, [slug, bump]);

  // Live: refetch aux on any event attributable to this agent (debounced).
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe((e) => {
      const autoRepairForAgent =
        e.subject === "doctor.auto_repair" &&
        (e.payload?.agent === slug || e.payload?.target_agent === slug);
      if (e.actor !== slug && !autoRepairForAgent) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => setBump((b) => b + 1), 1500);
    });
    return () => {
      if (t) clearTimeout(t);
      off();
    };
  }, [slug, subscribe]);

  useCaughtUp(() => setBump((b) => b + 1));

  const corrs = useMemo(() => agentCorrelations(runs, slug), [runs, slug]);
  const myMemory = useMemo(
    () =>
      memory ? filterAgentMemory(memory, slug, profile.memory_scope) : null,
    [memory, slug, profile.memory_scope],
  );
  const mySkills = useMemo(
    () => (skills ? filterAgentSkills(skills, slug) : null),
    [skills, slug],
  );
  const myDenials = useMemo(
    () =>
      policy
        ? filterByCorrelation(policy, corrs, slug).filter(
            (d) => d.allow === false,
          )
        : null,
    [policy, corrs, slug],
  );
  const myToolErrors = useMemo(
    () =>
      tools
        ? filterByCorrelation(tools, corrs, slug).filter((t) => t.error)
        : null,
    [tools, corrs, slug],
  );
  const myApprovals = useMemo(
    () => (approvals ? filterByCorrelation(approvals, corrs, slug) : null),
    [approvals, corrs, slug],
  );
  const myOrders = useMemo(
    () => orders.filter((o) => o.agent === slug),
    [orders, slug],
  );
  const mySchedules = useMemo(
    () =>
      schedules.filter(
        (s) =>
          ((s.agent || "") === slug || scheduleAgentSlug(s.intent) === slug),
      ),
    [schedules, slug],
  );
  const summary = useMemo(() => summarizeAgent(runs, slug), [runs, slug]);
  const fail = useMemo(() => lastFailure(runs, slug), [runs, slug]);
  const { name: nameOf } = useAgents();
  const health = useMemo(
    () => healthSnapshot(slug, profile.retired, reaper),
    [slug, profile.retired, reaper],
  );
  const overrides = useMemo(
    () => summarizeConfigOverrides(profile.config_overrides),
    [profile.config_overrides],
  );
  const repair = useMemo(
    () => summarizeAutoRepair(repairStatus, nameOf),
    [repairStatus, nameOf],
  );
  const runtimeStatus = useMemo(
    () => summarizeAgentRuntimeStatus(profile.status),
    [profile.status],
  );
  const escalation = useMemo(
    () => summarizeEscalations(escalations),
    [escalations],
  );
  const escalationTasks = useMemo(
    () => escalationOperationalTasks(escalations),
    [escalations],
  );
  const activeEscalationTasks = useMemo(
    () => escalationTasks.filter((task) => task.status !== "done"),
    [escalationTasks],
  );
  const wakeIssue = operatorWakeIssue(profile);
  // Comms: board messages this agent sent, received, or broadcast.
  const myComms = useMemo(
    () => (board ? agentBoardMessages(board, slug) : null),
    [board, slug],
  );
  // Model: routing/fallback events are daemon-wide, so surface the ones relevant
  // to THIS agent — its primary model or its task type (best-effort, since the
  // events carry no per-agent correlation).
  const myProvLog = useMemo(() => {
    if (!provLog) return null;
    const mdl = profile.model;
    const tt = profile.task_type;
    const rel = provLog.filter(
      (r) =>
        (mdl &&
          (r.primary === mdl ||
            r.failed === mdl ||
            r.next === mdl ||
            (r.chain || "").split(",").includes(mdl))) ||
        (tt && r.task_type === tt),
    );
    // If nothing is attributable but routing is happening, still show the latest
    // few fallbacks so "is my model failing over" is answerable.
    return rel.length > 0 ? rel : provLog.filter((r) => r.kind === "fallback");
  }, [provLog, profile.model, profile.task_type]);
  const repairTaskChain = useMemo(
    () => (profile.task_type ? routing?.chains?.[profile.task_type] : undefined),
    [routing, profile.task_type],
  );
  const runTrend = useMemo(() => agentRunTrend(runs, slug), [runs, slug]);
  // Today's spend for this agent (client-side fold over its runs started today).
  const todaySpentMc = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const todayMs = d.getTime();
    return runs
      .filter((r) => r.agent === slug && (r.started_unix_ms || 0) >= todayMs)
      .reduce((s, r) => s + (r.spent_mc || 0), 0);
  }, [runs, slug]);
  const schedulePassport = useMemo(
    () => agentSchedulePressurePassport(profile, mySchedules),
    [profile, mySchedules],
  );
  const wakeAccess = agentPermissions?.wake_access;
  const wakePolicy = useMemo(
    () => summarizeWakeAccess(profile, wakeAccess, nameOf),
    [profile, wakeAccess, nameOf],
  );
  const wakeOwner =
    wakeAccess?.manager ||
    (agentManagedSubagent(profile)
      ? profile.parent_agent || profile.owner_agent || ""
      : "");

  /** A write happened: re-read this agent's feeds and tell the caller. */
  function refreshed() {
    setBump((b) => b + 1);
    onChanged?.();
  }

  async function mutateTask(id: string, op: "update" | "remove", status?: string) {
    if (!id) return;
    const key = `${op}:${id}:${status || ""}`;
    setTaskBusy(key);
    try {
      await postJSON("/api/agents/task", {
        ref: slug,
        op,
        id,
        ...(status ? { status } : {}),
      });
      ui.toast(op === "remove" ? "Task removed" : `Task marked ${status}`, "success");
      onChanged?.();
      setBump((b) => b + 1);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setTaskBusy(null);
    }
  }

  async function addTask(title: string, scope: "cycle" | "total") {
    const clean = title.trim();
    if (!clean) return;
    const key = `add:${scope}`;
    setTaskBusy(key);
    try {
      await postJSON("/api/agents/task", {
        ref: slug,
        op: "add",
        title: clean,
        scope,
        status: "todo",
      });
      ui.toast("Task added", "success");
      onChanged?.();
      setBump((b) => b + 1);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setTaskBusy(null);
    }
  }

  async function action(
    path: WritePath | NativeWritePath,
    params: Record<string, string>,
    success: string,
    opts?: { confirm?: ConfirmOptions },
  ) {
    if (opts?.confirm && !(await ui.confirm(opts.confirm))) return;
    setBusy(true);
    try {
      await postAction(path, params);
      ui.toast(success, "success");
      setBump((b) => b + 1);
      onChanged?.();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function createMailboxWake(kind: "dm" | "help" | "broadcast", subject: string) {
    setBusy(true);
    const name =
      kind === "dm"
        ? `${slug} mailbox`
        : kind === "help"
          ? `${slug} help queue`
          : `${slug} broadcast inbox`;
    const plan =
      kind === "help"
        ? "Read the triggering help request by id from the trigger payload, resolve or route it, reply with the outcome, then stop."
        : kind === "broadcast"
          ? "Read the triggering broadcast board message by id from the trigger payload, decide whether action is needed, reply or ack as appropriate, then stop."
          : "Read the triggering board message by id from the trigger payload, handle the request, reply if a reply is needed, then ack the message.";
    try {
      await postJSON("/api/standing/add", {
        order: {
          name,
          agent: slug,
          triggers: [{ type: "event", subject }],
          plan,
          initiative: { mode: "reactive" },
        },
      });
      ui.toast(`${name} armed`, "success");
      onChanged?.();
      setBump((b) => b + 1);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function wakeAgentNow() {
    setBusy(true);
    try {
      const res = await postJSON("/api/agents/wake", {
        ref: slug,
        reason: "manual operator wake",
      });
      ui.toast(`${slug} wake queued`, "success");
      if (res.correlation_id) {
        setActivityFocusRun(res.correlation_id);
        setTab("activity");
      }
      setBump((b) => b + 1);
      onChanged?.();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveModel(modelId: string) {
    setBusy(true);
    try {
      await postJSON("/api/agents/edit", {
        ref: slug,
        profile: editableAgentProfile(profile, {
          model: modelId,
          // A named chain is SELF-CONTAINED: the governor expands `@name` to
          // the chain's models and ignores per-agent fallbacks, so they are
          // cleared rather than left behind to be read as a route that no
          // longer applies. The rule lived in the Model panel's own editor
          // until V2-3e-7c; the panel is read-only now, so this is the ONE
          // place the surface writes a model.
          fallbacks: isChainRef(modelId) ? [] : profile.fallbacks || [],
        }),
      });
      ui.toast(
        isChainRef(modelId)
          ? `${slug} model set to chain @${chainName(modelId)}`
          : modelId
            ? `${slug} model set to ${modelId}`
            : `${slug} model reset to the daemon default`,
        "success",
      );
      onChanged?.();
      setBump((b) => b + 1);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveExecProfile(value: string) {
    setBusy(true);
    try {
      await postJSON("/api/agents/edit", {
        ref: slug,
        profile: editableAgentProfile(profile, { execution_profile: value }),
      });
      ui.toast(value ? `${slug} runs on "${value}" isolation` : `${slug} isolation cleared`, "success");
      onChanged?.();
      setBump((b) => b + 1);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function pauseFrequentSchedules(scheduleIds: string[]) {
    const ids = Array.from(new Set(scheduleIds.filter(Boolean)));
    if (ids.length === 0) return;
    if (!(await ui.confirm({
      title: `Pause frequent schedules for ${slug}?`,
      message: `${ids.length} schedule${ids.length === 1 ? "" : "s"} will stop waking this agent automatically. Manual wake, mailbox wake, and delegation remain available.`,
      confirmLabel: "Pause schedules",
    }))) return;
    setBusy(true);
    try {
      await Promise.all(ids.map((id) => postAction("/api/schedule/enable", { id, enabled: "false" })));
      ui.toast(`${ids.length} frequent schedule${ids.length === 1 ? "" : "s"} paused for ${slug}`, "success");
      setBump((b) => b + 1);
      onChanged?.();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function quietSystemGuardian() {
    if (!profile.system && profile.kind !== "system") return;
    setBusy(true);
    try {
      await postJSON("/api/agents/capabilities", guardianQuietPolicyPayload({ ...profile, system: true }));
      ui.toast(`${slug} quiet guardian policy applied`, "success");
      onChanged?.();
      setBump((b) => b + 1);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function setAgentEnabled(enabled: boolean) {
    setBusy(true);
    try {
      const res = await postAction("/api/agents/enable", {
        ref: slug,
        enabled: enabled ? "true" : "false",
      });
      ui.toast(agentEnableToast(slug, enabled, res), "success");
      setBump((b) => b + 1);
      onChanged?.();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function setAgentRetired(retired: boolean) {
    setBusy(true);
    try {
      const path = retired ? "/api/agents/retire" : "/api/agents/revive";
      const res = await postAction(path, {
        ref: slug,
        ...(retired ? { reason: "operator retired from agent identity header" } : {}),
      });
      ui.toast(retired ? agentRetireToast(slug, res) : agentReviveToast(slug, res), "success");
      setBump((b) => b + 1);
      onChanged?.();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return {
    // The selection the strip draws.
    tab,
    setTab,
    activityFocusRun,
    setActivityFocusRun,
    // The two busy channels the header and the task board share.
    busy,
    taskBusy,
    // What the reads said, already folded to this agent.
    myMemory,
    mySkills,
    myDenials,
    myToolErrors,
    myApprovals,
    myOrders,
    mySchedules,
    myComms,
    myProvLog,
    escalations,
    posture,
    askPolicy,
    edictLevels,
    toolCatalog,
    agentPermissions,
    routing,
    wakeAccess,
    wakePolicy,
    wakeOwner,
    wakeIssue,
    repairTaskChain,
    // What the runs and the profile say.
    summary,
    fail,
    nameOf,
    health,
    overrides,
    repair,
    repairStatus,
    runtimeStatus,
    escalation,
    activeEscalationTasks,
    runTrend,
    todaySpentMc,
    schedulePassport,
    // The writes.
    refreshed,
    mutateTask,
    addTask,
    action,
    createMailboxWake,
    wakeAgentNow,
    saveModel,
    saveExecProfile,
    pauseFrequentSchedules,
    quietSystemGuardian,
    setAgentEnabled,
    setAgentRetired,
  };
}

/** What the hook hands the shell — and, through it, the six panels. */
export type AgentDetailData = ReturnType<typeof useAgentDetail>;
