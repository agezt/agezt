// V2 run detail — one run, read as a flight recorder.
//
// WHY THIS EXISTS
//
// The legacy run detail was a ROW STATE: the Runs view expanded a row in
// place and rendered `components/RunDetail.tsx` under it. That file was 878
// lines — the largest single surface in the console — and it carried five
// jobs at once:
//
//   1. the run's summary (status, model, tokens, cost);
//   2. the phase timeline;
//   3. the tool calls, with their policy verdicts;
//   4. the steer controls (pause / step / resume / cancel / inject);
//   5. the rollback drawer.
//
// The V2 detail keeps all five jobs and gives each one a SECTION, on the V2
// tokens and the V2 primitives, and — the point of the whole slice — it
// gives the run an ADDRESS.
//
// THE ADDRESS
//
// `#runs/<correlation_id>` is a permanent, bookmarkable address for one run
// (see `lib/runnav.ts`). The Timeline's run headers link here; the ⌘K
// palette's "Open run …" commands land here; a colleague can be sent a link
// to the exact run that went sideways. The legacy detail had no address at
// all: it was a row state, so it could not be shared.
//
// THE ARC
//
// The run's story is read from the JOURNAL (`/api/journal?correlation_id=…`),
// not from the browser's live buffer. The browser keeps 300 events — a
// window, not a history — so a run that finished an hour ago is gone from
// it. The journal has the whole arc, and the live stream is folded on top so
// a run that is still going keeps moving.
//
// THE FIVE SECTIONS
//
//   1. **The summary** — what the run was, what it cost, how it ended.
//   2. **The phases** — the ordered story, one line per step.
//   3. **The tool calls** — every governed call, with the policy's verdict.
//   4. **The controls** — steer a run that is still in flight.
//   5. **The rollback** — the checkpoints the daemon took, and the one-shot
//      ability to restore them.
import * as React from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  History,
  Navigation,
  OctagonX,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  ShieldX,
  StepForward,
  Wrench,
} from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { useEvents, type AgentEvent } from "@/app/events";
import { mergeEvents, num, type ToolCall } from "@/lib/rundetail";
import { cn, clip, fmtTime } from "@/app/utils";
import { money } from "@/app/format";
import { humanizeIntent } from "@/lib/intent";
import { useUI } from "@/components/ui/feedback";
import { Page, EmptyState, LoadingState } from "@/components/ui/v2/page";
import { Button, Badge, ButtonLink, type BadgeTone } from "@/components/ui/v2/button";
import { JsonView } from "@/components/ui/v2/json";
import { StatGrid, StatRow, StatTile } from "@/components/ui/v2/tiles";
import { LANES, laneOf, shortRunId, summarize, toneOf } from "./kinds";
import type {
  ArtifactListResponseEntriesItem,
  AutonomyFeedResponseItemsItem,
} from "@/app/api/types.generated";

/** The lane dot colour. */
const LANE_DOT: Record<string, string> = {
  wake: "bg-status-info",
  plan: "bg-accent",
  act: "bg-ink-muted",
  guard: "bg-status-warn",
  outcome: "bg-status-good",
  other: "bg-line-strong",
};

/**
 * One step of a run's story.
 *
 * A step is a PHASE the run was in, with the detail that phase carries — the
 * legacy detail's `runPhaseSteps` vocabulary, re-derived here from the same
 * event kinds. It is derived (not stored) because the daemon journals events,
 * not phases: the phase is the console's READING of the events.
 *
 * The three names it borrows — kind, phase, detail — are the console's step
 * vocabulary, and the legacy `RunPhaseStep` was pinned to the daemon row that
 * carries the same three names. The V2 step keeps that promise: it NARROWS
 * that row instead of copying it, so a renamed daemon field is a compile error
 * here rather than a blank line on screen.
 */
export type Step = Pick<
  AutonomyFeedResponseItemsItem,
  "kind" | "phase" | "detail"
> & {
  /** The step's identity in the list — the event's sequence number. */
  key: string;
  /** When it happened. */
  ts?: number;
};

/** A payload field as a trimmed string. */
function str(p: Record<string, unknown> | undefined, key: string): string {
  const v = p?.[key];
  return typeof v === "string" ? v.trim() : "";
}

