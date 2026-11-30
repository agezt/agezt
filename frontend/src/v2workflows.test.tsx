// @vitest-environment jsdom
//
// The V2 Workflows row — the list, as a table you can scan.
//
// WHAT THIS FILE IS
//
// The legacy Workflows view was one 1,537-line page: a stack of glass cards
// (one per workflow, each carrying six badges) and a React Flow canvas.
//
// In V2-3c-5 the LIST became a TABLE (`components/v2/automate/workflows.tsx`)
// and the shared derivations moved UP to `lib/workflows.ts`, so the V2 layer
// and the legacy view read the SAME rules instead of two copies of them.
//
// THE HAND-OFF IS AN ADDRESS
//
// The V2 layer may not import a feature (src/boundaries.test.ts, R2), so the
// table cannot call the legacy canvas. It addresses it instead:
// `#workflows/<name>` opens a graph, `#workflows/_new` asks for the create
// flow. The legacy canvas reads that same address, so both consoles open the
// same graph — the last test in this file is the one that matters most.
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
import { Workflows } from "@/features/workflows/components/Workflows";
import { viewFromHash } from "@/nav";
import { UIProvider } from "@/components/ui/feedback";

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

describe("the V2 workflows table", () => {
  it("renders the list as a real table with its columns", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const table = await screen.findByRole("table", { name: "The workflows the daemon holds" });
    expect(within(table).getByRole("columnheader", { name: /Status/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Workflow/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Trigger/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Size/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Last run/ })).toBeTruthy();
    // The row says what it is, what starts it, how big it is and whether it
    // worked last — the six questions a badge-stacked card could not answer.
    expect(within(table).getByText("triage")).toBeTruthy();
    expect(within(table).getByText("smoke pipeline")).toBeTruthy();
    expect(within(table).getByText("event (on memory.>)")).toBeTruthy();
    expect(within(table).getByText("10 node(s)")).toBeTruthy();
    expect(within(table).getByText(/completed/)).toBeTruthy();
    expect(within(table).getByText("never run")).toBeTruthy();
    // with_runs folds the journal once, so the list can say whether it worked.
    expect(getJSON).toHaveBeenCalledWith("/api/workflows", { with_runs: "true" });
  });

  it("counts the buckets on the filter chips", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const chips = await screen.findByRole("group", {
      name: "Filter the workflows by how they start",
    });
    expect(within(chips).getByRole("button", { name: /^All/ }).textContent).toMatch(/All\s*2/);
    expect(within(chips).getByRole("button", { name: /^reactive/ }).textContent).toMatch(
      /reactive\s*1/,
    );
    expect(within(chips).getByRole("button", { name: /^draft/ }).textContent).toMatch(/draft\s*1/);
    // A bucket with no workflows says "0" rather than disappearing.
    expect(within(chips).getByRole("button", { name: /^on demand/ }).textContent).toMatch(
      /on demand\s*0/,
    );
  });

  it("filters the list to one bucket", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const chips = await screen.findByRole("group", {
      name: "Filter the workflows by how they start",
    });
    fireEvent.click(within(chips).getByRole("button", { name: /^reactive/ }));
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
    fireEvent.click(within(chips).getByRole("button", { name: /^on demand/ }));
    await waitFor(() => expect(screen.getByText("Nothing in this bucket")).toBeTruthy());
  });
});

describe("the V2 workflows table — the actions", () => {
  it("opens the canvas by ADDRESS, not by a call it may not make", async () => {
    getJSON.mockResolvedValue(list());
    render(withUI(<WorkflowsV2 />));
    const table = await screen.findByRole("table", { name: "The workflows the daemon holds" });
    fireEvent.click(within(table).getByTitle("Open triage on the canvas"));
    // The address is the hand-off: the V2 layer may not import the feature.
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
    const table = await screen.findByRole("table", { name: "The workflows the daemon holds" });
    fireEvent.click(within(table).getByRole("button", { name: "Disable triage" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/workflows/enable", {
        ref: "triage",
        enabled: "false",
      }),
    );
    fireEvent.click(within(table).getByRole("button", { name: "Enable heartbeat" }));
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
    const table = await screen.findByRole("table", { name: "The workflows the daemon holds" });
    fireEvent.click(within(table).getByRole("button", { name: "Remove triage" }));
    // The confirmation stands between the click and the daemon.
    expect(postAction).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/workflows/remove", { ref: "triage" }),
    );
  });
});

describe("the two consoles share one canvas", () => {
  it("the legacy canvas opens the workflow the address names", async () => {
    // The address is read by the legacy page, so a bookmark opens the same
    // graph in either console — and the V2 table's hand-off is real.
    location.hash = "#workflows/nightly";
    getJSON.mockImplementation((path: string) =>
      path === "/api/workflows/show"
        ? Promise.resolve({
            workflow: {
              id: "w1",
              name: "nightly",
              enabled: true,
              trigger_kind: "cron",
              node_count: 1,
              edge_count: 0,
              created_ms: 1,
              updated_ms: 2,
              nodes: [{ id: "start", type: "trigger" }],
              edges: [],
            },
          })
        : Promise.resolve({ workflows: [], count: 0 }),
    );
    render(withUI(<Workflows />));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/workflows/show", { ref: "nightly" }),
    );
  });

  it("the legacy canvas opens the CREATE flow the address names", async () => {
    location.hash = "#workflows/_new";
    getJSON.mockResolvedValue({ workflows: [], count: 0, templates: [] });
    render(withUI(<Workflows />));
    await waitFor(() => expect(screen.getByLabelText("Workflow name")).toBeTruthy());
  });

  it("leaving the canvas leaves the address too", async () => {
    // The V2 table is what the address takes the operator back to — so the
    // canvas must give the address up when it lets go of the graph.
    location.hash = "#workflows/nightly";
    getJSON.mockImplementation((path: string) =>
      path === "/api/workflows/show"
        ? Promise.resolve({
            workflow: {
              id: "w1",
              name: "nightly",
              enabled: true,
              trigger_kind: "cron",
              node_count: 1,
              edge_count: 0,
              created_ms: 1,
              updated_ms: 2,
              nodes: [{ id: "start", type: "trigger" }],
              edges: [],
            },
          })
        : Promise.resolve({ workflows: [], count: 0 }),
    );
    render(withUI(<Workflows />));
    const back = await screen.findByRole("button", { name: "Back to list" });
    fireEvent.click(back);
    await waitFor(() => expect(location.hash).toBe("#workflows"));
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
