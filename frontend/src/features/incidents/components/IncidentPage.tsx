// One repair: what went wrong with an agent, who tried what, and what you can do now.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { useEvents, type AgentEvent } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import { clip } from "@/app/utils";
import { autonomyEventMatches, type AutonomyItem } from "@/lib/autonomy";
import {
  incidentActionContext,
  incidentDelegateCandidates,
  incidentForceChainPresets,
  previewIncidentForceChain,
  incidentResolutionDelegateDraft,
  incidentResolutionForceDraft,
  incidentResolutionHistory,
  incidentResolutionPresets,
  incidentMatches,
  incidentMetaFromAutonomy,
  incidentMetaFromEvent,
  incidentRootId,
  validateIncidentDelegateTarget,
  type IncidentResolutionRow,
} from "@/lib/incidents";
import { isIncidentFamilyEvent } from "@/lib/incidentevents";
import { inOrder, laterStep, repairDetail, repairState, repairStep } from "@/lib/repair";
import { openAgent } from "@/lib/agentnav";
import { summarizeEscalations, type AgentEscalation } from "@/lib/agentdetail";
import type { AgentProfile } from "@/lib/agentshared";
import { AgentRepair } from "@/components/AgentRepair";
import { Face } from "@/components/Face";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Field } from "@/components/ui/v2/field";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { Facts, Unread } from "@/components/v2/fleet/parts";
import { plain } from "@/components/v2/fleet/words";
import { useAgents, useNow } from "@/components/v2/observe/people";
import { listed, moment } from "@/components/v2/observe/words";
import { DecideDialog, TEXTAREA } from "./DecideDialog";

/** Why a step went the way it did, or what came of it, as it was written down. */
function stepReason(payload: AgentEvent["payload"]): string {
  const p = payload || {};
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(Boolean).map(String).join("; ") : "");
  const changed = list(p.applied) && `Changed: ${list(p.applied)}`;
  // A step that worked still carries what it was asked for; what came of it is the news.
  const said = String(p.phase || "").endsWith("completed")
    ? changed || p.answer || p.resolution_summary
    : p.error || p.reason || p.answer || p.resolution_summary || list(p.issues) || changed;
  return clip(String(said || "").trim(), 400);
}

function decisionStep(row: IncidentResolutionRow): AutonomyItem {
  return {
    seq: row.seq || 0,
    ts_unix_ms: row.tsMs,
    kind: "info",
    category: "doctor",
    title: "a decision",
    subject: row.subject,
    phase: row.phase,
    detail: row.resolutionSummary,
    resolution: row.resolution,
    agent: row.payload?.agent,
    delegate_to: row.delegateTo,
    routing_task_type: row.routingTaskType,
    routing_task_model_chain: row.routingTaskModelChain,
  };
}

