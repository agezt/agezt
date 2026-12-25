// @vitest-environment jsdom
// The Approvals page and the bell in the header.
//
// A yes may only be given where the person sees what it allows: the page shows the whole
// request before its buttons, and the bell offers a yes only for a request that fits on
// its card. A decision that failed leaves the request there, and a queue that could not
// be read is never called empty.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const { getJSON, postAction, listeners } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postAction: vi.fn(),
  listeners: [] as ((e: { kind?: string }) => void)[],
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

vi.mock("@/app/events", () => ({
  useEvents: () => ({
    events: [],
    connected: true,
    subscribe: (fn: (e: { kind?: string }) => void) => {
      listeners.push(fn);
      return () => {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
  }),
}));

import { ApprovalsV2 } from "@/components/v2/govern/approvals";
import { ApprovalsBellV2 } from "@/components/v2/govern/approvals-bell";
import { UIProvider } from "@/components/feedback";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take the popover down.
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  Element.prototype.releasePointerCapture = function () {};
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(cleanup);
beforeEach(() => {
  getJSON.mockReset();
  postAction.mockReset();
  listeners.length = 0;
  postAction.mockResolvedValue({ ok: true });
});

/** One waiting request, with the whole decision context the daemon sends. */
const PENDING = {
  id: "a1",
  capability: "file.delete",
  tool_name: "fs",
  reason: "clean the build dir",
  input: '{"path":"/tmp/build"}',
  actor: "agent-run-77",
  correlation_id: "corr-77",
  created_unix: 1_700_000_000,
  timeout_unix: 1_700_000_300,
  effect_class: "irreversible",
  predicted_effects: ["removes 12 files"],
  affected_resources: ["fs:/tmp/build"],
  rollback_notes: "restore from backup",
  confidence: 0.82,
  canonical_intent: "delete the build directory",
  harmful_interpretation: "deleting the wrong directory",
  ambiguity_score: 0.12,
  regret_axes: { physical: 0.4 },
  confirmation_prompt: "Delete /tmp/build?",
};

/** One resolved decision, as `/api/approvals_log` answers it. */
function decision(over: Record<string, unknown> = {}) {
  return {
    approval_id: "h1",
    status: "granted",
    capability: "shell.exec",
    tool: "shell",
    reason: "install deps",
    actor: "agent-run-1",
    correlation_id: "corr-1",
    resolved_by: "operator",
    seq: 2,
    ts_unix_ms: 1_700_000_000_000,
    ...over,
  };
}

/** Answer the two endpoints the surfaces read. */
function mockQueue(pending: unknown[], approvals: unknown[] = [], nextCursor = "") {
  getJSON.mockImplementation(async (path: string) =>
    path === "/api/approvals_log"
      ? { approvals, count: approvals.length, next_cursor: nextCursor }
      : { pending, count: pending.length },
  );
}

/** Fire one journal event at every subscriber. */
async function emit(kind: string) {
  await act(async () => {
    listeners.forEach((fn) => fn({ kind }));
  });
}

/** A small request the bell may take a yes for. */
const SMALL = { id: "a1", capability: "file.write", tool_name: "fs", reason: "save the notes", input: '{"path":"notes.md"}', actor: "scribe", effect_class: "reversible" };

const queueOnPage = () => screen.findByRole("region", { name: "Waiting for you" });

describe("Approvals: what waits", () => {
  it("shows the whole request before its buttons, with nothing to unfold", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsV2 />));
    const approve = await screen.findByRole("button", { name: /Approve file\.delete/ });
    const region = await queueOnPage();
    expect(region.querySelector("[aria-expanded]")).toBeNull();
    // Who, what with, the exact input, what it changes and touches, whether it can be
    // undone, how sure the agent is, what could go wrong and the question itself.
    for (const text of [
      "agent-run-77 asks for file.delete",
      "Clean the build dir",
      "fs",
      /"path": "\/tmp\/build"/,
      "removes 12 files",
      "fs:/tmp/build",
      "No, this cannot be undone.",
      "restore from backup",
      "delete the build directory",
      "deleting the wrong directory",
      "82%",
      "12%",
      "Physical 0.40",
      "Delete /tmp/build?",
    ]) {
      const el = within(region).getByText(text);
      expect(el.compareDocumentPosition(approve) & Node.DOCUMENT_POSITION_FOLLOWING, String(text)).toBeTruthy();
    }
    expect(within(region).getByRole("link", { name: "Open the run" }).getAttribute("href")).toBe("#runs/corr-77");
  });

  it("does not call an action safe when the daemon did not say", async () => {
    mockQueue([{ id: "a2", capability: "shell.exec", tool_name: "shell.exec" }]);
    render(withUI(<ApprovalsV2 />));
    expect(await screen.findByText("Not known.")).toBeTruthy();
    expect(screen.getByText("The agent sent no input with this request.")).toBeTruthy();
  });

  it("shows a long input whole", async () => {
    const input = "line ".repeat(2000) + "the end";
    mockQueue([{ ...PENDING, input }]);
    render(withUI(<ApprovalsV2 />));
    expect((await screen.findByText(/the end$/)).textContent).toBe(input);
  });

  it("grants through /api/decide and says so", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsV2 />));
    await screen.findByRole("button", { name: /Approve file\.delete/ });

    fireEvent.click(screen.getByRole("button", { name: /Approve file\.delete/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/decide", { id: "a1", decision: "grant" }),
    );
    expect((await screen.findByText("Approved", { selector: "[role=status] *, [role=status]" })).textContent).toContain("Approved");
  });

  it("keeps a grant for the run or for good, only when the daemon offers it", async () => {
    mockQueue([{ ...PENDING, correlation_id: "run-1", rememberable: true }]);
    render(withUI(<ApprovalsV2 />));
    fireEvent.click(await screen.findByRole("button", { name: "Allow for this run" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/decide", {
        id: "a1",
        decision: "grant",
        remember: "run",
      }),
    );
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Always allow file.delete" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Always allow file.delete" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/decide", {
        id: "a1",
        decision: "grant",
        remember: "always",
      }),
    );
  });

  it("does not offer to keep a grant the daemon says is one-off", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsV2 />));
    await screen.findByRole("button", { name: /Approve file\.delete/ });
    expect(screen.queryByRole("button", { name: /Always allow/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Allow for this run" })).toBeNull();
  });

  it("denies through /api/decide and says so", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsV2 />));
    await screen.findByRole("button", { name: /Approve file\.delete/ });

    fireEvent.click(screen.getByRole("button", { name: /Deny file\.delete/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/decide", { id: "a1", decision: "deny" }),
    );
    expect((await screen.findByRole("status")).textContent).toContain("Denied");
  });

  it("reports a failed decision instead of pretending it worked", async () => {
    postAction.mockRejectedValue(new Error("policy service unavailable"));
    mockQueue([PENDING]);
    render(withUI(<ApprovalsV2 />));
    await screen.findByRole("button", { name: /Approve file\.delete/ });

    fireEvent.click(screen.getByRole("button", { name: /Approve file\.delete/ }));
    expect((await screen.findByRole("status")).textContent).toContain(
      "policy service unavailable",
    );
    // One toast, and it is the failure — not a success the daemon never gave.
    expect(screen.getAllByRole("status")).toHaveLength(1);
    // And the buttons come back: a failure must not leave the row stuck busy.
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: /Approve file\.delete/ }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
  });

  it("refuses to call an unread queue empty", async () => {
    // The dangerous failure is the quiet one: a fetch that throws would
    // otherwise render as "nothing is waiting", which reads as good news.
    getJSON.mockRejectedValue(new Error("daemon unreachable"));
    render(withUI(<ApprovalsV2 />));

    expect(await screen.findByText("The requests could not be read")).toBeTruthy();
    expect(screen.queryByText("Nothing waits for you")).toBeNull();
    // The count does not claim a zero it cannot stand behind.
    expect(screen.getByText("Unread")).toBeTruthy();
  });

  it("does not say that nothing waits before it knows", async () => {
    let answer: (v: unknown) => void = () => {};
    getJSON.mockImplementation((path: string) =>
      path === "/api/approvals" ? new Promise((r) => (answer = r)) : Promise.resolve({ approvals: [], next_cursor: "" }),
    );
    render(withUI(<ApprovalsV2 />));
    expect(await screen.findByText(/Loading what waits for you/)).toBeTruthy();
    expect(screen.queryByText("Nothing waits for you")).toBeNull();
    await act(async () => answer({ pending: [] }));
    expect(await screen.findByText("Nothing waits for you")).toBeTruthy();
  });
});

