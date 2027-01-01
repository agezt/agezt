// @vitest-environment jsdom
//
// AGEZT stops while it answers: the answer comes after the restart, and what waits behind
// it waits for that.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const streamRun = vi.hoisted(() => vi.fn());
const journal = vi.hoisted(() => vi.fn());
const cancel = vi.hoisted(() => vi.fn());
vi.mock("@/app/api", async (orig) => ({
  ...(await orig<typeof import("@/app/api")>()),
  postAction: cancel,
  getJSON: async (path: string, q?: object) => (path === "/api/journal" ? journal(path, q) : { model: "x" }),
}));
vi.mock("@/lib/chat", async (orig) => ({ ...(await orig<typeof import("@/lib/chat")>()), streamRun }));
vi.mock("@/app/events", () => ({ useEvents: () => ({ subscribe: () => () => {} }) }));

import { ChatProvider, useChat } from "@/lib/chatStore";

function Page() {
  const { send, stop, newChat, store, selectConversation, sendQueuedNow, enqueue, queue, busy, messages } = useChat();
  const last = messages[messages.length - 1];
  return (
    <div>
      <button onClick={() => send("one")}>send</button>
      <button onClick={() => enqueue("two")}>wait</button>
      <button onClick={stop}>stop</button>
      <button onClick={newChat}>new</button>
      <button onClick={sendQueuedNow}>now</button>
      <button onClick={() => selectConversation(store.conversations.find((c) => c.messages.length > 0)!.id)}>back</button>
      <p data-testid="state">{`${busy ? "busy" : "idle"} ${queue.length}`}</p>
      <p data-testid="answers">{messages.map((m) => (m.role === "assistant" ? m.turn.answer : "")).join("")}</p>
      <p data-testid="last">{last?.role === "assistant" ? `${last.turn.status} ${last.turn.error ?? ""}` : ""}</p>
    </div>
  );
}

beforeEach(() => {
  streamRun.mockReset();
  journal.mockReset();
  cancel.mockReset().mockResolvedValue({});
  localStorage.clear();
});
afterEach(cleanup);

async function askAndWait(end: (x: { ok: () => void; no: (e: Error) => void }) => void) {
  let x = { ok: () => {}, no: (_: Error) => {} };
  streamRun.mockImplementationOnce(() => new Promise<void>((ok, no) => (x = { ok, no })));
  render(<ChatProvider><Page /></ChatProvider>);
  fireEvent.click(screen.getByText("send"));
  fireEvent.click(screen.getByText("wait"));
  await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("busy 1"));
  await waitFor(() => expect(streamRun).toHaveBeenCalledTimes(1));
  end(x);
}

const begunThenGone = (x: { ok: () => void }) => {
  (streamRun.mock.calls[0][1] as (f: object) => void)({ kind: "llm.request", correlation_id: "run-1" });
  x.ok();
};

it("keeps the queue when AGEZT was never reached", async () => {
  await askAndWait((x) => x.no(new TypeError("Failed to fetch")));
  await waitFor(() => expect(screen.getByTestId("last").textContent).toMatch(/^error AGEZT could not be reached/));
  expect(screen.getByTestId("state").textContent).toBe("idle 1");
  expect(streamRun).toHaveBeenCalledTimes(1);
});

