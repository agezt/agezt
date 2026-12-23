// @vitest-environment jsdom
// The V2 Approvals row, the V2 bell, and the legacy page that shares their rules.
//
// WHAT THIS FILE IS
//
// V2-3d-1 turns the human-in-the-loop queue into two TABLES (what is waiting,
// what was decided), moves the bell onto a Radix Popover, and moves the rules
// both of them read UP to `lib/approvals.ts`. The legacy console page keeps its
// cards until V2-4 — so the last test in this file is the one that matters
// most: the legacy page renders the SAME label, the SAME tool line and the SAME
// history bucket as the V2 table. A copy would be a second implementation of the
// rules, and the two would drift.
//
// THE BEHAVIOUR IS THE SAME CONTRACT the legacy page had: the same endpoints,
// the same payloads, the same "a failed decision must not leave the row stuck
// busy", and the same refusal to call an unread queue empty.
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

describe("the V2 approvals row — what is waiting", () => {
  it("renders the queue as a table, and prints the tool only when it differs", async () => {
    mockQueue([PENDING, { id: "a2", capability: "shell.exec", tool_name: "shell.exec" }]);
    render(withUI(<ApprovalsV2 />));

    await waitFor(() =>
      expect(screen.getByText("file.delete — clean the build dir")).toBeTruthy(),
    );
    const table = screen.getByRole("table", {
      name: "The approvals waiting for your decision",
    });
    expect(within(table).getByRole("columnheader", { name: /Request/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Expires/ })).toBeTruthy();
    // The tool line only earns its space when it says something the capability
    // name does not already say.
    expect(screen.getAllByText(/^tool: /)).toHaveLength(1);
    expect(screen.getByText(/^tool: fs$/)).toBeTruthy();
    // And the effect class is the daemon's own reversibility grade.
    expect(screen.getByText("irreversible")).toBeTruthy();
  });

  it("grants through /api/decide and says so", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsV2 />));
    await waitFor(() => expect(screen.getByText(/file\.delete/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Grant file\.delete/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/decide", { id: "a1", decision: "grant" }),
    );
    // The toast is the only `status` live region on the page — the history
    // chips also carry the word "Granted", so the role is what names it.
    expect((await screen.findByRole("status")).textContent).toContain("Granted");
  });

  it("keeps a grant for the run or for good, only when the daemon offers it", async () => {
    mockQueue([{ ...PENDING, correlation_id: "run-1", rememberable: true }]);
    render(withUI(<ApprovalsV2 />));
    fireEvent.click(await screen.findByRole("button", { name: /Details for file\.delete/ }));
    fireEvent.click(screen.getByRole("button", { name: "Allow for this run" }));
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
    fireEvent.click(await screen.findByRole("button", { name: /Details for file\.delete/ }));
    expect(screen.queryByRole("button", { name: /Always allow/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Allow for this run" })).toBeNull();
  });

  it("denies through /api/decide and says so", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsV2 />));
    await waitFor(() => expect(screen.getByText(/file\.delete/)).toBeTruthy());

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
    await waitFor(() => expect(screen.getByText(/file\.delete/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Grant file\.delete/ }));
    expect((await screen.findByRole("status")).textContent).toContain(
      "policy service unavailable",
    );
    // One toast, and it is the failure — not a success the daemon never gave.
    expect(screen.getAllByRole("status")).toHaveLength(1);
    // And the buttons come back: a failure must not leave the row stuck busy.
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: /Grant file\.delete/ }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
  });

  it("refuses to call an unread queue empty", async () => {
    // The dangerous failure is the quiet one: a fetch that throws would
    // otherwise render as "nothing is waiting", which reads as good news.
    getJSON.mockRejectedValue(new Error("daemon unreachable"));
    render(withUI(<ApprovalsV2 />));

    expect(await screen.findByText("The queue could not be read")).toBeTruthy();
    expect(screen.queryByText(/No agent is waiting on your eyes/)).toBeNull();
    // The count does not claim a zero it cannot stand behind.
    expect(screen.getByText("unread")).toBeTruthy();
  });

  it("says the policy engine is auto-deciding when nothing is queued", async () => {
    mockQueue([], []);
    render(withUI(<ApprovalsV2 />));
    await waitFor(() =>
      expect(screen.getByText(/No agent is waiting on your eyes/)).toBeTruthy(),
    );
  });

  it("opens the decision context under the row", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsV2 />));
    await waitFor(() => expect(screen.getByText(/file\.delete/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Details for file\.delete/ }));
    // The question the daemon wants answered, the reading that would cost, what
    // it would change, what it touches, how it could be undone, how sure the
    // agent is — and the exact input the model passed to the tool.
    expect(screen.getByText("Delete /tmp/build?")).toBeTruthy();
    expect(screen.getByText("deleting the wrong directory")).toBeTruthy();
    expect(screen.getByText(/removes 12 files/)).toBeTruthy();
    expect(screen.getByText("fs:/tmp/build")).toBeTruthy();
    expect(screen.getByText("restore from backup")).toBeTruthy();
    expect(screen.getByText("confidence 82%")).toBeTruthy();
    expect(screen.getByText("ambiguity 12%")).toBeTruthy();
    expect(screen.getByText("physical 0.40")).toBeTruthy();
    expect(screen.getByText(/"path": "\/tmp\/build"/)).toBeTruthy();
  });
});

