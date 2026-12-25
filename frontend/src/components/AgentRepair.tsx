import { useRef, useState } from "react";
import { Square, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/v2/button";
import { Input } from "@/components/ui/v2/input";
import { Section } from "@/components/ui/v2/page";
import { useUI } from "@/components/feedback";
import { getJSON, postJSON } from "@/app/api";
import { cn, clip, fmtTime } from "@/app/utils";
import { newTurn, foldChatFrame, turnText, streamRun, type ChatTurn } from "@/lib/chat";
import {
  buildRepairBrief,
  parseRepairProposal,
  applyProposal,
  proposalSummary,
  type RepairProposal,
  type RepairContext,
} from "@/lib/agentrepair";
import type { AgentProfile } from "@/lib/agentshared";
import type { RunLite } from "@/lib/agentdetail";
import type {
  ChainsGetResponse,
  EdictLogResponseDecisionsItem,
  ToolLogResponseInvocationsItem,
} from "@/app/api/types.generated";


type DenialRow = {
  capability?: EdictLogResponseDecisionsItem["capability"];
  tool?: EdictLogResponseDecisionsItem["tool"];
  reason?: EdictLogResponseDecisionsItem["reason"];
  hard_denied?: EdictLogResponseDecisionsItem["hard_denied"];};
type ToolErrRow = {
  tool?: ToolLogResponseInvocationsItem["tool"];
  output?: ToolLogResponseInvocationsItem["output"];};
type RoutingSnapshot = {
  chains?: ChainsGetResponse["chains"];};

export function repairReadinessPassport(
  profile: Pick<AgentProfile, "retired" | "kind" | "managed" | "direct_callable" | "parent_agent" | "owner_agent" | "retry_policy" | "health_policy" | "self_repair">,
  evidence: number,
): { value: string; detail: string; tone: "good" | "warn" | "bad" | "muted" } {
  const manager = profile.parent_agent || profile.owner_agent || "";
  if (profile.retired) {
    return {
      value: "repair blocked",
      detail: "revive this agent before requesting repair",
      tone: "bad",
    };
  }
  if (profile.kind === "subagent" || profile.managed || profile.direct_callable === false) {
    return {
      value: "manager repair",
      detail: manager ? `request repair through ${manager}` : "request repair through parent/owner",
      tone: "warn",
    };
  }
  const retry = profile.retry_policy?.max_attempts && profile.retry_policy.max_attempts > 1
    ? `retry ${profile.retry_policy.max_attempts}x`
    : "single attempt";
  const doctor = profile.health_policy?.doctor_agent
    ? `doctor ${profile.health_policy.doctor_agent}`
    : "no doctor";
  const selfRepair = profile.self_repair?.enabled
    ? `self-repair${profile.self_repair.max_attempts ? ` ${profile.self_repair.max_attempts}x` : ""}`
    : "self-repair off";
  const escalation = profile.self_repair?.escalate_to ? `escalate ${profile.self_repair.escalate_to}` : "";
  const value = evidence > 0 ? `ready · ${evidence} evidence` : "ready · proactive";
  const tone = profile.health_policy?.doctor_agent || profile.self_repair?.enabled || (profile.retry_policy?.max_attempts || 0) > 1
    ? "good"
    : "warn";
  return {
    value,
    detail: [retry, doctor, selfRepair, escalation].filter(Boolean).join(" · "),
    tone,
  };
}

// Repairing an agent, two ways. A doctor works inside the policy (retry, health, owner). Or
// the agent works on itself: it runs on a brief made from its own failures, may edit its own
// files, and a change to who it is (soul, model, backups) is applied at once, with Undo.
// "Rounds" runs that several times, each knowing how the one before ended.
export function AgentRepair({
  slug,
  profile,
  fail,
  denials,
  toolErrors,
  runs,
  configIssues = [],
  taskModelChain,
  onApplied,
}: {
  slug: string;
  profile: AgentProfile;
  fail?: RunLite;
  denials: DenialRow[] | null;
  toolErrors: ToolErrRow[] | null;
  runs: number;
  configIssues?: string[];
  taskModelChain?: string[];
  onApplied: () => void;
}) {
  const ui = useUI();
  const [turn, setTurn] = useState<ChatTurn | null>(null);
  const [running, setRunning] = useState(false);
  const [round, setRound] = useState(0); // current round index during an iterate sweep
  const [iterN, setIterN] = useState(2);
  const [err, setErr] = useState<string | null>(null);
  const [requestingRepair, setRequestingRepair] = useState(false);
  // The last applied identity change + the profile snapshot to restore on Undo.
  const [applied, setApplied] = useState<{
    prop: RepairProposal;
    prev: AgentProfile;
    prevRouting?: { taskType: string; chain?: string[] };
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  function buildBrief(priorRounds: string[]): string {
    const ctx: RepairContext = {
      profile: {
        slug,
        name: profile.name,
        soul: profile.soul,
        model: profile.model,
        fallbacks: profile.fallbacks,
        task_type: profile.task_type,
        task_model_chain: taskModelChain,
        workdir: profile.workdir,
        memory_scope: profile.memory_scope,
        owner_agent: profile.owner_agent,
        parent_agent: profile.parent_agent,
        direct_callable: profile.direct_callable,
        retry_policy: profile.retry_policy,
        health_policy: profile.health_policy,
        self_repair: profile.self_repair,
        noise_policy: profile.noise_policy,
      },
      fail: fail ? { correlation_id: fail.correlation_id, status: fail.status, started_unix_ms: fail.started_unix_ms } : undefined,
      denials: (denials || []).map((d) => ({ capability: d.capability, tool: d.tool, reason: d.reason, hard_denied: d.hard_denied })),
      toolErrors: (toolErrors || []).map((t) => ({ tool: t.tool, output: t.output })),
      configIssues,
      runs,
      priorRounds,
    };
    return buildRepairBrief(ctx);
  }

  // runOnce streams a single repair round and returns its final answer text (for
  // the next round to build on). Auto-applies any identity proposal it carries.
  async function runOnce(priorRounds: string[]): Promise<string> {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let acc = newTurn();
    setTurn(acc);
    await streamRun(
      { intent: buildBrief(priorRounds), agent: slug },
      (f) => {
        acc = foldChatFrame(acc, f);
        setTurn({ ...acc, tools: acc.tools.map((c) => ({ ...c })) });
      },
      ctrl.signal,
    );
    const finalText = turnText(acc);
    const prop = parseRepairProposal(finalText);
    if (prop) await autoApply(prop);
    return finalText;
  }

  // autoApply writes the proposed identity change to the agent's own profile.
  // agents/edit replaces mutable fields wholesale, so we send the FULL current
  // profile with the proposal merged in (applyProposal). The pre-change profile
  // is captured for Undo.
  async function autoApply(prop: RepairProposal) {
    try {
      let prevRouting: { taskType: string; chain?: string[] } | undefined;
      const next = applyProposal(profile, prop);
      await postJSON("/api/agents/edit", { ref: slug, profile: stripForEdit(next) });
      if (prop.task_model_chain !== undefined) {
        const taskType = (prop.task_type || next.task_type || profile.task_type || "").trim();
        if (!taskType) throw new Error("task_model_chain proposed without a task_type");
        const routing = await getJSON("/api/routing");
        prevRouting = { taskType, chain: routing.chains?.[taskType] ? [...(routing.chains?.[taskType] || [])] : undefined };
        const chains = { ...(routing.chains || {}) };
        chains[taskType] = prop.task_model_chain;
        await postJSON("/api/routing/set", { chains });
      }
      setApplied({ prop, prev: profile, prevRouting });
      ui.toast(`Applied to ${slug}: ${proposalSummary(prop)}`, "success");
      onApplied();
    } catch (e) {
      setErr(`auto-apply failed: ${(e as Error).message}`);
    }
  }

  async function undo() {
    if (!applied) return;
    try {
      await postJSON("/api/agents/edit", { ref: slug, profile: stripForEdit(applied.prev) });
      if (applied.prevRouting) {
        const routing = await getJSON("/api/routing");
        const chains = { ...(routing.chains || {}) };
        if (applied.prevRouting.chain && applied.prevRouting.chain.length > 0) chains[applied.prevRouting.taskType] = applied.prevRouting.chain;
        else delete chains[applied.prevRouting.taskType];
        await postJSON("/api/routing/set", { chains });
      }
      ui.toast(`Reverted ${slug} to the previous identity`, "success");
      setApplied(null);
      onApplied();
    } catch (e) {
      ui.toast(`undo failed: ${(e as Error).message}`, "error");
    }
  }

  async function selfRepair(rounds: number) {
    setErr(null);
    setApplied(null);
    setRunning(true);
    const prior: string[] = [];
    try {
      for (let i = 0; i < rounds; i++) {
        setRound(i + 1);
        const out = await runOnce(prior);
        prior.push(clip(out, 600));
        if (abortRef.current?.signal.aborted) break;
      }
    } catch (e) {
      if (!abortRef.current?.signal.aborted) setErr((e as Error).message);
    } finally {
      setRunning(false);
      setRound(0);
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
    setRunning(false);
  }

  const governedRepairBlocked = profile.retired
    ? "revive this agent before requesting repair"
    : profile.kind === "subagent" || profile.managed || profile.direct_callable === false
      ? "managed sub-agent; request repair through its parent/owner"
      : "";

  async function requestGovernedRepair() {
    if (governedRepairBlocked) return;
    setRequestingRepair(true);
    setErr(null);
    try {
      const res = await postJSON("/api/agents/repair", {
        ref: slug,
        reason: `operator requested governed repair from ${slug} repair tab`,
      });
      ui.toast(res.correlation_id ? `Repair accepted (${res.correlation_id})` : "Repair accepted", "success");
      onApplied();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRequestingRepair(false);
    }
  }

  const evidence = (fail ? 1 : 0) + (denials?.length || 0) + (toolErrors?.length || 0) + (configIssues?.length || 0);
  const readiness = repairReadinessPassport(profile, evidence);

  const found = [
    fail && "its last run failed",
    denials?.length && `it was refused ${denials.length} time${denials.length === 1 ? "" : "s"}`,
    toolErrors?.length && `${toolErrors.length} tool error${toolErrors.length === 1 ? "" : "s"}`,
    configIssues.length && `${configIssues.length} wrong setting${configIssues.length === 1 ? "" : "s"}`,
  ].filter(Boolean) as string[];

  return (
    <Section title="Repair">
      <p className="max-w-prose text-sm text-ink-secondary">
        {found.length > 0
          ? `To look at: ${found.join(", ")}.`
          : "Nothing broken right now. A repair would look for weak spots: an unclear soul, a missing skill, a brittle script."}
      </p>

      <div className="grid gap-block md:grid-cols-2">
        <div className="grid content-start gap-field-gap rounded-xl border border-line-subtle bg-surface-raised p-block">
          <h3 className="font-medium text-ink-primary">Call a doctor</h3>
          <p className="text-sm text-ink-muted" title={readiness.detail}>
            Another agent looks at what went wrong and keeps to your policy.{" "}
            {governedRepairBlocked ? sentence(governedRepairBlocked) : sentence(readiness.detail)}
          </p>
          <div>
            <Button
              size="sm"
              disabled={requestingRepair || !!governedRepairBlocked}
              onClick={requestGovernedRepair}
              title={governedRepairBlocked ? sentence(governedRepairBlocked) : undefined}
            >
              Call a doctor
            </Button>
          </div>
        </div>

        <div className="grid content-start gap-field-gap rounded-xl border border-line-subtle bg-surface-raised p-block">
          <h3 className="font-medium text-ink-primary">Let it repair itself</h3>
          <p className="text-sm text-ink-muted">
            It works on its own files. If it changes who it is, such as its soul or model, that applies at once and you can undo it.
          </p>
          <div className="flex flex-wrap items-center gap-field-gap">
            {running ? (
              <Button size="sm" onClick={stop}>
                <Square className="size-3.5" /> Stop{round ? ` (round ${round})` : ""}
              </Button>
            ) : (
              <>
                <Button size="sm" onClick={() => selfRepair(1)}>
                  {turn ? "Once more" : "Self-repair"}
                </Button>
                <label className="ml-field-gap flex items-center gap-field-gap text-sm text-ink-muted">
                  or
                  <Input
                    type="number"
                    min={2}
                    max={9}
                    value={iterN}
                    onChange={(e) => setIterN(Math.max(2, Math.min(9, Number(e.target.value) || 2)))}
                    aria-label="Repair rounds"
                    className="h-8 w-16"
                  />
                </label>
                <Button size="sm" variant="ghost" onClick={() => selfRepair(iterN)}>
                  Run {iterN} rounds
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {err && (
        <p role="alert" className="break-words text-sm text-status-bad">
          {err}
        </p>
      )}

      {applied && (
        <div className="flex items-start gap-inline rounded-xl bg-status-good/10 px-block py-inline">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink-primary">It changed who it is</p>
            <p className="break-words text-sm text-ink-secondary">{proposalSummary(applied.prop)}</p>
            {applied.prop.soul !== undefined && (
              <pre className="mt-field-gap max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-ink-secondary">
                {clip(applied.prop.soul, 600)}
              </pre>
            )}
          </div>
          <Button size="sm" onClick={undo}>
            <Undo2 className="size-3.5" /> Undo
          </Button>
        </div>
      )}

      {turn && <RepairTranscript turn={turn} running={running} />}
    </Section>
  );
}

function sentence(text: string): string {
  const t = text.replace(/ · /g, ", ");
  return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}.` : "";
}

// stripForEdit drops fields agents/edit rejects (id/slug/enabled/retired are
// protected; created/updated are kernel-owned), leaving the mutable profile the
// handler applies wholesale.
export function stripForEdit(p: AgentProfile): Record<string, unknown> {
  return {
    name: p.name,
    soul: p.soul,
    model: p.model,
    fallbacks: p.fallbacks,
    task_type: p.task_type,
    max_cost_mc: p.max_cost_mc,
    max_daily_mc: p.max_daily_mc,
    memory_scope: p.memory_scope,
    workdir: p.workdir,
    owner_agent: p.owner_agent,
    parent_agent: p.parent_agent,
    direct_callable: p.direct_callable,
    retry_policy: p.retry_policy,
    health_policy: p.health_policy,
    self_repair: p.self_repair,
    noise_policy: p.noise_policy,
    description: p.description,
    instructions: p.instructions,
    tool_allow: p.tool_allow,
    tool_deny: p.tool_deny,
    trust_ceiling: p.trust_ceiling,
    config_overrides: p.config_overrides,
    lifecycle: p.lifecycle,
    tasklist: p.tasklist,
  };
}

function RepairTranscript({ turn, running }: { turn: ChatTurn; running: boolean }) {
  const text = turnText(turn);
  return (
    <div className="grid gap-field-gap rounded-xl bg-surface-sunken p-block">
      <p className="text-sm font-medium text-ink-primary" role="status">
        {turn.status === "error" ? "The repair stopped with an error" : running ? "Working on it…" : "Done"}
      </p>
      {turn.tools.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {turn.tools.map((c) => (
            <li key={c.callId} className="flex items-start gap-field-gap">
              <code className={cn("shrink-0 font-mono text-xs", c.error || c.allow === false ? "text-status-bad" : "text-ink-primary")}>{c.tool}</code>
              <span className="min-w-0 flex-1 truncate text-ink-muted" title={c.output || c.input}>
                {c.hardDenied ? "Not allowed. " : ""}
                {clip(c.output || c.input || "", 120)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {text && <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-ink-secondary">{text}</pre>}
      {turn.status === "done" && (
        <p className="text-xs text-ink-muted">
          {[turn.iters && `${turn.iters} step${turn.iters === 1 ? "" : "s"}`, turn.model, turn.ts && fmtTime(turn.ts)].filter(Boolean).join(", ")}
        </p>
      )}
    </div>
  );
}
