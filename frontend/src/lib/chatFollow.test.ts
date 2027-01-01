import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentEvent } from "@/app/events";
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
  expect(standingOf([...CUT, e(5, "task.abandoned")])).toBe("over");
  expect(standingOf([e(1, "task.failed", { reason: "budget" })])).toBe("over");
});

it("builds the turn again: what was done before the stop, then the answer", () => {
  const t = replay({ ...newTurn(), ts: 7, agent: "ada", correlationId: "r1", away: true }, [...DONE].reverse());
  expect(t).toMatchObject({ status: "done", answer: "forty-two", ts: 7, agent: "ada", correlationId: "r1" });
  expect(t.away).toBeUndefined();
  expect(t.tools.map((c) => c.output)).toEqual(["ok"]);
  expect(replay(newTurn(), [...CUT, e(5, "task.abandoned")])).toMatchObject({ status: "error" });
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
  await vi.advanceTimersByTimeAsync(2_000);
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
    if (++asked === 1) throw new Error("not yet"); // asked before it runs
    events = [...AGAIN, e(6, "task.failed", { reason: "canceled" })];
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
