// @vitest-environment jsdom
//
// AGEZT stops while it answers: the turn says so, and what waits behind it stays there.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const streamRun = vi.hoisted(() => vi.fn());
vi.mock("@/app/api", async (orig) => ({
  ...(await orig<typeof import("@/app/api")>()),
  getJSON: async () => ({ model: "x" }),
}));
vi.mock("@/lib/chat", async (orig) => ({ ...(await orig<typeof import("@/lib/chat")>()), streamRun }));
vi.mock("@/app/events", () => ({ useEvents: () => ({ subscribe: () => () => {} }) }));

import { ChatProvider, useChat } from "@/lib/chatStore";

function Page() {
  const { send, enqueue, queue, busy, messages } = useChat();
  const last = messages[messages.length - 1];
  return (
    <div>
      <button onClick={() => send("one")}>send</button>
      <button onClick={() => enqueue("two")}>wait</button>
      <p data-testid="state">{`${busy ? "busy" : "idle"} ${queue.length}`}</p>
      <p data-testid="last">{last?.role === "assistant" ? `${last.turn.status} ${last.turn.error ?? ""}` : ""}</p>
    </div>
  );
}

beforeEach(() => {
  streamRun.mockReset();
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

it.each([
  ["ends without an answer", (x: { ok: () => void }) => x.ok()],
  ["breaks off", (x: { no: (e: Error) => void }) => x.no(new TypeError("network error"))],
])("keeps the queue when the stream %s", async (_name, end) => {
  await askAndWait(end as never);
  await waitFor(() => expect(screen.getByTestId("last").textContent).toMatch(/^error The connection to AGEZT broke off/));
  expect(screen.getByTestId("state").textContent).toBe("idle 1");
  expect(streamRun).toHaveBeenCalledTimes(1);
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