export function IncidentPage({
  incidentId,
  onNavigate,
}: {
  incidentId: string;
  onNavigate: (view: string) => void;
}) {
  const ui = useUI();
  const { subscribe } = useEvents();
  const agents = useAgents();
  const now = useNow();
  const [items, setItems] = useState<AutonomyItem[] | null>(null);
  const [events, setEvents] = useState<AgentEvent[] | null>(null);
  const [profiles, setProfiles] = useState<AgentProfile[] | null>(null);
  const [unread, setUnread] = useState<{ what: string; error?: string | null }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [delegateTo, setDelegateTo] = useState("");
  const [delegateEscalations, setDelegateEscalations] = useState<AgentEscalation[] | null>(null);
  const [forceTaskType, setForceTaskType] = useState("");
  const [forceChainText, setForceChainText] = useState("");
  const [showRepair, setShowRepair] = useState(false);
  const [decide, setDecide] = useState<"delegate" | "force" | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);

  async function load() {
    const [a, j, p] = await Promise.allSettled([
      getJSON("/api/autonomy", { limit: "250" }),
      getJSON("/api/journal", { kind: "info", limit: "800" }),
      getJSON("/api/agents"),
    ]);
    const failure = (r: PromiseSettledResult<unknown>) =>
      r.status === "rejected" ? (r.reason as Error)?.message || "No answer" : null;
    setUnread([
      { what: "the repair", error: failure(a) },
      { what: "the journal", error: failure(j) },
      { what: "the agents", error: failure(p) },
    ]);
    if (a.status === "fulfilled") setItems(a.value.items || []);
    if (j.status === "fulfilled") setEvents(j.value.events || []);
    if (p.status === "fulfilled") setProfiles(p.value.profiles || []);
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidentId]);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe((e) => {
      if (!autonomyEventMatches(e)) return;
      if (!incidentMatches(incidentMetaFromEvent(e), incidentId)) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => void load(), 700);
    });
    return () => {
      if (t) clearTimeout(t);
      off();
    };
  }, [incidentId, subscribe]);

  useCaughtUp(() => void load());

  const matchedItems = useMemo(
    () => (items || []).filter((row) => row.category === "doctor" && incidentMatches(incidentMetaFromAutonomy(row), incidentId)),
    [items, incidentId],
  );
  const rootId = useMemo(() => {
    const first = matchedItems[0];
    return first ? incidentRootId(incidentMetaFromAutonomy(first)) : incidentId;
  }, [matchedItems, incidentId]);
  const treeItems = useMemo(
    () =>
      (items || []).filter(
        (row) =>
          row.category === "doctor" &&
          incidentRootId(incidentMetaFromAutonomy(row)) === rootId,
      ),
    [items, rootId],
  );
  const focus = useMemo(
    () =>
      treeItems.find(
        (row) =>
          incidentMetaFromAutonomy(row).incidentId === incidentId ||
          incidentMetaFromAutonomy(row).rootIncidentId === incidentId,
      ),
    [treeItems, incidentId],
  );
  // The journal has the reasons in the words they were given; the feed has them shortened.
  const reasons = useMemo(() => {
    const out = new Map<number, string>();
    for (const e of events || []) if (e.seq && isIncidentFamilyEvent(e)) out.set(e.seq, stepReason(e.payload));
    return out;
  }, [events]);
  const resolutionRows = useMemo(
    () => incidentResolutionHistory(events, rootId),
    [events, rootId],
  );
  // The feed and the journal reach back differently far, so a decision may be in one only.
  const steps = useMemo(() => {
    const seen = new Set(treeItems.map((row) => row.seq));
    return [...treeItems, ...resolutionRows.filter((row) => !row.seq || !seen.has(row.seq)).map(decisionStep)].sort((a, b) =>
      laterStep(b, a),
    );
  }, [treeItems, resolutionRows]);
  const state = useMemo(() => repairState(steps), [steps]);
  const ops = useMemo(
    () => incidentActionContext(steps, profiles, events),
    [steps, profiles, events],
  );
  const involved = useMemo(() => {
    const slugs = new Set<string>();
    for (const row of treeItems) {
      for (const slug of [row.root_agent, row.agent, row.target_agent, row.delegate_to, row.delegated_by]) {
        if (slug) slugs.add(String(slug));
      }
    }
    if (ops.ownerSlug) slugs.add(ops.ownerSlug);
    return Array.from(slugs);
  }, [treeItems, ops.ownerSlug]);
  const resolutionPresets = useMemo(() => incidentResolutionPresets(ops), [ops]);
  const rootProfile = ops.rootProfile
    ? ((profiles || []).find((row) => row.slug === ops.rootProfile?.slug) as
        | AgentProfile
        | undefined)
    : undefined;
  const rootName = ops.rootSlug ? agents.name(ops.rootSlug) : "the agent";
  const noteTarget = ops.ownerSlug || rootProfile?.parent_agent || rootProfile?.owner_agent || "";
  const noteTopic = `incident:${rootId}`;
  const incidentLineage = {
    incident_id: focus?.incident_id || incidentId,
    root_incident_id: rootId,
    parent_incident_id: focus?.parent_incident_id || "",
  };
  const canWakeRoot =
    !rootProfile?.retired &&
    !!rootProfile?.enabled &&
    !ops.preferOwnerWake;
  const canWakeOwner =
    !rootProfile?.retired &&
    !!ops.ownerSlug &&
    !!ops.ownerProfile?.enabled &&
    !ops.ownerProfile?.retired &&
    ops.ownerProfile?.direct_callable !== false;
  const repairReason = [
    `operator requested doctor rerun for incident ${rootId}`,
    focus?.detail || "",
    ops.configIssues[0] || "",
  ]
    .filter(Boolean)
    .join(" · ");
  const effectiveForceTaskType = forceTaskType.trim() || ops.routingTaskType || rootProfile?.task_type || "";
  const delegateValidation = useMemo(
    () =>
      validateIncidentDelegateTarget(delegateTo, {
        rootSlug: ops.rootSlug,
        ownerSlug: ops.ownerSlug,
        profiles,
      }),
    [delegateTo, ops.ownerSlug, ops.rootSlug, profiles],
  );
  const delegateCandidates = useMemo(
    () =>
      incidentDelegateCandidates(profiles, {
        rootSlug: ops.rootSlug,
        ownerSlug: ops.ownerSlug,
        preferredSlugs: treeItems.flatMap((row) =>
          [row.target_agent, row.delegate_to, row.delegated_by].filter(Boolean) as string[],
        ),
      }),
    [profiles, ops.ownerSlug, ops.rootSlug, treeItems],
  );
  const waitingRequests = useMemo(
    () => summarizeEscalations(delegateEscalations).openCount,
    [delegateEscalations],
  );
  const forcePresets = useMemo(
    () => incidentForceChainPresets(resolutionRows).slice(0, 4),
    [resolutionRows],
  );
  const forcePresetViews = useMemo(
    () =>
      forcePresets.map((preset) => ({
        ...preset,
        preview: previewIncidentForceChain(
          preset.taskType,
          ops.routingTaskModelChain,
          preset.chainText,
        ),
      })),
    [forcePresets, ops.routingTaskModelChain],
  );
  const forcePreview = useMemo(
    () =>
      previewIncidentForceChain(
        effectiveForceTaskType,
        ops.routingTaskModelChain,
        forceChainText,
      ),
    [effectiveForceTaskType, forceChainText, ops.routingTaskModelChain],
  );

  useEffect(() => {
    setDelegateTo("");
    setDelegateEscalations(null);
    setForceTaskType("");
    setForceChainText("");
  }, [rootId]);

  useEffect(() => {
    let alive = true;
    const target = delegateValidation.valid
      ? delegateValidation.normalizedTarget
      : "";
    if (!target) {
      setDelegateEscalations(null);
      return;
    }
    getJSON("/api/agents/escalations", {
      ref: target,
      limit: "12",
    })
      .then((res) => {
        if (alive) setDelegateEscalations(res.escalations || []);
      })
      .catch(() => {
        if (alive) setDelegateEscalations([]);
      });
    return () => {
      alive = false;
    };
  }, [delegateValidation.normalizedTarget, delegateValidation.valid]);

  // Resolves true when it worked, so a dialog closes, and drops what was typed, only then.
  async function mutate(
    key: string,
    success: string,
    fn: () => Promise<unknown>,
  ): Promise<boolean> {
    setBusy(key);
    setErr(null);
    try {
      await fn();
      ui.toast(success, "success");
      await load();
      return true;
    } catch (e) {
      const message = (e as Error)?.message || "It did not work";
      setErr(message);
      ui.toast(message, "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  function wakeIntent(target: string): string {
    const bits = [
      "Manual incident wake.",
      `You are ${target}.`,
      `Incident root ${rootId}.`,
      ops.rootSlug ? `Broken/root agent: ${ops.rootSlug}.` : "",
      focus?.detail ? `Current incident state: ${focus.detail}.` : "",
      ops.configIssues.length > 0
        ? `Known config issues: ${ops.configIssues.slice(0, 3).join("; ")}.`
        : "",
      "Inspect your mailbox, standing instructions, open tasklist, and current health context. Take the next concrete recovery step and then stop.",
    ];
    return bits.filter(Boolean).join(" ");
  }

  async function toggleEnabled(enabled: boolean) {
    if (!ops.rootSlug || !rootProfile || rootProfile.retired) return;
    await mutate(
      `enable:${ops.rootSlug}`,
      enabled ? `${rootName} works again` : `${rootName} is paused`,
      () =>
        postAction("/api/agents/enable", {
          ref: ops.rootSlug!,
          enabled: enabled ? "true" : "false",
        }),
    );
  }

  async function toggleRetired() {
    if (!ops.rootSlug || !rootProfile) return;
    if (rootProfile.retired) {
      await mutate(
        `revive:${ops.rootSlug}`,
        `${rootName} is back`,
        () => postAction("/api/agents/revive", { ref: ops.rootSlug! }),
      );
      return;
    }
    const ok = await ui.confirm({
      title: `Retire ${rootName}?`,
      message:
        "Nothing wakes a retired agent. It keeps its memory and files, and you can bring it back.",
      confirmLabel: "Retire",
      danger: true,
    });
    if (!ok) return;
    await mutate(
      `retire:${ops.rootSlug}`,
      `${rootName} is retired`,
      () =>
        ops.humanRequired
          ? postJSON("/api/agents/resolve", {
              ref: ops.rootSlug,
              resolution: "retired",
              summary:
                ops.policySummary ||
                `operator retired ${ops.rootSlug} from exhausted routing incident ${rootId}`,
              ...incidentLineage,
            })
          : postAction("/api/agents/retire", {
              ref: ops.rootSlug!,
              reason: `operator retired from ${noteTopic}`,
            }),
    );
  }

  async function sendOperatorNote() {
    const text = noteText.trim();
    if (!noteTarget || !text) return;
    const sent = await mutate(
      `note:${noteTarget}`,
      `Sent to ${agents.name(noteTarget)}`,
      () =>
        postJSON("/api/board/send", {
          from: "operator",
          to: noteTarget,
          topic: noteTopic,
          text,
          help: true,
        }),
    );
    if (!sent) return;
    setNoteText("");
    setNoteOpen(false);
  }

  function applyResolutionPreset(key: string) {
    const preset = resolutionPresets.find((row) => row.key === key);
    if (!preset) return;
    setNoteText(preset.text);
    setNoteOpen(true);
  }

  function branchForceChain(row: (typeof resolutionRows)[number]) {
    const draft = incidentResolutionForceDraft(row);
    if (!draft) return;
    setForceTaskType(draft.taskType);
    setForceChainText(draft.chainText);
    setNoteText(draft.summary);
    setDecide("force");
  }

  function reuseDelegate(row: (typeof resolutionRows)[number]) {
    const draft = incidentResolutionDelegateDraft(row);
    if (!draft) return;
    setDelegateTo(draft.delegateTo);
    setNoteText(draft.summary);
    setDecide("delegate");
  }

  function takeForcePreset(taskType: string, chainText: string, summary: string) {
    setForceTaskType(taskType);
    setForceChainText(chainText);
    setNoteText(summary);
  }

  async function triggerRepair() {
    if (!ops.rootSlug || !rootProfile || rootProfile.retired) return;
    await mutate(
      `repair:${ops.rootSlug}`,
      `A doctor is on its way to ${rootName}`,
      () =>
        postJSON("/api/agents/repair", {
          ref: ops.rootSlug,
          reason: repairReason,
          ...incidentLineage,
        }),
    );
  }

  async function pauseByDecision() {
    if (!ops.rootSlug || !rootProfile || rootProfile.retired) return;
    await mutate(`resolve:paused:${ops.rootSlug}`, `${rootName} is paused`, () =>
      postJSON("/api/agents/resolve", {
        ref: ops.rootSlug,
        resolution: "paused",
        summary:
          ops.policySummary ||
          `operator applied paused to ${ops.rootSlug} from incident ${rootId}`,
        ...incidentLineage,
      }),
    );
  }

  async function resolveDelegated() {
    if (!ops.rootSlug || !rootProfile || rootProfile.retired) return;
    if (!delegateValidation.valid) {
      setErr(delegateValidation.reason || "Choose an agent");
      return;
    }
    const target = delegateValidation.normalizedTarget;
    const done = await mutate(`resolve:delegated:${ops.rootSlug}`, `${agents.name(target)} has the repair of ${rootName} now`, () =>
      postJSON("/api/agents/resolve", {
        ref: ops.rootSlug,
        resolution: "delegated",
        delegate_to: target,
        summary:
          noteText.trim() ||
          `operator delegated exhausted routing incident for ${ops.rootSlug} to ${target}`,
        ...incidentLineage,
      }),
    );
    if (done) decisionMade();
  }

  async function resolveForceChain() {
    if (!ops.rootSlug || !rootProfile || rootProfile.retired) return;
    if (!forcePreview.valid) {
      setErr(forcePreview.reason || "Name at least one model");
      return;
    }
    const taskType = forcePreview.taskType;
    const taskModelChain = forcePreview.proposedChain;
    const done = await mutate(`resolve:force_chain:${ops.rootSlug}`, `${rootName} has other models now`, () =>
      postJSON("/api/agents/resolve", {
        ref: ops.rootSlug,
        resolution: "force_chain",
        task_type: taskType,
        task_model_chain: taskModelChain,
        summary:
          noteText.trim() ||
          `operator forced a new ${taskType} chain for ${ops.rootSlug} from incident ${rootId}`,
        ...incidentLineage,
      }),
    );
    if (done) decisionMade();
  }

  function decisionMade() {
    setDecide(null);
    setNoteText("");
  }

  async function wakeAgent(target: string) {
    if (!target) return;
    await mutate(
      `wake:${target}`,
      `${agents.name(target)} was woken`,
      () =>
        postJSON("/api/agents/wake", {
          ref: target,
          reason: `incident ${rootId} needs active ownership`,
          intent: wakeIntent(target),
          ...incidentLineage,
        }),
    );
  }

  const back = (
    <Button variant="ghost" size="sm" className="-ml-row-gap mt-section w-fit" onClick={() => onNavigate("autonomy")}>
      <ChevronLeft className="size-4" /> Autonomy
    </Button>
  );
  const feedError = unread.find((r) => r.what === "the repair")?.error;

  if (!items) {
    return (
      <Page>
        {back}
        {feedError ? (
          <ErrorState title="The repair could not be read" message={feedError} onRetry={() => void load()} />
        ) : (
          <LoadingState label="the repair" />
        )}
      </Page>
    );
  }
  if (treeItems.length === 0) {
    return (
      <Page>
        {back}
        <EmptyState
          title="This repair is not listed any more"
          description="Only the newest ones are kept here. The journal still has every step of it."
          action={
            <a href="#journal" className="text-sm font-medium text-accent hover:underline">
              Open the journal
            </a>
          }
        />
      </Page>
    );
  }

  const latest = steps[0];
  const ownerName = ops.ownerSlug ? agents.name(ops.ownerSlug) : "";
  const working = busy !== null;

  return (
    <Page>
      {back}
      <header className="-mt-field-gap flex items-start gap-inline">
        <Face slug={agents.face(ops.rootSlug)} size={48} mood={state.tone === "bad" ? "trouble" : "idle"} muted={rootProfile?.retired} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-inline gap-y-1">
            <h1 className="min-w-0 break-words text-2xl font-semibold text-ink-primary">Repair of {rootName}</h1>
            <Badge tone={state.tone}>{state.label}</Badge>
          </div>
          <p className="mt-1 max-w-prose break-words text-base text-ink-muted">
            {[repairStep(latest, agents.name), moment(latest.ts_unix_ms, now)].filter(Boolean).join(", ")}
          </p>
        </div>
      </header>

      <Unread reads={unread} onRetry={() => void load()} />

      <Section title="What you can do">
        {!ops.rootSlug || !rootProfile ? (
          <p className="max-w-prose text-sm text-ink-secondary">
            {profiles
              ? `${rootName} is no longer on the team, so there is nothing left to repair.`
              : "This needs the list of agents, which could not be read."}
          </p>
        ) : (
          <>
            <p className="max-w-prose break-words text-sm text-ink-secondary" title={ops.policySummary}>
              {rootProfile.retired
                ? `${rootName} is retired. Nothing wakes it until you bring it back.`
                : ops.humanRequired
                  ? `${
                      ops.routingTaskModelChain.length > 0
                        ? `None of the models chosen for ${ops.routingTaskType || "this work"} worked: ${inOrder(ops.routingTaskModelChain)}.`
                        : `None of the models chosen for ${ops.routingTaskType || "this work"} worked.`
                    } The doctors have stopped, so it waits for a decision.`
                  : rootProfile.enabled
                    ? `Send a doctor to ${rootName} again, or wake it to see whether it works now.`
                    : `${rootName} is paused. Nothing wakes it until you resume it.`}
            </p>
            {ops.configIssues.length > 0 && (
              <div className="text-sm">
                <p className="font-medium text-ink-primary">Wrong in its settings</p>
                <ul className="list-disc pl-gutter text-ink-secondary">
                  {ops.configIssues.map((issue) => (
                    <li key={issue} className="break-words">
                      {plain(issue)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-field-gap">
              {rootProfile.retired ? (
                <Button variant="primary" disabled={working} onClick={() => void toggleRetired()}>
                  Bring it back
                </Button>
              ) : ops.humanRequired ? (
                <>
                  <Button variant="primary" onClick={() => setDecide("force")}>
                    Choose other models
                  </Button>
                  <Button onClick={() => setDecide("delegate")}>Hand it over</Button>
                  {rootProfile.enabled && (
                    <Button disabled={working} onClick={() => void pauseByDecision()}>
                      Pause it
                    </Button>
                  )}
                </>
              ) : (
                <>
                  {!rootProfile.enabled && (
                    <Button variant="primary" disabled={working} onClick={() => void toggleEnabled(true)}>
                      Resume it
                    </Button>
                  )}
                  <Button variant={rootProfile.enabled ? "primary" : "secondary"} disabled={working} onClick={() => void triggerRepair()}>
                    Send a doctor
                  </Button>
                  {canWakeRoot && (
                    <Button disabled={working} onClick={() => void wakeAgent(rootProfile.slug)}>
                      Wake it
                    </Button>
                  )}
                  {rootProfile.enabled && (
                    <Button disabled={working} onClick={() => void toggleEnabled(false)}>
                      Pause it
                    </Button>
                  )}
                  {ops.canDecide && <Button onClick={() => setDecide(rootProfile.enabled ? "force" : "delegate")}>Decide again</Button>}
                </>
              )}
              {!rootProfile.retired && (
                <>
                  <Button onClick={() => setShowRepair(true)}>Repair it yourself</Button>
                  <Button variant="danger" disabled={working} onClick={() => void toggleRetired()}>
                    Retire it
                  </Button>
                </>
              )}
            </div>

            {noteTarget && (
              <div className="flex flex-wrap items-center gap-field-gap text-sm text-ink-secondary">
                <span>
                  {ops.humanRequired && resolutionPresets.length > 0
                    ? `Or leave it to ${agents.name(noteTarget)}.`
                    : `${agents.name(noteTarget)} looks after ${rootName}.`}
                </span>
                {resolutionPresets.map((preset) => (
                  <Button key={preset.key} size="sm" variant="ghost" onClick={() => applyResolutionPreset(preset.key)}>
                    {preset.label}
                  </Button>
                ))}
                {ops.ownerSlug && (
                  <Button size="sm" disabled={working || !canWakeOwner} onClick={() => void wakeAgent(ops.ownerSlug!)}>
                    Wake {ownerName}
                  </Button>
                )}
                <Button size="sm" onClick={() => setNoteOpen(true)}>
                  Write to {agents.name(noteTarget)}
                </Button>
              </div>
            )}
            {err && !decide && !noteOpen && (
              <p role="alert" className="break-words text-sm text-status-bad">
                {err}
              </p>
            )}
          </>
        )}
      </Section>

      <Section title="What happened" note="The newest first.">
        <ol aria-label="What happened" className="divide-y divide-line-subtle">
          {steps.map((step, i) => {
            const decision = resolutionRows.find((row) => (step.seq ? row.seq === step.seq : row.tsMs === step.ts_unix_ms));
            const models = step.routing_task_model_chain || [];
            const reason = reasons.has(step.seq) ? reasons.get(step.seq) : repairDetail(step);
            const reusable = decision && ops.canDecide && !rootProfile?.retired;
            return (
              <li key={`${step.seq}-${i}`} className="flex flex-wrap items-start gap-x-inline gap-y-1 py-row-gap">
                <time className="w-full shrink-0 text-sm text-ink-muted sm:w-28">{moment(step.ts_unix_ms, now)}</time>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="break-words font-medium text-ink-primary">{repairStep(step, agents.name)}</p>
                  {reason && <p className="break-words text-ink-secondary">{reason}</p>}
                  {models.length > 0 && (
                    <p className="break-words text-ink-muted">
                      {step.routing_task_type ? `Models for ${step.routing_task_type}` : "Models"}: {inOrder(models)}
                    </p>
                  )}
                </div>
                {reusable && incidentResolutionDelegateDraft(decision) && (
                  <Button size="sm" variant="ghost" onClick={() => reuseDelegate(decision)}>
                    Hand it over again
                  </Button>
                )}
                {reusable && incidentResolutionForceDraft(decision) && (
                  <Button size="sm" variant="ghost" onClick={() => branchForceChain(decision)}>
                    Start from these models
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
      </Section>

      <Section title={involved.length === 1 ? "The agent" : "Who it is about"}>
        <ul aria-label="Agents" className="flex flex-wrap gap-field-gap">
          {involved.map((slug) => (
            <li key={slug}>
              <Button onClick={() => openAgent(slug)}>
                <Face slug={agents.face(slug)} size={20} />
                {agents.name(slug)}
              </Button>
            </li>
          ))}
        </ul>
      </Section>

      <Disclosure summary="Technical details" summaryClassName="-ml-1.5 w-fit text-ink-muted">
        <Facts
          rows={
            [
              ["Repair ID", code(focus?.incident_id)],
              ["First repair ID", code(rootId)],
              ["Came from repair", code(focus?.parent_incident_id)],
              ["Agent", code(focus?.agent)],
              ["First agent", code(focus?.root_agent)],
              ["Times handed on", focus?.chain_depth],
              ["Phase", code(focus?.phase)],
              ["Mode", code(focus?.mode)],
              ["Run ID", code(focus?.correlation_id)],
              ["Kind of work", ops.routingTaskType],
              ["Models", listed(ops.routingTaskModelChain)],
              ["Times models were chosen", ops.routingForceGeneration],
              ["Decisions the daemon takes", listed(ops.allowedResolutions)],
            ] as [string, ReactNode][]
          }
        />
      </Disclosure>

      {decide && rootProfile && !rootProfile.retired && (
        <DecideDialog
          mode={decide}
          onMode={setDecide}
          onClose={() => setDecide(null)}
          who={rootName}
          agents={agents}
          profiles={profiles || []}
          candidates={delegateCandidates}
          delegateTo={delegateTo}
          onDelegateTo={setDelegateTo}
          delegateProblem={delegateValidation.valid ? undefined : delegateValidation.reason}
          waitingRequests={waitingRequests}
          taskType={forceTaskType}
          taskTypeHint={ops.routingTaskType || rootProfile.task_type || ""}
          onTaskType={setForceTaskType}
          chainText={forceChainText}
          onChainText={setForceChainText}
          preview={forcePreview}
          presets={forcePresetViews}
          onPreset={(p) => takeForcePreset(p.taskType, p.chainText, p.summary)}
          note={noteText}
          onNote={setNoteText}
          busy={working}
          error={err}
          onDelegate={() => void resolveDelegated()}
          onForce={() => void resolveForceChain()}
        />
      )}

      <Dialog open={noteOpen} onOpenChange={setNoteOpen}>
        <DialogContent>
          <DialogHeader>
            <div className="min-w-0 flex-1">
              <DialogTitle>Write to {agents.name(noteTarget)}</DialogTitle>
              <DialogDescription>It arrives as a request for help about {rootName}.</DialogDescription>
            </div>
          </DialogHeader>
          <DialogBody>
            <Field id="repair-message" label="Message">
              <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={5} className={TEXTAREA} />
            </Field>
            {err && (
              <p role="alert" className="break-words pt-field-gap text-sm text-status-bad">
                {err}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNoteOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={working || !noteTarget || !noteText.trim()} onClick={() => void sendOperatorNote()}>
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {rootProfile && (
        <Dialog open={showRepair} onOpenChange={setShowRepair}>
          <DialogContent size="lg">
            <DialogHeader>
              <DialogTitle>Repair {rootName}</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <AgentRepair
                slug={rootProfile.slug}
                profile={rootProfile}
                denials={null}
                toolErrors={null}
                runs={0}
                configIssues={ops.configIssues}
                problem={state.tone === "bad" ? "what this repair is about" : undefined}
                onApplied={() => void load()}
              />
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}
    </Page>
  );
}

function code(text?: string): ReactNode {
  return text ? <code className="break-all font-mono text-xs">{text}</code> : null;
}