describe("Approvals: what was decided", () => {
  it("counts the verdicts on the chips and shows a timeout as its own verdict", async () => {
    mockQueue([], [
      decision({ approval_id: "h1", status: "granted", reason: "install deps" }),
      decision({ approval_id: "h2", status: "timeout", capability: "net.fetch", reason: "" }),
    ]);
    render(withUI(<ApprovalsV2 />));

    const chips = await screen.findByRole("group", { name: "Filter the decisions by answer" });
    expect(within(chips).getByRole("button", { name: /^All/ })).toBeTruthy();
    await waitFor(() => expect(screen.getByText("net.fetch")).toBeTruthy());
    // Nobody answered: that is not a denial by the person.
    expect(screen.getByText(/nobody answered in time/)).toBeTruthy();
    expect(screen.getByText(/Approved by operator/)).toBeTruthy();

    fireEvent.click(within(chips).getByRole("button", { name: /^No answer/ }));
    expect(screen.getByText("net.fetch")).toBeTruthy();
    expect(screen.queryByText("Install deps")).toBeNull();

    fireEvent.click(within(chips).getByRole("button", { name: /^Approved/ }));
    expect(screen.getByText("Install deps")).toBeTruthy();
    expect(screen.queryByText("net.fetch")).toBeNull();
  });

  it("says so when a bucket has no records, instead of showing a blank panel", async () => {
    mockQueue([], [decision({ status: "granted" })]);
    render(withUI(<ApprovalsV2 />));

    const chips = await screen.findByRole("group", { name: "Filter the decisions by answer" });
    fireEvent.click(within(chips).getByRole("button", { name: /^Denied/ }));
    expect(await screen.findByText("Nothing was denied yet.")).toBeTruthy();
  });

  it("asks for the next page when the log has one", async () => {
    mockQueue([], [decision()], "cur-2");
    render(withUI(<ApprovalsV2 />));

    const more = await screen.findByRole("button", { name: "Load older decisions" });
    fireEvent.click(more);
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith(
        "/api/approvals_log",
        expect.objectContaining({ cursor: "cur-2" }),
      ),
    );
  });

  it("re-reads the history when an approval event arrives, and ignores unrelated ones", async () => {
    mockQueue([], []);
    render(withUI(<ApprovalsV2 />));
    await waitFor(() => expect(listeners.length).toBeGreaterThan(0));
    const before = getJSON.mock.calls.length;

    await emit("run.started");
    expect(getJSON.mock.calls.length).toBe(before);

    await emit("approval.granted");
    await waitFor(() => expect(getJSON.mock.calls.length).toBeGreaterThan(before));
  });
});

