// @vitest-environment jsdom
//
// The workflow canvas: that a graph survives the way from the daemon to React Flow and back
// (a lost port would change what is stored), what a card says, and that the canvas saves
// and runs only what it could read.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const getJSON = vi.fn();
const postJSON = vi.fn();
const postAction = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));
vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: [], connected: true, subscribe: () => () => {} }),
}));

import {
  WorkflowGraph,
  connectEdge,
  freshWorkflowID,
  fromFlow,
  toFlow,
  type WorkflowGraphNode,
} from "@/components/v2/automate/workflow-graph";
import { WorkflowCanvasV2 } from "@/components/v2/automate/workflow-canvas";
import { WorkflowsV2 } from "@/components/v2/automate/workflows";
import { UIProvider } from "@/components/feedback";
import type { Wf } from "@/lib/workflows";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

beforeAll(() => {
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  Element.prototype.releasePointerCapture = function () {};
  // React Flow measures its container with a ResizeObserver. jsdom has no
  // layout, so the observer is a no-op: the canvas renders an unmeasured
  // frame, and the node cards are still in the DOM (they are the thing under
  // test). A FAKE size would make React Flow measure the nodes too, and that
  // path needs a DOMMatrixReadOnly jsdom does not have.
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
  postJSON.mockReset();
  postAction.mockReset();
  postJSON.mockResolvedValue({});
  postAction.mockResolvedValue({});
  getJSON.mockResolvedValue({ workflows: [], count: 0, templates: [] });
  location.hash = "";
});

/** The workflow the daemon holds. */
function nightly(): Wf {
  return {
    id: "w1",
    name: "nightly",
    enabled: true,
    trigger_kind: "cron",
    node_count: 2,
    nodes: [
      { id: "start", type: "trigger", label: "Every night", config: { kind: "cron", interval_sec: 60 } },
      { id: "fetch", type: "http", label: "Fetch", config: { method: "GET", url: "https://x" } },
    ],
    edges: [{ from: "start", to: "fetch" }],
  };
}

describe("the graph speaks the daemon's shape", () => {
  it("puts an unpositioned node on a grid, so an old graph still renders", () => {
    const { nodes } = toFlow({
      name: "g",
      nodes: [
        { id: "a", type: "trigger" },
        { id: "b", type: "tool" },
      ],
      edges: [],
    });
    expect(nodes[0].position).toEqual({ x: 0, y: 0 });
    expect(nodes[1].position).toEqual({ x: 240, y: 0 });
  });

  it("keeps a node's configuration and its reliability settings", () => {
    const { nodes } = toFlow({
      name: "g",
      nodes: [{ id: "a", type: "tool", config: { tool: "shell" }, timeout_sec: 30, retries: 2 }],
      edges: [],
    });
    expect(nodes[0].data.config).toEqual({ tool: "shell" });
    expect(nodes[0].data.settings).toEqual({
      timeout_sec: 30,
      retries: 2,
      retry_delay_sec: undefined,
    });
  });

  it("names the edge's port, and the default port stays unnamed", () => {
    const { edges } = toFlow({
      name: "g",
      nodes: [],
      edges: [
        { from: "a", to: "b" },
        { from: "a", to: "c", port: "error" },
      ],
    });
    // "out" is the kernel's default "" port — it is not a name.
    expect(edges[0].sourceHandle).toBe("out");
    expect(edges[0].label).toBeUndefined();
    expect(edges[1].sourceHandle).toBe("error");
    expect(edges[1].label).toBe("error");
  });

  it("turns the canvas back into the daemon's wire shape", () => {
    const wf = nightly();
    const { nodes, edges } = toFlow(wf);
    const back = fromFlow("nightly", "", nodes, edges);
    expect(back.nodes.map((n) => n.id)).toEqual(["start", "fetch"]);
    expect(back.nodes[0].config).toEqual({ kind: "cron", interval_sec: 60 });
    // The "out" handle is the kernel's default "" port — so it is no port.
    expect(back.edges).toEqual([{ from: "start", to: "fetch", port: undefined }]);
  });

  it("rounds a graph through the canvas without losing anything", () => {
    const wf = nightly();
    const back = fromFlow("nightly", "d", toFlow(wf).nodes, toFlow(wf).edges);
    expect(back.name).toBe("nightly");
    expect(back.nodes[1].config).toEqual({ method: "GET", url: "https://x" });
  });

  it("labels a connection with the port it leaves from", () => {
    const edges = connectEdge(
      { source: "a", target: "b", sourceHandle: "error", targetHandle: null },
      [],
    );
    expect(edges[0].label).toBe("error");
    const plain = connectEdge(
      { source: "a", target: "b", sourceHandle: "out", targetHandle: null },
      [],
    );
    expect(plain[0].label).toBeUndefined();
  });

  it("gives a new node an id no node on the canvas is using", () => {
    const first = freshWorkflowID("http", new Set());
    expect(first).toMatch(/^http_\d+$/);
    // The counter is a module global, so the id it hands out NEXT is known
    // from the one it just handed out. Handing that one in as "taken" is the
    // only way to ask the question the guard exists for: does the canvas skip
    // an id that is already on it?
    const n = Number(first.slice("http_".length));
    freshWorkflowID("http", new Set()); // http_(n+1) — the counter moves on
    const taken = new Set([`http_${n + 2}`]);
    expect(freshWorkflowID("http", taken)).not.toBe(`http_${n + 2}`);
  });
});