/** A payload field as a finite number. */
function n(p: Record<string, unknown> | undefined, key: string): number | undefined {
  const v = p?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** The retry delay, in words. */
function retryDelay(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${min}m ${rem}s` : `${min}m`;
}

/**
 * The run's steps, derived from its event arc.
 *
 * The vocabulary is the legacy one — "started", "thinking", "using tool" — and
 * it is kept because it is the console's own language for a run's phases; the
 * V2 layer changes how the steps are PRINTED, not what they are.
 */
export function runSteps(arc: AgentEvent[]): Step[] {
  return [...arc]
    .sort((a, b) => num(a.seq) - num(b.seq))
    .map((e, i): Step | null => {
      const p = (e.payload || {}) as Record<string, unknown>;
      const iter = n(p, "iter");
      const iterLabel = iter != null ? `iter ${iter}` : "";
      switch (e.kind) {
        case "task.received": {
          const standing = str(p, "standing_name") || str(p, "standing_id");
          return {
            key: `${e.seq || i}:received`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: "started",
            detail: [
              str(p, "intent") ? clip(str(p, "intent"), 100) : "",
              str(p, "wake_source") ? `source: ${str(p, "wake_source")}` : "",
              str(p, "wake_reason") ? `reason: ${str(p, "wake_reason")}` : "",
              str(p, "schedule_id") ? `schedule: ${str(p, "schedule_id")}` : "",
              standing ? `standing: ${standing}` : "",
              str(p, "trigger_subject") ? `trigger: ${str(p, "trigger_subject")}` : "",
              str(p, "parent_correlation") ? `parent: ${str(p, "parent_correlation")}` : "",
            ]
              .filter(Boolean)
              .join(" · "),
          };
        }
        case "llm.request":
          return {
            key: `${e.seq || i}:llm-request`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: "thinking",
            detail: [iterLabel, str(p, "model")].filter(Boolean).join(" · "),
          };
        case "llm.response":
          return {
            key: `${e.seq || i}:llm-response`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: n(p, "tool_calls") ? "planned tools" : "answered",
            detail: [iterLabel, str(p, "stop_reason")].filter(Boolean).join(" · "),
          };
        case "tool.invoked":
          return {
            key: `${e.seq || i}:tool-invoked`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: "using tool",
            detail: [iterLabel, str(p, "tool") || str(p, "name")].filter(Boolean).join(" · "),
          };
        case "tool.result":
          return {
            key: `${e.seq || i}:tool-result`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: p.error ? "tool error" : "observed tool",
            detail: [iterLabel, str(p, "tool") || str(p, "name")].filter(Boolean).join(" · "),
          };
        case "agent.retry":
        case "provider.retry": {
          const next = n(p, "next_attempt");
          const max = n(p, "max_attempts");
          const delay = n(p, "delay_ms");
          const backoff = str(p, "backoff");
          const retryOn = Array.isArray(p.retry_on)
            ? (p.retry_on as unknown[]).map((v) => String(v).trim()).filter(Boolean)
            : [];
          return {
            key: `${e.seq || i}:retry`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: "retrying",
            detail: [
              next != null && max != null ? `attempt ${next}/${max}` : "",
              delay && delay > 0 ? `wait ${retryDelay(delay)}` : "",
              backoff ? `backoff ${backoff}` : "",
              retryOn.length > 0 ? `retry_on ${retryOn.join(",")}` : "",
              clip(str(p, "reason") || str(p, "error"), 100),
            ]
              .filter(Boolean)
              .join(" · "),
          };
        }
        case "task.continued":
          return { key: `${e.seq || i}:continued`, ts: e.ts_unix_ms, kind: e.kind, phase: "continuing", detail: iterLabel };
        case "run.paused":
        case "run.stepped":
          return { key: `${e.seq || i}:paused`, ts: e.ts_unix_ms, kind: e.kind, phase: "paused", detail: iterLabel };
        case "run.resumed":
          return { key: `${e.seq || i}:resumed`, ts: e.ts_unix_ms, kind: e.kind, phase: "resumed", detail: iterLabel };
        case "run.steered":
          return {
            key: `${e.seq || i}:steered`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: "steered",
            detail: clip(str(p, "directive"), 100),
          };
        case "subagent.spawned":
          return {
            key: `${e.seq || i}:subagent-spawned`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: "delegating",
            detail: [
              str(p, "task") ? clip(str(p, "task"), 100) : "",
              str(p, "child_correlation") ? `child: ${str(p, "child_correlation")}` : "",
              n(p, "depth") ? `depth: ${n(p, "depth")}` : "",
              str(p, "agent") ? `agent: ${str(p, "agent")}` : "",
              p.async ? "async" : "",
            ]
              .filter(Boolean)
              .join(" · "),
          };
        case "subagent.completed":
          return {
            key: `${e.seq || i}:subagent-completed`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: p.ok === false ? "delegation failed" : "delegation completed",
            detail: [
              str(p, "child_correlation") ? `child: ${str(p, "child_correlation")}` : "",
              n(p, "chars") ? `${n(p, "chars")?.toLocaleString()} chars` : "",
              str(p, "error") ? clip(str(p, "error"), 100) : "",
              p.async ? "async" : "",
            ]
              .filter(Boolean)
              .join(" · "),
          };
        case "task.completed":
          return { key: `${e.seq || i}:completed`, ts: e.ts_unix_ms, kind: e.kind, phase: "completed" };
        case "task.failed":
          return {
            key: `${e.seq || i}:failed`,
            ts: e.ts_unix_ms,
            kind: e.kind,
            phase: "failed",
            detail: clip(str(p, "reason") || str(p, "error"), 100),
          };
      }
      return null;
    })
    .filter((s): s is Step => !!s);
}

/** Whether the run is still in flight — no terminal event yet. */
export function runIsLive(arc: AgentEvent[]): boolean {
  return !arc.some((e) => e.kind === "task.completed" || e.kind === "task.failed");
}

/** The run's pause state — the latest `run.paused`/`run.resumed` wins. */
export function runPaused(arc: AgentEvent[]): boolean {
  let paused = false;
  for (const e of [...arc].sort((a, b) => num(a.seq) - num(b.seq))) {
    if (e.kind === "run.paused" || e.kind === "run.stepped") paused = true;
    else if (e.kind === "run.resumed") paused = false;
  }
  return paused;
}

/**
 * A remote artifact the run carried — a file that came from a PEER.
 *
 * The browser's own vocabulary: the daemon's artifact list is a different
 * thing (the files this install holds), and a run that read a peer's file is
 * a fact about the RUN, not about this install.
 *
 * The seven fields the artifact itself carries are a NARROWING of the daemon's
 * artifact row (`ArtifactListResponseEntriesItem`) — the same pin the legacy
 * `RemoteArtifact` carries — and the three fields the peer context adds are
 * the browser's own. The size is the daemon's: a peer that did not report one
 * reports zero, and zero reads as "unknown" rather than as "0 B".
 */
export type RemoteArtifact = Pick<
  ArtifactListResponseEntriesItem,
  "id" | "ref" | "name" | "mime" | "kind" | "source" | "size"
> & {
  /** The peer the artifact came from. */
  peer: string;
  /** The run on the peer that carried it. */
  remoteCorrelation: string;
  /** When the peer made it. */
  createdMs?: number;
};

/** The remote artifacts in a run's arc. */
export function remoteArtifactsFromArc(arc: AgentEvent[]): RemoteArtifact[] {
  const out: RemoteArtifact[] = [];
  const seen = new Set<string>();
  for (const e of [...arc].sort((a, b) => num(a.seq) - num(b.seq))) {
    const p = (e.payload || {}) as Record<string, unknown>;
    if (p.phase !== "peer_events_mirrored" || !Array.isArray(p.artifacts)) continue;
    const peer = typeof p.remote_peer === "string" ? p.remote_peer : "";
    const remoteCorrelation = typeof p.remote_correlation === "string" ? p.remote_correlation : "";
    for (const raw of p.artifacts) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      const id = typeof row.id === "string" ? row.id : "";
      if (!id) continue;
      const corr = (typeof row.corr === "string" && row.corr) || remoteCorrelation;
      const key = `${peer}\x00${corr}\x00${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        peer,
        remoteCorrelation: corr,
        id,
        ref: typeof row.ref === "string" ? row.ref : "",
        name: typeof row.name === "string" ? row.name : "",
        mime: typeof row.mime === "string" ? row.mime : "",
        kind: typeof row.kind === "string" ? row.kind : "",
        source: typeof row.source === "string" ? row.source : "",
        // A peer that did not report a size reports zero, and zero is the
        // daemon's "not reported" — `artifactSize` reads it as unknown.
        size: typeof row.size === "number" ? row.size : 0,
        createdMs: typeof row.created_ms === "number" ? row.created_ms : undefined,
      });
    }
  }
  return out;
}