describe("the approvals bell", () => {
  it("badges the count and opens the queue in a real popover", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsBellV2 />));

    const trigger = await screen.findByRole("button", {
      name: "Approvals, 1 waiting for you",
    });
    // A real disclosure: the hand-rolled panel had neither attribute.
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");

    fireEvent.click(trigger);
    expect(await screen.findByText("file.delete: clean the build dir")).toBeTruthy();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("approves from the bell", async () => {
    mockQueue([SMALL]);
    render(withUI(<ApprovalsBellV2 />));
    fireEvent.click(
      await screen.findByRole("button", { name: "Approvals, 1 waiting for you" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /Approve file\.write/ }));

    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/decide", { id: "a1", decision: "grant" }),
    );
  });

  it("keeps the row and says why when a decision fails", async () => {
    postAction.mockRejectedValue(new Error("policy service unavailable"));
    mockQueue([SMALL]);
    render(withUI(<ApprovalsBellV2 />));
    fireEvent.click(
      await screen.findByRole("button", { name: "Approvals, 1 waiting for you" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /Approve file\.write/ }));

    expect(await screen.findByText("policy service unavailable")).toBeTruthy();
    expect(screen.getByText("file.write: save the notes")).toBeTruthy();
  });

  it("shows what a yes would allow", async () => {
    mockQueue([SMALL]);
    render(withUI(<ApprovalsBellV2 />));
    fireEvent.click(await screen.findByRole("button", { name: "Approvals, 1 waiting for you" }));
    expect(await screen.findByText('{"path":"notes.md"}')).toBeTruthy();
    expect(screen.getByText("Asked by scribe with the tool fs")).toBeTruthy();
  });

  it.each([
    ["cannot be undone", { effect_class: "irreversible" }],
    ["wants to be confirmed", { confirmation_prompt: "Type DELETE" }],
    ["could mean something harmful", { harmful_interpretation: "wipes the disk" }],
    ["is too long to show whole", { input: "x".repeat(241) }],
  ])("sends a request that %s to its own page instead of offering a yes", async (_what, over) => {
    mockQueue([{ ...SMALL, ...over }]);
    render(withUI(<ApprovalsBellV2 />));
    fireEvent.click(await screen.findByRole("button", { name: "Approvals, 1 waiting for you" }));
    const review = await screen.findByRole("link", { name: "Review file.write: save the notes" });
    expect(review.getAttribute("href")).toBe("#approvals");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Deny/ }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/decide", { id: "a1", decision: "deny" }));
    // Going to the page puts the card away.
    fireEvent.click(await screen.findByRole("link", { name: /^Review/ }));
    await waitFor(() => expect(screen.queryByRole("link", { name: /^Review/ })).toBeNull());
  });

  it("opens on an empty queue too, and answers the question there", async () => {
    mockQueue([], []);
    render(withUI(<ApprovalsBellV2 />));

    const trigger = await screen.findByRole("button", { name: "Approvals, nothing is waiting" });
    fireEvent.click(trigger);
    expect(await screen.findByText(/Nothing waits for you/)).toBeTruthy();
  });

  it("says so when the queue could not be read", async () => {
    getJSON.mockRejectedValue(new Error("daemon unreachable"));
    render(withUI(<ApprovalsBellV2 />));

    const trigger = await screen.findByRole("button", { name: "Approvals, could not be read" });
    fireEvent.click(trigger);
    expect(screen.queryByText(/Nothing waits for you/)).toBeNull();
    expect(await screen.findByText(/The requests could not be read/)).toBeTruthy();
  });
});

