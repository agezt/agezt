// The answer of a chat turn whose stream broke off.
//
// AGEZT stopped in the middle of it. The work goes on after its next start, under the same
// id, but the stream of this page is gone. So the page reads the run's events until they
// say how it ended.
import type { AgentEvent } from "@/app/events";
import { foldChatFrame, newTurn, type ChatTurn } from "@/lib/chat";

/** How a run stands by its events. "cut" ended by a stop; it may still be taken up again. */
type Standing = "running" | "cut" | "over";

/** wasCut tells a run that was stopped from one that failed: only the first may go on. */
export const wasCut = (e: { kind?: string; payload?: unknown }) =>
  e.kind === "task.failed" && (e.payload as { reason?: string } | undefined)?.reason === "canceled";

/** streamCut: the console's own stream ended, by a stop or by its time limit. That says
 *  nothing about the run. The words are those of Go's context errors. */
export const streamCut = (f: { kind: string; error?: string }) =>
  f.kind === "error" && /context (canceled|deadline exceeded)$/.test(f.error ?? "");

const inOrder = (events: AgentEvent[]) => [...events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

export function standingOf(events: AgentEvent[]): Standing {
  let standing: Standing = "running";
  for (const e of inOrder(events)) {
    if (e.kind === "task.received") standing = "running";
    else if (wasCut(e)) standing = "cut";
    else if (e.kind === "task.completed" || e.kind === "task.failed" || e.kind === "task.abandoned") standing = "over";
  }
  return standing;
}

/** replay builds the turn again from the events of its run. */
export function replay(turn: ChatTurn, events: AgentEvent[]): ChatTurn {
  const { ts, agent, model, correlationId } = turn;
  let t: ChatTurn = { ...newTurn(), ts, agent, model, correlationId };
  for (const e of inOrder(events)) {
    if (wasCut(e)) continue;
    t = foldChatFrame(t, { kind: e.kind ?? "", payload: e.payload as Record<string, unknown> });
    if (e.kind === "task.completed") t = foldChatFrame(t, { kind: "done" });
    if (e.kind === "task.abandoned")
      t = { ...t, status: "error", error: "AGEZT stopped before the answer was there, and the work was not taken up again." };
  }
  return t;
}

const EVERY_MS = 1_500;
const STOP_EVERY_MS = 1_000;
/** How long a stopped run may lie there while AGEZT answers. After a restart it needs longer. */
const CUT_MS = 10_000;
const CUT_AFTER_START_MS = 40_000;

/** followRun changes the turn as its run goes on, and returns when the run is over. */
export async function followRun(opts: {
  read: () => Promise<AgentEvent[]>;
  change: (fn: (t: ChatTurn) => ChatTurn) => void;
  signal: AbortSignal;
}): Promise<void> {
  const { read, change, signal } = opts;
  let away = false;
  let lying = 0;
  for (;;) {
    await pause(EVERY_MS, signal);
    let events: AgentEvent[];
    try {
      events = await read();
    } catch {
      signal.throwIfAborted();
      // Not there yet, or it wants the password first.
      away = true;
      lying = 0;
      continue;
    }
    const standing = standingOf(events);
    lying = standing === "cut" ? lying + EVERY_MS : 0;
    if (lying > (away ? CUT_AFTER_START_MS : CUT_MS)) {
      change((t) => ({ ...t, away: undefined, status: "error", error: "This was stopped before the answer was there." }));
      return;
    }
    // Until it is taken up again the turn keeps what it had.
    if (events.length && standing !== "cut") change((t) => replay(t, events));
    if (standing === "over") return;
  }
}

/**
 * stopWhenBack stops a run that AGEZT will take up again. While it is away there is nobody
 * to tell, so this asks until the run is stopped. It works as long as the page is open.
 */
export async function stopWhenBack(read: () => Promise<AgentEvent[]>, cancel: () => Promise<unknown>): Promise<void> {
  const never = new AbortController().signal;
  let asked = false;
  for (let lying = 0; lying <= CUT_AFTER_START_MS; ) {
    await pause(STOP_EVERY_MS, never);
    let standing: Standing;
    try {
      standing = standingOf(await read());
      if (standing === "running") {
        await cancel();
        asked = true;
      }
    } catch {
      lying = 0;
      continue;
    }
    if (standing === "over" || (asked && standing === "cut")) return;
    lying = standing === "cut" ? lying + STOP_EVERY_MS : 0;
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}