/** The artifact's size, in words. Zero means the peer did not report one. */
function artifactSize(size?: number): string {
  if (size == null || !Number.isFinite(size) || size <= 0) return "unknown";
  if (size < 1024) return `${size} B`;
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 ** 3) return `${(size / 1024 ** 2).toFixed(1)} MB`;
  return `${(size / 1024 ** 3).toFixed(2)} GB`;
}

/** The command that fetches a peer artifact. */
function artifactCommand(a: RemoteArtifact): string {
  return `agt peers artifact-get ${a.peer || "<peer>"} ${a.id} <out_file>`;
}

/** The status word, and the tone it reads as. */
function statusTone(status: string): BadgeTone {
  switch ((status || "").toLowerCase()) {
    case "running":
      return "accent";
    case "completed":
      return "good";
    case "failed":
    case "abandoned":
      return "bad";
    default:
      return "neutral";
  }
}

/**
 * The run detail page.
 *
 * `runId` is the correlation id — the address's payload.
 */
export function RunDetailV2({ runId }: { runId: string }) {
  const { subscribe } = useEvents();
  const ui = useUI();
  const [arc, setArc] = React.useState<AgentEvent[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [intent, setIntent] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [durationMs, setDurationMs] = React.useState(0);
  const fetched = React.useRef(false);

  // The run's own story, read from the JOURNAL — the history the browser's
  // live buffer does not keep. The live events are folded on top, so a run
  // that is still going keeps moving.
  React.useEffect(() => {
    if (fetched.current || !runId) return;
    fetched.current = true;
    getJSON("/api/journal", { correlation_id: runId, limit: "500" })
      .then((d) => {
        setArc((prev) => mergeEvents(prev || [], d.events || []));
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, [runId]);

  React.useEffect(() => {
    if (!runId) return;
    return subscribe((e: AgentEvent) => {
      if (e.correlation_id !== runId) return;
      setArc((prev) => mergeEvents(prev || [], [e]));
    });
  }, [runId, subscribe]);

  // The run's own row in the list — the intent, the status and the duration
  // the daemon reports. They are read from `/api/runs` because the journal
  // does not carry them in one place.
  React.useEffect(() => {
    if (!runId) return;
    let live = true;
    getJSON("/api/runs", { limit: "100" })
      .then((d) => {
        if (!live) return;
        const row = (d.runs || []).find((r: { correlation_id?: string }) => r.correlation_id === runId);
        if (!row) return;
        setIntent(row.intent || "");
        setStatus(row.status || "");
        setDurationMs(row.duration_ms || 0);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [runId]);

  // The run's own summary, derived from its arc. The daemon is the source of
  // truth; this is the browser's reading of it.
  const detail = React.useMemo(() => {
    if (!arc) return null;
    const d = deriveRunDetail(arc);
    return d;
  }, [arc]);

  const steps = React.useMemo(() => (arc ? runSteps(arc) : []), [arc]);
  const artifacts = React.useMemo(() => (arc ? remoteArtifactsFromArc(arc) : []), [arc]);
  const live = arc ? runIsLive(arc) : false;
  const paused = arc ? runPaused(arc) : false;

  const finalStatus = detail?.status || status;
  const title = humanizeIntent(intent) || (arc ? "Run" : "Run");

  return (
    <Page
      icon={History}
      title={title}
      description={runId ? `run ${shortRunId(runId)} — ${runId}` : "this run"}
      width="wide"
      actions={
        <>
          {finalStatus && <Badge tone={statusTone(finalStatus)}>{finalStatus}</Badge>}
          <ButtonLink variant="ghost" size="sm" href="#runs" title="Back to the run list">
            <ArrowLeft className="size-3.5" />
            All runs
          </ButtonLink>
        </>
      }
    >
      {error ? (
        <p
          role="alert"
          className="rounded-control border border-status-bad/40 bg-status-bad/10 px-inline py-field-gap text-xs text-status-bad"
        >
          This run&apos;s history could not be read from the journal: {error}. What is shown below is
          only the part of it this browser has seen.
        </p>
      ) : null}

      {!arc ? (
        <LoadingState label="Run" />
      ) : (
        <>
          <RunSummary detail={detail} durationMs={durationMs} />

          {live && <SteerPanel runId={runId} arc={arc} paused={paused} />}

          <PhasesSection steps={steps} />

          <ToolCallsSection toolCalls={detail?.toolCalls ?? []} />

          {artifacts.length > 0 && <ArtifactsSection artifacts={artifacts} />}

          <RollbackSection runId={runId} />

          <RawEventsSection arc={arc} />
        </>
      )}
    </Page>
  );
}

/**
 * The run's summary — what it was, what it cost, how it ended.
 */
function RunSummary({
  detail,
  durationMs,
}: {
  detail: RunSummaryModel | null;
  durationMs: number;
}) {
  if (!detail) return null;
  const delegations = detail.subagentsSpawned + detail.subagentsCompleted + detail.subagentsFailed;
  return (
    <section className="flex flex-col gap-block">
      <StatGrid>
        <StatTile
          icon={Wrench}
          label="Tool calls"
          value={detail.toolCalls.length}
          tone={detail.toolCalls.length ? "accent" : "muted"}
          hint="how many governed tool calls this run made"
        />
        <StatTile
          icon={CheckCircle2}
          label="Iterations"
          value={detail.iterations || "—"}
          tone="muted"
          hint="how many times the agent went around the loop"
        />
        <StatTile
          icon={ShieldCheck}
          label="Delegations"
          value={delegations || "—"}
          tone="muted"
          hint="how many sub-agents this run spawned"
        />
        <StatTile
          icon={History}
          label="Duration"
          value={durationMs ? `${durationMs}ms` : "—"}
          tone="muted"
          hint="how long the run took, as the daemon measured it"
        />
      </StatGrid>
      <div className="rounded-control border border-line-subtle bg-surface-raised p-inline">
        <dl className="grid gap-field-gap sm:grid-cols-2">
          <StatRow label="Model" value={detail.model || "—"} mono />
          <StatRow label="Status" value={detail.status || "—"} />
          <StatRow
            label="Tokens"
            value={
              detail.hasBudget
                ? `${detail.inputTokens.toLocaleString()} in / ${detail.outputTokens.toLocaleString()} out${
                    detail.cachedTokens ? ` (${detail.cachedTokens.toLocaleString()} cached)` : ""
                  }`
                : "—"
            }
          />
          <StatRow label="Cost" value={detail.hasBudget ? money(detail.costMicrocents) : "—"} />
        </dl>
      </div>
      {detail.answer && (
        <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {detail.status === "failed" ? "Error" : "Final answer"}
          </h2>
          <p className="mt-field-gap whitespace-pre-wrap break-words text-sm text-ink-primary">
            {clip(detail.answer, 600)}
          </p>
        </section>
      )}
    </section>
  );
}

/** The run's summary, as the browser derives it from the arc. */
interface RunSummaryModel {
  model?: string;
  iterations: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costMicrocents: number;
  hasBudget: boolean;
  subagentsSpawned: number;
  subagentsCompleted: number;
  subagentsFailed: number;
  status?: string;
  answer?: string;
  toolCalls: ToolCall[];
}

/**
 * The run's summary, derived from its arc.
 *
 * It is the same fold the legacy detail used (`lib/rundetail.ts`), re-derived
 * here because the legacy module is a LEGACY surface: importing it would pull
 * the legacy widgets into the V2 chunk. The rules are the same — later events
 * win, tool calls are grouped by call id.
 */
function deriveRunDetail(arc: AgentEvent[]): RunSummaryModel {
  const d: RunSummaryModel = {
    iterations: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    costMicrocents: 0,
    hasBudget: false,
    subagentsSpawned: 0,
    subagentsCompleted: 0,
    subagentsFailed: 0,
    toolCalls: [],
  };
  const byCall = new Map<string, ToolCall>();
  const call = (id: string): ToolCall => {
    let c = byCall.get(id);
    if (!c) {
      c = { callId: id, tool: "" };
      byCall.set(id, c);
    }
    return c;
  };
  for (const e of [...arc].sort((a, b) => num(a.seq) - num(b.seq))) {
    const p = (e.payload || {}) as Record<string, unknown>;
    switch (e.kind) {
      case "llm.request":
      case "llm.response":
        d.iterations = Math.max(d.iterations, num(p.iter) + 1);
        if (p.model) d.model = String(p.model);
        break;
      case "budget.consumed":
        d.hasBudget = true;
        d.costMicrocents += num(p.cost_microcents);
        d.inputTokens += num(p.input_tokens);
        d.outputTokens += num(p.output_tokens);
        d.cachedTokens += num(p.cached_input_tokens);
        if (p.model && !d.model) d.model = String(p.model);
        break;
      case "policy.decision": {
        const c = call(String(p.call_id || ""));
        if (p.tool) c.tool = String(p.tool);
        if (p.capability) c.capability = String(p.capability);
        c.allow = !!p.allow;
        c.hardDenied = !!p.hard_denied;
        break;
      }
      case "tool.invoked": {
        const c = call(String(p.call_id || ""));
        if (p.tool) c.tool = String(p.tool);
        if (p.input != null) c.input = typeof p.input === "string" ? p.input : JSON.stringify(p.input);
        break;
      }
      case "tool.result": {
        const c = call(String(p.call_id || ""));
        if (p.tool) c.tool = String(p.tool);
        c.error = !!p.error;
        if (p.output != null) c.output = String(p.output);
        break;
      }
      case "subagent.spawned":
        d.subagentsSpawned++;
        break;
      case "subagent.completed":
        if (p.ok === false) d.subagentsFailed++;
        else d.subagentsCompleted++;
        break;
      case "task.completed":
        d.status = "completed";
        if (p.answer != null) d.answer = String(p.answer);
        break;
      case "task.failed":
        d.status = "failed";
        if (p.error != null) d.answer = String(p.error);
        break;
    }
  }
  d.toolCalls = [...byCall.values()].filter((c) => c.callId !== "" || c.tool !== "");
  return d;
}

/**
 * The steer controls — the cockpit for a run that is still in flight.
 *
 * The state is derived from the run's OWN event arc, so the panel agrees with
 * the daemon no matter who issued the action: a pause issued from the CLI
 * shows up here on the next event.
 */
function SteerPanel({
  runId,
  arc,
  paused,
}: {
  runId: string;
  arc: AgentEvent[];
  paused: boolean;
}) {
  const ui = useUI();
  const [directive, setDirective] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  // The destructive action arms on the first click and fires on the second —
  // it kills the run for good, so one stray click must not do it.
  const [confirmingCancel, setConfirmingCancel] = React.useState(false);

  async function act(path: "/api/run/pause" | "/api/run/resume" | "/api/run/step", params?: Record<string, string>) {
    setBusy(true);
    setErr(null);
    try {
      await postAction(path, { correlation: runId, ...params });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const d = directive.trim();
    if (!d) return;
    setBusy(true);
    setErr(null);
    try {
      await postAction("/api/run/steer", { correlation: runId, directive: d });
      setDirective("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelRun() {
    if (!confirmingCancel) {
      setConfirmingCancel(true);
      return;
    }
    setConfirmingCancel(false);
    setBusy(true);
    setErr(null);
    try {
      await postAction("/api/cancel_run", { correlation: runId });
      ui.toast("Run cancelled", "success");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-control border border-accent/40 bg-accent/5 p-inline">
      <header className="flex items-center gap-field-gap">
        <Navigation className="size-3.5 text-accent" />
        <h2 className="text-xs font-semibold uppercase tracking-wider text-accent">Steer this run</h2>
        {paused && <Badge tone="warn">paused</Badge>}
        <span className="ml-auto text-[11px] text-ink-muted">{arc.length} events so far</span>
      </header>

      <div className="mt-field-gap flex flex-wrap items-center gap-field-gap">
        {paused ? (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void act("/api/run/resume")}>
            <Play className="size-3.5" /> Resume
          </Button>
        ) : (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void act("/api/run/pause")}>
            <Pause className="size-3.5" /> Pause
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void act("/api/run/step")}
          title="Run exactly one more iteration, then pause"
        >
          <StepForward className="size-3.5" /> Step
        </Button>
        <Button
          variant={confirmingCancel ? "danger" : "ghost"}
          size="sm"
          disabled={busy}
          onClick={() => void cancelRun()}
          onBlur={() => setConfirmingCancel(false)}
          title="Cancel this run (stops it for good, without halting the kernel)"
          className={cn(confirmingCancel ? "bg-status-bad text-ink-inverted" : "text-status-bad")}
        >
          <OctagonX className="size-3.5" /> {confirmingCancel ? "Confirm cancel" : "Cancel"}
        </Button>
      </div>

      <div className="mt-field-gap flex items-center gap-field-gap">
        <label htmlFor="v2-run-directive" className="sr-only">
          Inject a directive into this run
        </label>
        <input
          id="v2-run-directive"
          value={directive}
          onChange={(e) => setDirective(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void send()}
          placeholder="Inject a directive — e.g. focus on the database schema"
          disabled={busy}
          className={cn(
            "h-7 flex-1 rounded-control border border-line-default bg-surface-raised px-row-gap text-xs text-ink-primary",
            "outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-50",
          )}
        />
        <Button
          variant="primary"
          size="sm"
          disabled={busy || directive.trim() === ""}
          onClick={() => void send()}
        >
          <Send className="size-3.5" /> Send
        </Button>
      </div>

      {err && (
        <p role="alert" className="mt-field-gap text-xs text-status-bad">
          {err}
        </p>
      )}
    </section>
  );
}

/**
 * The phases — the run's ordered story.
 *
 * One line per step: WHEN, which lane the step belongs to, what the phase
 * was, and the detail it carried. The lane dot is the same vocabulary the
 * Timeline uses, so the two surfaces read alike.
 */
function PhasesSection({ steps }: { steps: Step[] }) {
  if (steps.length === 0) {
    return (
      <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Phases</h2>
        <p className="mt-field-gap text-sm text-ink-muted">This run has no journalled steps.</p>
      </section>
    );
  }
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
      <header className="flex items-center justify-between gap-field-gap">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Phases</h2>
        <span className="text-[11px] text-ink-muted">{steps.length} steps</span>
      </header>
      <ol className="mt-field-gap flex flex-col gap-px">
        {steps.map((s) => {
          const lane = laneOf({ kind: s.kind });
          const tone = toneOf(s.kind);
          return (
            <li
              key={s.key}
              className={cn(
                "flex items-start gap-field-gap rounded-control px-row-gap py-field-gap text-sm",
                tone === "bad" && "bg-status-bad/5",
              )}
            >
              <span className="w-16 shrink-0 pt-0.5 font-mono text-[11px] text-ink-muted">
                {fmtTime(s.ts)}
              </span>
              <span
                className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", LANE_DOT[lane] ?? LANE_DOT.other)}
                title={LANES.find((l) => l.id === lane)?.label}
              />
              <span className="w-40 shrink-0 truncate text-ink-primary">{s.phase}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-ink-muted">
                {s.detail || s.kind}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * The tool calls — every governed call, with the policy's verdict.
 *
 * The verdict is the POINT: a run that called a tool and was denied reads
 * differently from one that called it and was allowed. The arguments and the
 * result are one click away, so an autonomous run (a schedule, a standing
 * order) is inspectable here even though it never appeared in Chat.
 */
function ToolCallsSection({ toolCalls }: { toolCalls: ToolCall[] }) {
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
      <header className="flex items-center justify-between gap-field-gap">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
          Tool calls ({toolCalls.length})
        </h2>
      </header>
      {toolCalls.length === 0 ? (
        <p className="mt-field-gap text-sm text-ink-muted">This run made no tool calls.</p>
      ) : (
        <ul className="mt-field-gap flex flex-col gap-px">
          {toolCalls.map((c, i) => (
            <ToolCallRow key={c.callId || i} c={c} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** One tool call, with its verdict and its trace. */
function ToolCallRow({ c }: { c: ToolCall }) {
  const [open, setOpen] = React.useState(false);
  const hasDetail = !!c.input || !!c.output;
  return (
    <li className="rounded-control border border-line-subtle bg-surface-sunken px-row-gap py-field-gap">
      <button
        type="button"
        onClick={() => hasDetail && setOpen((o) => !o)}
        aria-expanded={hasDetail ? open : undefined}
        className={cn(
          "flex w-full items-center gap-field-gap text-left text-sm",
          !hasDetail && "cursor-default",
          "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
        )}
      >
        {hasDetail ? (
          open ? (
            <ChevronDown className="size-3.5 shrink-0 text-ink-muted" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-ink-muted" />
          )
        ) : (
          <Wrench className="size-3.5 shrink-0 text-ink-muted" />
        )}
        <span className="font-medium text-ink-primary">{c.tool || "tool"}</span>
        {c.capability && <Badge tone="accent">{c.capability}</Badge>}
        {c.allow === false ? (
          <Badge tone="bad">
            <ShieldX className="mr-1 size-3" />
            {c.hardDenied ? "hard-denied" : "denied"}
          </Badge>
        ) : (
          <Badge tone="good">
            <ShieldCheck className="mr-1 size-3" />
            allowed
          </Badge>
        )}
        {c.error && <Badge tone="bad">error</Badge>}
        {!open && c.output && <span className="truncate text-xs text-ink-muted">{clip(c.output, 100)}</span>}
      </button>
      {open && hasDetail && (
        <div className="mt-field-gap grid gap-field-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
          {c.input && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Arguments</h3>
              <JsonView data={parseMaybeJson(c.input)} className="mt-field-gap" />
            </div>
          )}
          {c.output && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {c.error ? "Error" : "Result"}
              </h3>
              <JsonView data={parseMaybeJson(c.output)} className="mt-field-gap" />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * A tool's argument or result, parsed when it is JSON.
 *
 * The daemon journals these as JSON text; printing it raw would show the
 * escaped form, which is unreadable. When it does not parse, the raw text is
 * what there is.
 */
function parseMaybeJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return text;
  try {
    return JSON.parse(trimmed);
  } catch {
    return text;
  }
}

/** The remote artifacts the run carried — files that came from a peer. */
function ArtifactsSection({ artifacts }: { artifacts: RemoteArtifact[] }) {
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
      <header className="flex items-center justify-between gap-field-gap">
        <h2 className="flex items-center gap-field-gap text-xs font-semibold uppercase tracking-wider text-ink-muted">
          <Download className="size-3.5 text-accent" />
          Remote artifacts ({artifacts.length})
        </h2>
      </header>
      <ul className="mt-field-gap flex flex-col gap-field-gap">
        {artifacts.slice(0, 12).map((a) => (
          <li
            key={`${a.peer}:${a.remoteCorrelation}:${a.id}`}
            className="rounded-control border border-line-subtle bg-surface-sunken px-row-gap py-field-gap text-xs"
          >
            <div className="flex min-w-0 items-center gap-field-gap">
              <span className="min-w-0 flex-1 truncate font-medium text-ink-primary">
                {a.name || a.id}
              </span>
              <Badge tone="accent">{a.peer || "peer"}</Badge>
              <CopyCommandButton command={artifactCommand(a)} />
            </div>
            <div className="mt-field-gap flex flex-wrap items-center gap-x-row-gap gap-y-field-gap text-ink-muted">
              <span>{a.kind || "artifact"}</span>
              <span>{artifactSize(a.size)}</span>
              {a.mime && <span>{a.mime}</span>}
              {a.remoteCorrelation && <span className="font-mono">{a.remoteCorrelation}</span>}
            </div>
          </li>
        ))}
      </ul>
      {artifacts.length > 12 && (
        <p className="mt-field-gap text-xs text-ink-muted">
          {artifacts.length - 12} more remote artifact(s)
        </p>
      )}
    </section>
  );
}

/** A button that copies a command to the clipboard. */
function CopyCommandButton({ command }: { command: string }) {
  const [copied, setCopied] = React.useState(false);
  async function copy() {
    try {
      await navigator.clipboard?.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button
      type="button"
      onClick={() => void copy()}
      title={copied ? "Copied" : "Copy artifact-get command"}
      aria-label="Copy artifact-get command"
      className={cn(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-control border border-line-default text-ink-muted",
        "outline-none transition-colors hover:border-accent hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring",
      )}
    >
      <Copy className={cn("size-3.5", copied && "text-status-good")} />
    </button>
  );
}

/**
 * The rollback drawer — the checkpoints the daemon took for this run.
 *
 * Applying a checkpoint is a ONE-SHOT: it cannot be undone, and the daemon
 * says so in the confirmation. The audit-only rows (the ones the daemon
 * recorded but cannot restore) are marked as such, because a checkpoint that
 * reads like a button and does nothing is a trap.
 */
function RollbackSection({ runId }: { runId: string }) {
  const ui = useUI();
  const [open, setOpen] = React.useState(false);
  const [checkpoints, setCheckpoints] = React.useState<
    {
      id: string;
      kind: string;
      action?: string;
      subject_id?: string;
      subject_name?: string;
      created_ms?: number;
      applied_ms?: number;
      before?: Record<string, unknown>;
    }[]
  >([]);
  const [loading, setLoading] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    if (!runId) return;
    setLoading(true);
    setErr(null);
    try {
      const data = await getJSON("/api/rollback/checkpoints", { run_id: runId });
      setCheckpoints(data.checkpoints || []);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [runId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const unapplied = checkpoints.filter((c) => !c.applied_ms && !auditReason(c)).length;

  async function apply(cp: (typeof checkpoints)[number]) {
    const reason = auditReason(cp);
    if (cp.applied_ms || reason) return;
    const ok = await ui.confirm({
      title: "Apply rollback checkpoint?",
      message: "Restore the checkpointed state over the current state.",
      target: rollbackSubject(cp),
      impact: `${restoreText(cp)} from checkpoint ${cp.id}.`,
      recovery:
        "A checkpoint can be applied only once. Capture the current state separately if this rollback may need to be undone.",
      confirmLabel: "Apply rollback",
      danger: true,
    });
    if (!ok) return;
    setBusyId(cp.id);
    try {
      await postJSON("/api/rollback/apply", { id: cp.id });
      ui.toast("Rollback applied", "success");
      await load();
    } catch (e) {
      ui.toast(`Rollback failed: ${(e as Error).message}`, "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="overflow-hidden rounded-control border border-line-subtle bg-surface-raised">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-field-gap px-inline py-inline text-left text-xs",
          "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
        )}
      >
        {open ? (
          <ChevronDown className="size-3.5 text-ink-muted" />
        ) : (
          <ChevronRight className="size-3.5 text-ink-muted" />
        )}
        <RotateCcw className="size-3.5 text-accent" />
        <span className="font-semibold uppercase tracking-wider text-ink-muted">Rollback</span>
        <Badge tone={unapplied ? "accent" : "neutral"}>{unapplied}</Badge>
        {loading && <span className="text-ink-muted">loading…</span>}
      </button>
      {open && (
        <div className="border-t border-line-subtle px-inline py-inline">
          {err ? (
            <p role="alert" className="text-xs text-status-bad">
              {err}
            </p>
          ) : checkpoints.length === 0 ? (
            <p className="text-sm text-ink-muted">No checkpoints for this run.</p>
          ) : (
            <ul className="flex flex-col gap-field-gap">
              {checkpoints.map((cp) => {
                const reason = auditReason(cp);
                const applied = !!cp.applied_ms;
                return (
                  <li
                    key={cp.id}
                    className="rounded-control border border-line-subtle bg-surface-sunken px-row-gap py-field-gap text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-field-gap">
                      <History className="size-3.5 text-ink-muted" />
                      <span className="min-w-0 flex-1 truncate font-medium text-ink-primary">
                        {rollbackSubject(cp)}
                      </span>
                      <Badge tone={cp.kind === "file.snapshot" ? "good" : "accent"}>{cp.kind}</Badge>
                      {reason && <Badge tone="warn">audit only</Badge>}
                      {applied && <Badge tone="good">applied</Badge>}
                    </div>
                    <div className="mt-field-gap flex flex-wrap items-center gap-x-row-gap gap-y-field-gap text-ink-muted">
                      <span>{cp.action || "checkpoint"}</span>
                      <span>{restoreText(cp)}</span>
                      {cp.created_ms ? <span>{fmtTime(cp.created_ms)}</span> : null}
                      {reason && <span className="text-status-warn">{reason}</span>}
                    </div>
                    <div className="mt-field-gap flex justify-end">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={applied || !!reason || busyId === cp.id}
                        onClick={() => void apply(cp)}
                      >
                        <RotateCcw className={cn("size-3.5", busyId === cp.id && "animate-spin")} />
                        Apply
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** The checkpoint's subject — a name when it has one, an id otherwise. */
function rollbackSubject(cp: { subject_name?: string; subject_id?: string; id: string }): string {
  if (cp.subject_name) return cp.subject_name;
  return cp.subject_id ? clip(cp.subject_id, 40) : cp.id;
}

/** What applying the checkpoint would do, in words. */
function restoreText(cp: { kind: string; before?: Record<string, unknown> }): string {
  const before = cp.before || {};
  if (typeof before.status === "string") return `status -> ${before.status}`;
  if (cp.kind === "workflow.snapshot") return "workflow snapshot";
  if (cp.kind === "file.snapshot") {
    return before.exists === false ? "remove created file" : "file content snapshot";
  }
  if (cp.kind === "config.setting") {
    if (before.rollbackable === false) return "audit only";
    return before.set === false ? "config -> unset" : "config -> previous value";
  }
  return cp.kind;
}

/** Why a checkpoint can only be audited, not applied. */
function auditReason(cp: { before?: Record<string, unknown> }): string {
  const reason = cp.before?.non_rollbackable_reason;
  return typeof reason === "string" ? reason : "";
}

/**
 * The raw events — the run's arc, one row per event.
 *
 * This is the bottom of the page because it is the bottom of the drill-down:
 * the summary, the phases and the tool calls are what an operator reads; the
 * raw journal is what they check when they do not believe the summary.
 */
function RawEventsSection({ arc }: { arc: AgentEvent[] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <section className="overflow-hidden rounded-control border border-line-subtle bg-surface-raised">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-field-gap px-inline py-inline text-left text-xs",
          "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
        )}
      >
        {open ? (
          <ChevronDown className="size-3.5 text-ink-muted" />
        ) : (
          <ChevronRight className="size-3.5 text-ink-muted" />
        )}
        <span className="font-semibold uppercase tracking-wider text-ink-muted">
          Raw events ({arc.length})
        </span>
      </button>
      {open &&
        (arc.length ? (
          <ul className="flex flex-col gap-px border-t border-line-subtle px-inline py-field-gap text-xs">
            {[...arc]
              .sort((a, b) => num(a.seq) - num(b.seq))
              .map((e, i) => (
                <li key={e.id || i} className="flex items-center gap-field-gap">
                  <span className="w-16 shrink-0 font-mono text-ink-muted">{fmtTime(e.ts_unix_ms)}</span>
                  <span className="w-40 shrink-0 truncate font-mono text-ink-secondary">{e.kind || "?"}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-muted">{summarize(e)}</span>
                </li>
              ))}
          </ul>
        ) : (
          <div className="border-t border-line-subtle px-inline py-inline">
            <EmptyState icon={History} title="No events" description="This run journalled nothing." />
          </div>
        ))}
    </section>
  );
}
