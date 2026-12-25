// @vitest-environment jsdom
//
// The Workflows page: what each row says, the counts on the chips, what the menu does, and
// that a workflow is opened by its address.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const getJSON = vi.fn();
const postAction = vi.fn();
const postJSON = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));
vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: [], connected: true, subscribe: () => () => {} }),
}));

import { WorkflowsV2 } from "@/components/v2/automate/workflows";
import { viewFromHash } from "@/nav";
import { UIProvider } from "@/components/feedback";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

// React Flow needs ResizeObserver; jsdom has none. A no-op keeps the canvas
// mountable in tests (we assert the hand-off, not canvas geometry).
class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= NoopResizeObserver;

beforeAll(() => {
  Element.prototype.scrollIntoView = function () {};
});

afterEach(cleanup);
beforeEach(() => {
  getJSON.mockReset();
  postAction.mockReset();
  postJSON.mockReset();
  postAction.mockResolvedValue({});
  postJSON.mockResolvedValue({});
  location.hash = "";
});

/** The list the daemon sends. */
function list() {
  return {
    workflows: [
      {
        id: "01A",
        name: "triage",
        enabled: true,
        node_count: 10,
        edge_count: 9,
        trigger_kind: "event",
        trigger_detail: "on memory.>",
        description: "smoke pipeline",
        created_ms: 1,
        updated_ms: 2,
        last_run: { status: "completed", at_ms: 1_700_000_000_000, duration_ms: 2_500 },
      },
      {
        id: "01B",
        name: "heartbeat",
        enabled: false,
        node_count: 2,
        edge_count: 1,
        trigger_kind: "cron",
        trigger_detail: "every 30s",
        created_ms: 1,
        updated_ms: 2,
      },
    ],
    count: 2,
    enabled_count: 1,
  };
}

/** Opens the menu of a workflow and picks from it. */
async function pick(name: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: `More for ${name}` }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

describe("the list of workflows", () => {
  it("says what each one does, what starts it, how big it is and how it last went", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const rows = within(await screen.findByRole("list", { name: "Workflows" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    const [triage, heartbeat] = rows;
    expect(within(triage).getByText("triage")).toBeTruthy();
    expect(within(triage).getByText("smoke pipeline")).toBeTruthy();
    expect(within(triage).getByText("memory.>")).toBeTruthy();
    expect(triage.textContent).toContain("10 steps");
    expect(triage.textContent).toMatch(/Last run .*, took 2.5 s/);
    expect(heartbeat.textContent).toContain("every 30 seconds");
    expect(heartbeat.textContent).toContain("Never run.");
    expect(within(heartbeat).getByText("Off")).toBeTruthy();
    // with_runs folds the journal once, so the list can say how it last went.
    expect(getJSON).toHaveBeenCalledWith("/api/workflows", { with_runs: "true" });
  });

  it("counts the buckets on the filter chips", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const chips = await screen.findByRole("group", {
      name: "Filter the workflows by how they start",
    });
    expect(within(chips).getByRole("button", { name: /^All/ }).textContent).toMatch(/All\s*2/);
    expect(within(chips).getByRole("button", { name: /^When something happens/ }).textContent).toMatch(
      /When something happens\s*1/,
    );
    expect(within(chips).getByRole("button", { name: /^Off/ }).textContent).toMatch(/Off\s*1/);
    // A bucket with no workflows says "0" rather than disappearing.
    expect(within(chips).getByRole("button", { name: /^On request/ }).textContent).toMatch(
      /On request\s*0/,
    );
  });

  it("filters the list to one bucket", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const chips = await screen.findByRole("group", {
      name: "Filter the workflows by how they start",
    });
    fireEvent.click(within(chips).getByRole("button", { name: /^When something happens/ }));
    await waitFor(() => expect(screen.queryByText("heartbeat")).toBeNull());
    expect(screen.getByText("triage")).toBeTruthy();
  });

  it("says so when the list is empty", async () => {
    getJSON.mockResolvedValue({ workflows: [], count: 0 });
    render(withUI(<WorkflowsV2 />));
    await waitFor(() => expect(screen.getByText("No workflows yet")).toBeTruthy());
  });

  it("says so when the BUCKET is empty, not when the list is", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const chips = await screen.findByRole("group", {
      name: "Filter the workflows by how they start",
    });
    fireEvent.click(within(chips).getByRole("button", { name: /^On request/ }));
    await waitFor(() => expect(screen.getByText("No workflow of this kind")).toBeTruthy());
  });
});

describe("the list of workflows — the actions", () => {
  it("opens the canvas by ADDRESS, not by a call it may not make", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const l = await screen.findByRole("list", { name: "Workflows" });
    expect(within(l).getByRole("link", { name: "triage" }).getAttribute("href")).toBe("#workflows/triage");
    await pick("triage", "Open on the canvas");
    expect(location.hash).toBe("#workflows/triage");
  });

  it("asks for the create flow by address", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    fireEvent.click(await screen.findByRole("button", { name: /New workflow/ }));
    expect(location.hash).toBe("#workflows/_new");
  });

  it("disables an armed workflow and enables a disarmed one", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const l = await screen.findByRole("list", { name: "Workflows" });
    expect(l).toBeTruthy();
    await pick("triage", "Turn off");
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/workflows/enable", {
        ref: "triage",
        enabled: "false",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await pick("heartbeat", "Turn on");
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/workflows/enable", {
        ref: "heartbeat",
        enabled: "true",
      }),
    );
  });

  it("confirms before it removes a workflow", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const l = await screen.findByRole("list", { name: "Workflows" });
    expect(l).toBeTruthy();
    await pick("triage", "Remove");
    // The confirmation stands between the click and the daemon.
    expect(postAction).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/workflows/remove", { ref: "triage" }),
    );
  });
});

describe("the address reaches the Workflows row", () => {
  it("the hash that names a workflow resolves to the Workflows view", () => {
    location.hash = "#workflows/nightly";
    expect(viewFromHash()).toBe("workflows");
    location.hash = "#workflows";
    expect(viewFromHash()).toBe("workflows");
  });

  it("an ordinary view is not a workflow", () => {
    location.hash = "#runs";
    expect(viewFromHash()).toBe("runs");
  });
});
