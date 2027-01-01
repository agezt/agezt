import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentEvent } from "@/app/events";
import { HTTPError } from "@/app/api";
import { tellSignedIn } from "@/app/api/signed-out";
import { newTurn, type ChatTurn } from "@/lib/chat";
import { followRun, replay, standingOf, stopWhenBack } from "./chatFollow";

const e = (seq: number, kind: string, payload: object = {}) => ({ seq, kind, payload }) as AgentEvent;
const CUT = [
  e(1, "task.received"),
  e(2, "tool.invoked", { call_id: "c1", tool: "shell" }),
  e(3, "tool.result", { call_id: "c1", tool: "shell", output: "ok" }),
  e(4, "task.failed", { reason: "canceled", error: "context canceled" }),
];
const AGAIN = [...CUT, e(5, "task.received", { wake_reason: "resumed" })];
const DONE = [...AGAIN, e(6, "task.completed", { answer: "forty-two" })];

it("knows how a run stands by its last word", () => {
  expect(standingOf([])).toBe("running");
  expect(standingOf(CUT)).toBe("cut");
  expect(standingOf([...AGAIN].reverse())).toBe("running");
  expect(standingOf(DONE)).toBe("over");
  expect(standingOf([...CUT, e(5, "task.abandoned")])).toBe("cut"); // it is taken up later
  expect(standingOf([...CUT, e(5, "task.abandoned"), e(6, "task.received")])).toBe("running");
  expect(standingOf([e(1, "task.failed", { reason: "budget" })])).toBe("over");
});

it("builds the turn again: what was done before the stop, then the answer", () => {
  const t = replay({ ...newTurn(), ts: 7, agent: "ada", correlationId: "r1", away: true }, [...DONE].reverse());
  expect(t).toMatchObject({ status: "done", answer: "forty-two", ts: 7, agent: "ada", correlationId: "r1" });
  expect(t.away).toBeUndefined();
  expect(t.tools.map((c) => c.output)).toEqual(["ok"]);
  // What was streamed is in no event: it stays until the answer is there.
  const half = { ...newTurn(), streamedText: "half", timeline: [{ kind: "text" as const, text: "half" }] };
  const on = replay(replay(half, AGAIN), AGAIN);
  expect(on).toMatchObject({ status: "streaming", streamedText: "half" });
  expect(replay(half, [...AGAIN, e(6, "task.failed", { reason: "max_iters", error: "too long" })])).toMatchObject({
    status: "error",
    streamedText: "half",
  });
  expect(on.timeline).toEqual([{ kind: "text", text: "half" }, { kind: "tool", callId: "c1" }]);
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function follow(read: () => Promise<AgentEvent[]>) {
  const stop = new AbortController();
  const x = { turn: { ...newTurn(), away: true, streamedText: "half" } as ChatTurn, end: "", stop };
  followRun({ read, change: (fn) => (x.turn = fn(x.turn)), signal: stop.signal }).then(
    () => (x.end = "over"),
    () => (x.end = "stopped"),
  );
  return x;
}

it("waits while AGEZT is away or locked, however long, and then has the answer", async () => {
  let events: AgentEvent[] | null = CUT;
  const x = follow(async () => {
    if (!events) throw new Error("HTTP 401");
    return events;
  });
  await vi.advanceTimersByTimeAsync(3_000);
  events = null;
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(x).toMatchObject({ end: "", turn: { away: true, streamedText: "half" } });
  events = CUT;
  await vi.advanceTimersByTimeAsync(30_000); // it takes a while until the work is taken up
  expect(x.turn.away).toBe(true);
  events = AGAIN;
  await vi.advanceTimersByTimeAsync(600_000);
  expect(x).toMatchObject({ end: "", turn: { status: "streaming" } });
  expect(x.turn.away).toBeUndefined();
  events = DONE;
  await vi.advanceTimersByTimeAsync(6_000);
  expect(x).toMatchObject({ end: "over", turn: { status: "done", answer: "forty-two" } });
});

it("gives up on a run that somebody stopped", async () => {
  const x = follow(async () => CUT);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(x).toMatchObject({ end: "over", turn: { status: "error", streamedText: "half" } });
  expect(x.turn.error).toMatch(/was stopped/);
});

it("ends with Stop", async () => {
  const x = follow(async () => AGAIN);
  await vi.advanceTimersByTimeAsync(2_000);
  x.stop.abort();
  await vi.advanceTimersByTimeAsync(0);
  expect(x.end).toBe("stopped");
});

it("stops a run that is taken up again after Stop was pressed", async () => {
  let events: AgentEvent[] | null = CUT;
  let asked = 0;
  const cancel = async () => {
    if (++asked === 1) return { cancelled: false }; // asked before it runs
    events = [...AGAIN, e(6, "task.failed", { reason: "canceled" })];
    return { cancelled: true };
  };
  let over = false;
  void stopWhenBack(async () => {
    if (!events) throw new Error("away");
    return events;
  }, cancel).then(() => (over = true));
  await vi.advanceTimersByTimeAsync(2_000);
  events = null;
  await vi.advanceTimersByTimeAsync(600_000);
  expect(asked).toBe(0);
  events = AGAIN;
  await vi.advanceTimersByTimeAsync(3_500);
  expect(asked).toBe(2);
  expect(over).toBe(true);
});

it("lets a run be that nobody takes up again", async () => {
  const cancel = vi.fn();
  const end = vi.fn();
  void stopWhenBack(async () => CUT, cancel).then(end);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(end).toHaveBeenCalled();
  expect(cancel).not.toHaveBeenCalled();
});

it("waits after a crash for the run that AGEZT first calls abandoned", async () => {
  let events = [e(1, "task.received"), e(2, "task.abandoned")];
  const x = follow(async () => events);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(x).toMatchObject({ end: "", turn: { away: true } });
  events = [...events, e(3, "task.received"), e(4, "task.completed", { answer: "late" })];
  await vi.advanceTimersByTimeAsync(3_000);
  expect(x).toMatchObject({ end: "over", turn: { status: "done", answer: "late" } });
});

it("asks seldom while it is locked out, and at once after the login", async () => {
  const read = vi.fn(async (): Promise<AgentEvent[]> => {
    throw new HTTPError(401, "/api/journal", "HTTP 401");
  });
  const x = follow(read);
  await vi.advanceTimersByTimeAsync(600_000);
  expect(read.mock.calls.length).toBeLessThan(140);
  read.mockResolvedValue(DONE);
  tellSignedIn();
  await vi.advanceTimersByTimeAsync(0);
  expect(x.end).toBe("over");
});