it.each([
  ["ends", true, (x: { ok: () => void }) => x.ok()],
  ["ends before the run", false, (x: { ok: () => void }) => x.ok()],
  ["breaks off", true, (x: { no: (e: Error) => void }) => x.no(new TypeError("network error"))],
])("has the answer after a restart when the stream %s, then goes on with the queue", async (_name, runFirst, end) => {
  let over = false;
  journal.mockImplementation(async () => ({
    events: [
      { seq: 1, kind: "task.failed", payload: { reason: "canceled" } },
      ...(over ? [{ seq: 2, kind: "task.received" }, { seq: 3, kind: "task.completed", payload: { answer: "yes" } }] : []),
    ],
  }));
  await askAndWait((x) => {
    const frame = streamRun.mock.calls[0][1] as (f: object) => void;
    frame({ kind: "llm.request", correlation_id: "run-1" });
    // A stop in good order says goodbye first.
    if (runFirst) frame({ kind: "task.failed", payload: { reason: "canceled", error: "context canceled" } });
    frame({ kind: "error", error: "context canceled" });
    end(x as never);
  });
  await waitFor(() => expect(journal).toHaveBeenCalled(), { timeout: 4000 });
  expect(screen.getByTestId("last").textContent).toBe("streaming ");
  expect(screen.getByTestId("state").textContent).toBe("busy 1");
  over = true;
  streamRun.mockImplementation(() => new Promise(() => {}));
  await waitFor(() => expect(streamRun).toHaveBeenCalledTimes(2), { timeout: 4000 });
  expect(journal.mock.calls[0][1]).toMatchObject({ correlation_id: "run-1" });
  expect(screen.getByTestId("answers").textContent).toBe("yes");
});

it("stops the work when AGEZT is back, if Stop was pressed while it was away", async () => {
  journal.mockRejectedValue(new TypeError("Failed to fetch"));
  await askAndWait((x) => {
    (streamRun.mock.calls[0][1] as (f: object) => void)({ kind: "llm.request", correlation_id: "run-1" });
    x.ok();
  });
  await waitFor(() => expect(journal).toHaveBeenCalled(), { timeout: 4000 });
  fireEvent.click(screen.getByText("stop"));
  await waitFor(() => expect(screen.getByTestId("last").textContent).toMatch(/Stopped. AGEZT is told as soon as it is back/));
  expect(screen.getByTestId("state").textContent).toBe("idle 1");
  expect(cancel).not.toHaveBeenCalled();
  journal.mockResolvedValue({ events: [{ seq: 1, kind: "task.received" }] });
  await waitFor(() => expect(cancel).toHaveBeenCalledWith("/api/cancel_run", { correlation: "run-1" }), { timeout: 4000 });
  journal.mockResolvedValue({ events: [{ seq: 2, kind: "task.failed", payload: { reason: "canceled" } }] });
});

it("keeps the question and the queue when the page is loaded again meanwhile", async () => {
  journal.mockRejectedValue(new TypeError("Failed to fetch"));
  await askAndWait(begunThenGone);
  window.dispatchEvent(new Event("pagehide"));
  const saved = localStorage.getItem("agezt.chat.store.v2") ?? "";
  expect(saved).toContain('"text":"one"');
  expect(saved).toContain('"text":"two"');
});

it("writes what becomes of a run into its own conversation", async () => {
  journal.mockRejectedValue(new TypeError("Failed to fetch"));
  await askAndWait(begunThenGone);
  await waitFor(() => expect(screen.getByTestId("last").textContent).toBe("streaming "));
  fireEvent.click(screen.getByText("new"));
  await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("idle 0"));
  expect(screen.getByTestId("last").textContent).toBe("");
  fireEvent.click(screen.getByText("back"));
  expect(screen.getByTestId("last").textContent).toMatch(/^error Stopped/);
});

it("does not send the whole queue after a refusal", async () => {
  await askAndWait((x) => x.no(new Error("HTTP 401")));
  await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("idle 1"));
  fireEvent.click(screen.getByText("wait"));
  streamRun.mockRejectedValue(new Error("HTTP 401"));
  fireEvent.click(screen.getByText("now"));
  await waitFor(() => expect(streamRun).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("idle 1"));
  await new Promise((r) => setTimeout(r, 50));
  expect(streamRun).toHaveBeenCalledTimes(2);
});

it("goes on with the queue after an answer", async () => {
  streamRun.mockImplementation(() => new Promise(() => {}));
  await askAndWait((x) => {
    (streamRun.mock.calls[0][1] as (f: object) => void)({ kind: "done", result: { answer: "yes" } });
    x.ok();
  });
  await waitFor(() => expect(streamRun).toHaveBeenCalledTimes(2));
  expect(screen.getByTestId("state").textContent).toBe("busy 0");
});