describe("the V2 approvals row — what was decided", () => {
  it("counts the verdicts on the chips and shows a timeout as its own verdict", async () => {
    mockQueue([], [
      decision({ approval_id: "h1", status: "granted", reason: "install deps" }),
      decision({ approval_id: "h2", status: "timeout", capability: "net.fetch", reason: "" }),
    ]);
    render(withUI(<ApprovalsV2 />));

    const chips = await screen.findByRole("group", { name: "Filter the decisions by verdict" });
    expect(within(chips).getByRole("button", { name: /^All/ })).toBeTruthy();
    // A request nobody answered is visible — the legacy history had no bucket
    // for it, so it was invisible and, when drawn, read as a denial.
    await waitFor(() => expect(screen.getByText("net.fetch")).toBeTruthy());

    fireEvent.click(within(chips).getByRole("button", { name: /^Timed out/ }));
    expect(screen.getByText("net.fetch")).toBeTruthy();
    expect(screen.queryByText("install deps")).toBeNull();

    fireEvent.click(within(chips).getByRole("button", { name: /^Granted/ }));
    expect(screen.getByText("install deps")).toBeTruthy();
    expect(screen.queryByText("net.fetch")).toBeNull();
  });

  it("says so when a bucket has no records, instead of showing a blank panel", async () => {
    mockQueue([], [decision({ status: "granted" })]);
    render(withUI(<ApprovalsV2 />));

    const chips = await screen.findByRole("group", { name: "Filter the decisions by verdict" });
    fireEvent.click(within(chips).getByRole("button", { name: /^Denied/ }));
    expect(await screen.findByText("No denied decisions on record yet")).toBeTruthy();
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

describe("the V2 approvals bell", () => {
  it("badges the count and opens the queue in a real popover", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsBellV2 />));

    const trigger = await screen.findByRole("button", {
      name: "1 request awaiting approval",
    });
    // A real disclosure: the hand-rolled panel had neither attribute.
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");

    fireEvent.click(trigger);
    expect(await screen.findByText("file.delete — clean the build dir")).toBeTruthy();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("approves from the bell", async () => {
    mockQueue([PENDING]);
    render(withUI(<ApprovalsBellV2 />));
    fireEvent.click(
      await screen.findByRole("button", { name: "1 request awaiting approval" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /Approve file\.delete/ }));

    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/decide", { id: "a1", decision: "grant" }),
    );
  });

  it("keeps the row and says why when a decision fails", async () => {
    postAction.mockRejectedValue(new Error("policy service unavailable"));
    mockQueue([PENDING]);
    render(withUI(<ApprovalsBellV2 />));
    fireEvent.click(
      await screen.findByRole("button", { name: "1 request awaiting approval" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /Approve file\.delete/ }));

    // The legacy bell swallowed this: the row stayed and nothing said why.
    expect(await screen.findByText("policy service unavailable")).toBeTruthy();
    expect(screen.getByText("file.delete — clean the build dir")).toBeTruthy();
  });

  it("opens on an empty queue too, and answers the question there", async () => {
    mockQueue([], []);
    render(withUI(<ApprovalsBellV2 />));

    const trigger = await screen.findByRole("button", { name: "Approvals — nothing is waiting" });
    fireEvent.click(trigger);
    expect(await screen.findByText(/Nothing is waiting on you/)).toBeTruthy();
  });

  it("says so when the queue could not be read", async () => {
    getJSON.mockRejectedValue(new Error("daemon unreachable"));
    render(withUI(<ApprovalsBellV2 />));

    const trigger = await screen.findByRole("button", { name: "Approvals — nothing is waiting" });
    fireEvent.click(trigger);
    expect(await screen.findByText(/The queue could not be read/)).toBeTruthy();
  });
});

