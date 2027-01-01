// One run: what was asked, the answer, the way to it, and behind folds the machinery.
//
// The story comes from the journal, because the browser keeps only the last events it
// received itself; live events are laid on top, so a run that still goes keeps moving.
import * as React from "react";
import { ArrowLeft, Pause, Play, StepForward } from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import type { ArtifactListResponseEntriesItem, RollbackCheckpointsResponseCheckpointsItem, RunsListResponseRunsItem } from "@/app/api/types.generated";
import { useEvents, type AgentEvent } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import { bytes, money } from "@/app/format";
import { clip, fmtTime } from "@/app/utils";
import { Face } from "@/components/Face";
import { Markdown } from "@/components/Markdown";
import { useUI } from "@/components/feedback";
import { Badge, Button, ButtonLink } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Input } from "@/components/ui/v2/input";
import { JsonView } from "@/components/ui/v2/json";
import { ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { DetailRow } from "@/components/ui/v2/rows";
import { humanizeIntent } from "@/lib/intent";
import { RUN_EVENTS_LIMIT, deriveDetail, mergeEvents, type RunDetail, type ToolCall } from "@/lib/rundetail";
import { useAgents, useNow } from "./people";
import { Steps } from "./steps";
import { inOrder, plainly, runBadge, runIsLive, runPaused, storyOf } from "./story";
import { listed, moment, plural, sentence, took } from "./words";

/** A file a run brought from another node. Zero for `size` means that the node did not say. */
export type RemoteArtifact = Pick<ArtifactListResponseEntriesItem, "id" | "ref" | "name" | "mime" | "kind" | "source" | "size"> & {
  peer: string;
  /** The run on the other node. */
  remoteCorrelation: string;
  createdMs?: number;
};

export function remoteArtifactsFromArc(arc: AgentEvent[]): RemoteArtifact[] {
  const out = new Map<string, RemoteArtifact>();
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  for (const e of inOrder(arc)) {
    const p = (e.payload || {}) as Record<string, unknown>;
    if (p.phase !== "peer_events_mirrored" || !Array.isArray(p.artifacts)) continue;
    const peer = text(p.remote_peer);
    for (const raw of p.artifacts) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      const id = text(row.id);
      if (!id) continue;
      const remoteCorrelation = text(row.corr) || text(p.remote_correlation);
      const key = [peer, remoteCorrelation, id].join("\x00");
      if (out.has(key)) continue;
      out.set(key, {
        peer,
        remoteCorrelation,
        id,
        ref: text(row.ref),
        name: text(row.name),
        mime: text(row.mime),
        kind: text(row.kind),
        source: text(row.source),
        size: typeof row.size === "number" ? row.size : 0,
        createdMs: typeof row.created_ms === "number" ? row.created_ms : undefined,
      });
    }
  }
  return [...out.values()];
}

type RunRow = Pick<RunsListResponseRunsItem, "intent" | "status" | "duration_ms" | "agent" | "started_unix_ms" | "reason" | "error">;

export function RunDetailV2({ runId }: { runId: string }) {
  // A new address is a new page: nothing of the last run may stay on it.
  return <Run key={runId} runId={runId} />;
}