describe("the node card wears the type's tone", () => {
  const node: WorkflowGraphNode = {
    id: "fetch",
    type: "wf",
    position: { x: 0, y: 0 },
    data: {
      wfType: "http",
      label: "Fetch the page",
      config: { method: "GET", url: "https://api.example.com/x" },
    },
  };

  it("says what KIND of node it is, what it is called and what it does", () => {
    const { container } = render(
      withUI(
        <WorkflowGraph
          nodes={[node]}
          edges={[]}
          onNodesChange={vi.fn()}
          onEdgesChange={vi.fn()}
          onConnect={vi.fn()}
          onSelect={vi.fn()}
          onAddNode={vi.fn()}
        />,
      ),
    );
    // The card itself, not the palette next to it.
    const card = container.querySelector(".react-flow__node") as HTMLElement;
    expect(card).toBeTruthy();
    // The TYPE (its label in the catalogue), the operator's own name and the
    // one-line gist of the configuration.
    expect(within(card).getByText("Web request")).toBeTruthy();
    expect(within(card).getByText("Fetch the page")).toBeTruthy();
    expect(within(card).getByText("GET https://api.example.com/x")).toBeTruthy();
  });

  it("shows the ports a node declares, so a branch is visible", () => {
    // A condition declares two branches; a plain node declares one.
    const condition: WorkflowGraphNode = {
      id: "c",
      type: "wf",
      position: { x: 0, y: 0 },
      data: { wfType: "condition", label: "Check", config: {} },
    };
    render(
      withUI(
        <WorkflowGraph
          nodes={[condition]}
          edges={[]}
          onNodesChange={vi.fn()}
          onEdgesChange={vi.fn()}
          onConnect={vi.fn()}
          onSelect={vi.fn()}
          onAddNode={vi.fn()}
        />,
      ),
    );
    expect(screen.getByText("true")).toBeTruthy();
    expect(screen.getByText("false")).toBeTruthy();
  });

  it("offers every node type but the trigger in the palette", () => {
    const onAddNode = vi.fn();
    render(
      withUI(
        <WorkflowGraph
          nodes={[]}
          edges={[]}
          onNodesChange={vi.fn()}
          onEdgesChange={vi.fn()}
          onConnect={vi.fn()}
          onSelect={vi.fn()}
          onAddNode={onAddNode}
        />,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add Web request node" }));
    expect(onAddNode).toHaveBeenCalledWith("http");
    // The trigger is the graph's start, not something you add.
    expect(screen.queryByRole("button", { name: "Add Start node" })).toBeNull();
  });
});

describe("the canvas", () => {
  it("opens the workflow the address names", async () => {
    location.hash = "#workflows/nightly";
    getJSON.mockImplementation((path: string) =>
      path === "/api/workflows/show"
        ? Promise.resolve({ workflow: nightly() })
        : Promise.resolve({ workflows: [], count: 0 }),
    );
    render(withUI(<WorkflowCanvasV2 name="nightly" onClose={vi.fn()} />));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/workflows/show", { ref: "nightly" }),
    );
    await waitFor(() => expect(screen.getByText("Every night")).toBeTruthy());
  });

  it("saves the graph the canvas shows", async () => {
    location.hash = "#workflows/nightly";
    getJSON.mockImplementation((path: string) =>
      path === "/api/workflows/show"
        ? Promise.resolve({ workflow: nightly() })
        : Promise.resolve({ workflows: [], count: 0 }),
    );
    render(withUI(<WorkflowCanvasV2 name="nightly" onClose={vi.fn()} />));
    await waitFor(() => expect(screen.getByText("Every night")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Save workflow" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/workflows/save", {
        workflow: expect.objectContaining({
          name: "nightly",
          nodes: expect.any(Array),
          edges: expect.any(Array),
        }),
      }),
    );
    const sent = postJSON.mock.calls[0][1].workflow as { nodes: { id: string }[] };
    expect(sent.nodes?.map((n) => n.id)).toEqual(["start", "fetch"]);
  });

  it("cannot save over a workflow it could not read", async () => {
    location.hash = "#workflows/nightly";
    getJSON.mockRejectedValue(new Error("daemon is busy"));
    render(withUI(<WorkflowCanvasV2 name="nightly" onClose={vi.fn()} />));
    await waitFor(() => expect(screen.getByText("This workflow could not be opened")).toBeTruthy());
    expect((screen.getByRole("button", { name: "Save workflow" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Run workflow" }) as HTMLButtonElement).disabled).toBe(true);
    getJSON.mockResolvedValue({ workflow: nightly() });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText("Every night")).toBeTruthy());
    expect((screen.getByRole("button", { name: "Save workflow" }) as HTMLButtonElement).disabled).toBe(false);
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("offers nothing of the workflow before when the next one cannot be read", async () => {
    location.hash = "#workflows/nightly";
    getJSON.mockImplementation((path: string, args?: { ref?: string }) =>
      path !== "/api/workflows/show"
        ? Promise.resolve({ workflows: [], count: 0 })
        : args?.ref === "nightly"
          ? Promise.resolve({ workflow: nightly() })
          : Promise.reject(new Error("daemon is busy")),
    );
    const { rerender } = render(withUI(<WorkflowsV2 />));
    await waitFor(() => expect(screen.getByText("Every night")).toBeTruthy());
    // The app draws the page again when the address changes.
    location.hash = "#workflows/other";
    rerender(withUI(<WorkflowsV2 />));
    await waitFor(() => expect(screen.getByText("This workflow could not be opened")).toBeTruthy());
    expect((screen.getByRole("button", { name: "Save workflow" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Run workflow" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("runs what it saved, and says the run started", async () => {
    location.hash = "#workflows/nightly";
    getJSON.mockImplementation((path: string) =>
      path === "/api/workflows/show"
        ? Promise.resolve({ workflow: nightly() })
        : Promise.resolve({ workflows: [], count: 0 }),
    );
    render(withUI(<WorkflowCanvasV2 name="nightly" onClose={vi.fn()} />));
    await waitFor(() => expect(screen.getByText("Every night")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Run workflow" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/workflows/run", {
        ref: "nightly",
        payload: {},
        async: true,
      }),
    );
  });
});

describe("a trial run of a workflow that reads its input", () => {
  const reads = (value: string): Wf => ({
    name: "greet",
    nodes: [
      { id: "start", type: "trigger", config: { kind: "manual" } },
      { id: "say", type: "transform", config: { template: value } },
    ],
    edges: [{ from: "start", to: "say" }],
  });

  it("asks for the fields the steps read, and refuses broken JSON", async () => {
    render(withUI(<WorkflowCanvasV2 name="greet" initial={reads("{{trigger.payload.who.name}} {{ trigger.payload.n }}")} onClose={() => {}} />));
    fireEvent.click(await screen.findByRole("button", { name: "Run workflow" }));
    const input = (await screen.findByLabelText("Input")) as HTMLTextAreaElement;
    expect(JSON.parse(input.value)).toEqual({ who: { name: "" }, n: "" });

    fireEvent.change(input, { target: { value: "{who" } });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(await screen.findByText(/not valid JSON/)).toBeTruthy();
    expect(postJSON).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '{"n":5}' } });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/workflows/run", { ref: "greet", payload: { n: 5 }, async: true }));
  });

  it("does not let a template start by itself until it is turned on", async () => {
    const draft: Wf = { ...reads("x"), nodes: [{ id: "start", type: "trigger", config: { kind: "cron", every: "24h" } }, { id: "say", type: "transform", config: { template: "x" } }] };
    render(withUI(<WorkflowCanvasV2 name="daily" initial={{ ...draft, fromTemplate: true }} onClose={() => {}} />));
    const save = await screen.findByRole("button", { name: "Save workflow" });
    fireEvent.click(save);
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/workflows/enable", { ref: "daily", enabled: "false" }));
    // Somebody may have turned it on since.
    fireEvent.click(save);
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(2));
    expect(postAction).toHaveBeenCalledTimes(1);
  });

  it("offers the example of its template, and takes plain text", async () => {
    render(withUI(<WorkflowCanvasV2 name="greet" initial={{ ...reads("{{trigger.payload}}"), example: "Ada" }} onClose={() => {}} />));
    fireEvent.click(await screen.findByRole("button", { name: "Run workflow" }));
    expect(((await screen.findByLabelText("Input")) as HTMLTextAreaElement).value).toBe("Ada");
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/workflows/run", { ref: "greet", payload: "Ada", async: true }));
  });
});

describe("the two consoles share one canvas", () => {
  it("the V2 table opens the canvas the address names", async () => {
    location.hash = "#workflows/nightly";
    getJSON.mockImplementation((path: string) =>
      path === "/api/workflows/show"
        ? Promise.resolve({ workflow: nightly() })
        : Promise.resolve({ workflows: [], count: 0 }),
    );
    render(withUI(<WorkflowsV2 />));
    // The table stands down and the canvas takes its place.
    await waitFor(() => expect(screen.getByRole("button", { name: "Back to list" })).toBeTruthy());
    expect(screen.queryByRole("list", { name: "Workflows" })).toBeNull();
  });

  it("the create flow hands the canvas an UNSAVED graph", async () => {
    location.hash = "#workflows/_new";
    getJSON.mockResolvedValue({ workflows: [], count: 0, templates: [] });
    render(withUI(<WorkflowsV2 />));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Workflow name"), {
      target: { value: "my-fetch" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create workflow" }));
    // The canvas opens on the new graph — and the daemon is NOT asked for it,
    // because it does not exist yet.
    await waitFor(() => expect(screen.getByRole("button", { name: "Back to list" })).toBeTruthy());
    expect(getJSON).not.toHaveBeenCalledWith("/api/workflows/show", { ref: "my-fetch" });
    expect(screen.getByText("my-fetch")).toBeTruthy();
  });

  it("leaving the canvas gives the address back", async () => {
    location.hash = "#workflows/nightly";
    getJSON.mockImplementation((path: string) =>
      path === "/api/workflows/show"
        ? Promise.resolve({ workflow: nightly() })
        : Promise.resolve({ workflows: [], count: 0 }),
    );
    render(withUI(<WorkflowsV2 />));
    const back = await screen.findByRole("button", { name: "Back to list" });
    fireEvent.click(back);
    await waitFor(() => expect(location.hash).toBe("#workflows"));
  });
});