function Run({ runId }: { runId: string }) {
  const { subscribe } = useEvents();
  const agents = useAgents();
  const now = useNow();
  const [arc, setArc] = React.useState<AgentEvent[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [row, setRow] = React.useState<RunRow | null>(null);

  const load = React.useCallback(() => {
    getJSON("/api/journal", { correlation_id: runId, limit: RUN_EVENTS_LIMIT })
      .then((d) => {
        setArc((prev) => mergeEvents(prev || [], d.events || []));
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [runId]);
  React.useEffect(load, [load]);
  useCaughtUp(load);

  React.useEffect(
    () =>
      subscribe((e: AgentEvent) => {
        if (e.correlation_id === runId) setArc((prev) => mergeEvents(prev || [], [e]));
      }),
    [runId, subscribe],
  );

  // The list knows the agent and the time it took. It holds only the latest runs, so
  // everything this page needs from it has a fallback in the events.
  React.useEffect(() => {
    let stopped = false;
    getJSON("/api/runs", { limit: "100" })
      .then((d) => {
        const found = (d.runs || []).find((r) => r.correlation_id === runId);
        if (!stopped && found) setRow(found);
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [runId]);

  const events = React.useMemo(() => inOrder(arc ?? []), [arc]);
  const detail = React.useMemo(() => deriveDetail(events), [events]);
  const story = React.useMemo(() => storyOf(events), [events]);
  const artifacts = React.useMemo(() => remoteArtifactsFromArc(events), [events]);

  const status = detail.status || (events.some((e) => e.kind === "task.abandoned") ? "abandoned" : row?.status) || "";
  const live = runIsLive(events) && (status === "" || status === "running" || status === "paused");
  const paused = runPaused(events);
  const badge = runBadge(live && paused ? "paused" : status || (live ? "running" : ""));

  const intent = row?.intent || String(events.find((e) => e.kind === "task.received")?.payload?.intent ?? "");
  const title = humanizeIntent(intent);
  const slug = row?.agent ?? "";
  const startedMs = row?.started_unix_ms || events[0]?.ts_unix_ms;
  const lastMs = events[events.length - 1]?.ts_unix_ms;
  const durationMs = row?.duration_ms || (!live && startedMs && lastMs ? lastMs - startedMs : 0);
  const failed = badge?.tone === "bad";
  const why = detail.status === "failed" ? detail.answer : failed ? row?.error || row?.reason : "";

  return (
    <Page className="gap-section">
      <header className="pt-inline">
        <ButtonLink variant="ghost" size="sm" href="#runs" className="-ml-row-gap">
          <ArrowLeft className="size-4" />
          All runs
        </ButtonLink>
        <div className="mt-inline flex items-start gap-inline">
          <Face slug={slug || "agezt"} mood={live ? "working" : failed ? "trouble" : "idle"} size={48} />
          <div className="min-w-0">
            <h1 className="line-clamp-4 max-w-prose break-words text-2xl font-semibold text-ink-primary">
              {title || (arc ? "A run without a description" : "Run")}
            </h1>
            <p className="mt-field-gap flex flex-wrap items-center gap-x-row-gap gap-y-1 text-base text-ink-muted">
              <span>
                {/* Without the list nobody says whose run it is, so nothing is claimed. */}
                {listed([row ? agents.name(slug) : "", startedMs ? moment(startedMs, now) : ""].filter(Boolean)).replace(" and ", ", ")}
                {durationMs && !live ? `, took ${took(durationMs)}` : ""}
              </span>
              {badge && <Badge tone={badge.tone}>{badge.word}</Badge>}
            </p>
          </div>
        </div>
      </header>

      {error && arc && (
        <p role="alert" className="rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
          The history of this run could not be read ({error}). Below is only the part this browser has seen.
        </p>
      )}

      {!arc ? (
        error ? (
          <ErrorState title="The history of this run could not be read" message={error} onRetry={load} />
        ) : (
          <LoadingState label="the run" />
        )
      ) : (
        <>
          {why ? (
            <Section title="Why it failed">
              <p className="max-w-prose whitespace-pre-wrap break-words text-base text-ink-primary">{why}</p>
            </Section>
          ) : (
            detail.answer &&
            detail.status !== "failed" && (
              <Section title="The answer">
                <Markdown source={detail.answer} className="max-w-prose break-words text-base text-ink-primary [&>:first-child]:mt-0" />
              </Section>
            )
          )}

          {intent.trim() !== title && intent.trim() !== "" && (
            <Disclosure summary="The whole request">
              <p className="max-w-prose whitespace-pre-wrap break-words px-field-gap text-sm text-ink-secondary">{intent}</p>
            </Disclosure>
          )}

          {live && <StepIn runId={runId} paused={paused} />}

          <Section title="How it went">
            {story.length === 0 ? (
              <p className="text-sm text-ink-muted">Nothing was recorded for this run.</p>
            ) : (
              <Steps steps={story} className="max-w-prose" />
            )}
          </Section>

          {artifacts.length > 0 && <RemoteFiles artifacts={artifacts} />}

          <div className="flex flex-col gap-field-gap">
            <Disclosure summary={`Tool calls (${detail.toolCalls.length})`}>
              {detail.toolCalls.length === 0 ? (
                <p className="px-field-gap text-sm text-ink-muted">This run used no tools.</p>
              ) : (
                <ul aria-label="Tool calls" className="divide-y divide-line-subtle px-field-gap">
                  {detail.toolCalls.map((c, i) => (
                    <ToolCallRow key={c.callId || i} call={c} />
                  ))}
                </ul>
              )}
            </Disclosure>
            <SavedStates runId={runId} />
            <Disclosure summary="Technical details">
              <Technical runId={runId} detail={detail} status={status} />
            </Disclosure>
            <AllEvents events={events} />
          </div>
        </>
      )}
    </Page>
  );
}

function Technical({ runId, detail: d, status }: { runId: string; detail: RunDetail; status: string }) {
  const helpers = [
    d.subagentsSpawned && `${d.subagentsSpawned} asked`,
    d.subagentsCompleted && `${d.subagentsCompleted} finished`,
    d.subagentsFailed && `${d.subagentsFailed} failed`,
  ].filter(Boolean) as string[];
  return (
    <div className="grid gap-field-gap px-field-gap">
      <DetailRow label="Run ID" value={<code className="break-all font-mono">{runId}</code>} />
      <DetailRow label="Status" value={status} />
      <DetailRow label="Model" value={d.model && <code className="font-mono">{d.model}</code>} />
      <DetailRow label="Rounds" value={d.iterations || undefined} />
      <DetailRow label="Helpers" value={listed(helpers)} />
      <DetailRow label="Cost" value={d.hasBudget ? money(d.costMicrocents) : "Not recorded"} />
      {d.hasBudget && (
        <DetailRow
          label="Tokens"
          value={`${d.inputTokens.toLocaleString("en")} read${d.cachedTokens ? ` (${d.cachedTokens.toLocaleString("en")} from the cache)` : ""}, ${d.outputTokens.toLocaleString("en")} written`}
        />
      )}
    </div>
  );
}

/** Steering a run that still goes. */
function StepIn({ runId, paused }: { runId: string; paused: boolean }) {
  const ui = useUI();
  const inputId = React.useId();
  const [directive, setDirective] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  // Stopping is for good, so the first press only asks.
  const [sure, setSure] = React.useState(false);

  async function act(path: "/api/run/pause" | "/api/run/resume" | "/api/run/step" | "/api/run/steer" | "/api/cancel_run", more?: Record<string, string>) {
    setBusy(true);
    setErr(null);
    try {
      await postAction(path, { correlation: runId, ...more });
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function say(e: React.FormEvent) {
    e.preventDefault();
    const text = directive.trim();
    if (text && (await act("/api/run/steer", { directive: text }))) setDirective("");
  }

  async function stop() {
    if (!sure) return setSure(true);
    setSure(false);
    if (await act("/api/cancel_run")) ui.toast("Run stopped", "success");
  }

  return (
    <Section title="Step in">
      <form onSubmit={(e) => void say(e)} className="flex max-w-prose items-center gap-field-gap">
        <label htmlFor={inputId} className="sr-only">
          Tell this run something
        </label>
        <Input
          id={inputId}
          value={directive}
          onChange={(e) => setDirective(e.target.value)}
          placeholder="For example: only look at the database"
          disabled={busy}
          autoComplete="off"
        />
        <Button type="submit" variant="primary" disabled={busy || !directive.trim()}>
          Tell it
        </Button>
      </form>
      <div className="flex flex-wrap items-center gap-field-gap">
        {paused ? (
          <Button size="sm" disabled={busy} onClick={() => void act("/api/run/resume")}>
            <Play className="size-3.5" /> Go on
          </Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => void act("/api/run/pause")}>
            <Pause className="size-3.5" /> Pause
          </Button>
        )}
        <Button size="sm" disabled={busy} onClick={() => void act("/api/run/step")} title="Do exactly one more round, then pause">
          <StepForward className="size-3.5" /> One step
        </Button>
        <Button size="sm" variant="danger" disabled={busy} onClick={() => void stop()} onBlur={() => setSure(false)}>
          {sure ? "Yes, stop it for good" : "Stop"}
        </Button>
      </div>
      {err && (
        <p role="alert" className="text-sm text-status-bad">
          {err}
        </p>
      )}
    </Section>
  );
}

/** One tool call. What it was given and gave back show when it is opened. */
function ToolCallRow({ call: c }: { call: ToolCall }) {
  const refused = c.allow === false;
  return (
    <li className="py-field-gap">
      <Disclosure
        summary={
          <span className="flex min-w-0 items-center gap-row-gap">
            <span className="shrink-0">{c.tool || "Tool"}</span>
            {refused && <Badge tone="bad">{c.hardDenied ? "Forbidden" : "Not allowed"}</Badge>}
            {c.error && <Badge tone="bad">Failed</Badge>}
            {c.input && <code className="min-w-0 truncate font-mono text-xs font-normal text-ink-muted">{clip(c.input, 160)}</code>}
          </span>
        }
      >
        <div className="grid gap-row-gap px-field-gap pb-field-gap">
          <p className="text-sm text-ink-muted">
            {refused
              ? c.hardDenied
                ? "A rule that nobody can answer yes to forbids this."
                : "The policy did not allow it."
              : c.allow
                ? "The policy allowed it."
                : "The policy's answer was not recorded."}
            {c.capability && (
              <>
                {" "}
                It counts as <code className="font-mono text-xs">{c.capability}</code>.
              </>
            )}
          </p>
          {c.input && <Payload title="What it was given" text={c.input} />}
          {c.output && <Payload title={c.error ? "The error" : "What it gave back"} text={c.output} />}
        </div>
      </Disclosure>
    </li>
  );
}

function Payload({ title, text }: { title: string; text: string }) {
  return (
    <div className="min-w-0">
      <h3 className="text-xs font-medium text-ink-muted">{title}</h3>
      <div className="mt-1 max-h-96 overflow-auto rounded-control bg-surface-sunken p-row-gap">
        <Data text={text} />
      </div>
    </div>
  );
}

/** The daemon keeps these as text; JSON among them is read easier as a tree. */
function Data({ text }: { text: string }) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return <JsonView data={JSON.parse(trimmed)} />;
    } catch {
      // Not JSON after all.
    }
  }
  return <pre className="whitespace-pre-wrap break-words font-mono text-xs text-ink-secondary">{text}</pre>;
}

const FILES = 12;

function RemoteFiles({ artifacts }: { artifacts: RemoteArtifact[] }) {
  return (
    <Section title="Files from other nodes">
      <p className="max-w-prose text-sm text-ink-muted">They stay where they were made. The command fetches one to this computer.</p>
      <ul className="divide-y divide-line-subtle">
        {artifacts.slice(0, FILES).map((a) => (
          <li key={`${a.peer}:${a.remoteCorrelation}:${a.id}`} className="flex flex-wrap items-center justify-between gap-field-gap py-inline">
            <div className="min-w-0">
              <p className="break-words text-sm font-medium text-ink-primary">{a.name || a.id}</p>
              <p className="break-words text-xs text-ink-muted">
                {[`From ${a.peer || "another node"}`, a.size > 0 ? bytes(a.size) : "size not known", a.mime || a.kind].filter(Boolean).join(", ")}
                {a.remoteCorrelation && (
                  <>
                    , run ID there <code className="font-mono">{a.remoteCorrelation}</code>
                  </>
                )}
              </p>
            </div>
            <CopyCommand command={`agt peers artifact-get ${a.peer || "<peer>"} ${a.id} <out_file>`} />
          </li>
        ))}
      </ul>
      {artifacts.length > FILES && <p className="text-sm text-ink-muted">And {plural(artifacts.length - FILES, "more file")}.</p>}
    </Section>
  );
}

function CopyCommand({ command }: { command: string }) {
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
    <Button size="sm" onClick={() => void copy()} title={command}>
      {copied ? "Copied" : "Copy the command"}
    </Button>
  );
}

type Checkpoint = RollbackCheckpointsResponseCheckpointsItem;

/** What was there before the run changed it, and the way back to it. */
function SavedStates({ runId }: { runId: string }) {
  const ui = useUI();
  const now = useNow();
  const [states, setStates] = React.useState<Checkpoint[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setErr(null);
    try {
      const data = await getJSON("/api/rollback/checkpoints", { run_id: runId });
      setStates(data.checkpoints || []);
      setLoaded(true);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [runId]);
  React.useEffect(() => void load(), [load]);

  async function apply(cp: Checkpoint) {
    if (cp.applied_ms || onlyRecorded(cp)) return;
    const ok = await ui.confirm({
      title: "Go back to this state?",
      message: "What is there now is replaced by what was there before the run.",
      target: subjectOf(cp),
      impact: `${restores(cp)} (saved state ${cp.id}).`,
      recovery: "This works only once. Keep a copy of what is there now if you may want it back.",
      confirmLabel: "Go back",
      danger: true,
    });
    if (!ok) return;
    setBusyId(cp.id);
    try {
      await postJSON("/api/rollback/apply", { id: cp.id });
      ui.toast("The earlier state is back", "success");
      await load();
    } catch (e) {
      ui.toast(`It could not be undone: ${(e as Error).message}`, "error");
    } finally {
      setBusyId(null);
    }
  }

  const open = states.filter((c) => !c.applied_ms && !onlyRecorded(c)).length;
  return (
    <Disclosure summary={open ? `Undo what it changed (${open})` : "Undo what it changed"}>
      <div className="px-field-gap">
        {err ? (
          <p role="alert" className="text-sm text-status-bad">
            What it changed could not be read ({err}).{" "}
            <button type="button" onClick={() => void load()} className="font-medium underline underline-offset-2">
              Try again
            </button>
          </p>
        ) : !loaded ? (
          <p className="text-sm text-ink-muted">Loading…</p>
        ) : states.length === 0 ? (
          <p className="text-sm text-ink-muted">Nothing was saved that could be brought back.</p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {states.map((cp) => {
              const reason = onlyRecorded(cp);
              return (
                <li key={cp.id} className="flex flex-wrap items-center justify-between gap-field-gap py-row-gap">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium text-ink-primary">{subjectOf(cp)}</p>
                    <p className="break-words text-xs text-ink-muted">
                      {[restores(cp), cp.action && `it was ${cp.action}`, moment(cp.created_ms, now)].filter(Boolean).join(", ")}
                    </p>
                    {reason && <p className="break-words text-xs text-status-warn">Cannot be undone here: {reason}</p>}
                  </div>
                  {cp.applied_ms ? (
                    <Badge>Undone</Badge>
                  ) : (
                    !reason && (
                      <Button size="sm" disabled={busyId === cp.id} onClick={() => void apply(cp)} aria-label={`Undo ${subjectOf(cp)}`}>
                        Undo
                      </Button>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Disclosure>
  );
}

function subjectOf(cp: Checkpoint): string {
  return cp.subject_name || (cp.subject_id ? clip(cp.subject_id, 40) : cp.id);
}

function restores(cp: Checkpoint): string {
  const before = cp.before || {};
  if (typeof before.status === "string") return `Sets the status back to ${before.status}`;
  if (cp.kind === "workflow.snapshot") return "Brings the workflow back as it was";
  if (cp.kind === "file.snapshot") return before.exists === false ? "Removes the file the run made" : "Brings back what was in the file";
  if (cp.kind === "config.setting") return before.set === false ? "Clears the setting" : "Brings back the earlier setting";
  return sentence(cp.kind);
}

/** Why a state can only be looked at, or "" when it can be brought back. */
function onlyRecorded(cp: Checkpoint): string {
  const reason = cp.before?.non_rollbackable_reason;
  if (typeof reason === "string" && reason) return reason;
  return cp.before?.rollbackable === false ? "the daemon only recorded it." : "";
}

/** The run as the journal holds it, for when the story above is doubted. */
function AllEvents({ events }: { events: AgentEvent[] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Disclosure summary={`Every event (${events.length})`} open={open} onOpenChange={setOpen}>
      {/* Built only when it is opened: a long run has thousands. */}
      {open && (
        <ul className="grid gap-1 px-field-gap text-xs">
          {events.map((e, i) => (
            <li key={e.id || i} className="flex items-baseline gap-inline">
              <span className="w-16 shrink-0 tabular-nums text-ink-muted">{fmtTime(e.ts_unix_ms)}</span>
              <code className="w-40 shrink-0 truncate font-mono text-ink-secondary">{e.kind || "?"}</code>
              <span className="min-w-0 flex-1 truncate text-ink-muted">{plainly(e).text}</span>
            </li>
          ))}
        </ul>
      )}
    </Disclosure>
  );
}
