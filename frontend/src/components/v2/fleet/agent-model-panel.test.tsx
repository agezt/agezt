// @vitest-environment jsdom
// The Model panel — what it explains, and the editor it no longer draws.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7c is the first panel that moves up out of `features/`, and it moves
// with a DELETION: the panel used to carry its own model editor and its own
// `/api/agents/edit` write. A test that only asked "does the panel still show
// the route" would pass against a panel that kept the second editor too — so
// the tests below ask what the panel must NOT do as well as what it must.
//
// The other thing this file pins is the two reads the panel still makes for
// itself (`/api/chains`, `/api/catalog`). They are deliberate: they are the
// daemon's GLOBAL registries, no tab badge folds from them, and moving them
// into the shell would fire them for every agent detail and every tab.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";

const { getJSON, postJSON } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

import { AgentModelPanel } from "@/components/v2/fleet/agent-model-panel";

beforeAll(() => {
  Element.prototype.scrollIntoView = function () {};
});

afterEach(cleanup);

const PROFILE = { id: "01", slug: "ops", enabled: true, soul: "Operate.", model: "gpt-5", task_type: "ops" };

/** The two global registries the panel reads for itself. */
function registries(over: { chains?: Record<string, string[]>; catalog?: unknown } = {}) {
  return (path: string) => {
    if (path === "/api/chains") return Promise.resolve({ chains: over.chains ?? {} });
    if (path === "/api/catalog") return Promise.resolve(over.catalog ?? { providers: [] });
    return Promise.resolve({});
  };
}

function panel(props: Partial<React.ComponentProps<typeof AgentModelPanel>> = {}) {
  return render(
    <AgentModelPanel profile={PROFILE} routing={null} provLog={[]} onManage={() => {}} {...props} />,
  );
}

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  getJSON.mockImplementation(registries());
});

describe("the Model panel's route", () => {
  it("prints the model, the task type and the chain that task type resolves to", () => {
    panel({ routing: { chains: { ops: ["gpt-5", "gpt-5-mini"] } } });

    expect(screen.getByText("primary model")).toBeTruthy();
    expect(screen.getByText("gpt-5")).toBeTruthy();
    expect(screen.getByText("task type")).toBeTruthy();
    expect(screen.getByText("ops")).toBeTruthy();
    // The global per-task chain is a different route from the agent's own
    // model, and the panel says which is which.
    expect(screen.getByText("task chain (global)")).toBeTruthy();
    expect(screen.getByText("gpt-5 → gpt-5-mini")).toBeTruthy();
  });

  it("says an agent with no model runs on the daemon's default", () => {
    panel({ profile: { ...PROFILE, model: "" } });

    expect(screen.getByText("(daemon default)")).toBeTruthy();
  });

  it("expands a named chain from the daemon's own registry", async () => {
    getJSON.mockImplementation(registries({ chains: { fast: ["gpt-5", "gpt-5-mini"] } }));
    panel({ profile: { ...PROFILE, model: "@fast" } });

    expect(screen.getByText("fast")).toBeTruthy();
    // The expansion is the row that answers "what will it actually run", and it
    // can only be drawn once the registry has answered.
    await waitFor(() => expect(screen.getByText(/· 2 models/)).toBeTruthy());
    expect(screen.getByText("chain expands to")).toBeTruthy();
    expect(screen.getAllByText("gpt-5").length).toBeGreaterThan(0);
    expect(screen.getByText("gpt-5-mini")).toBeTruthy();
    // A chain the registry HAS must not also be reported as missing.
    expect(screen.queryByText(/no such chain/)).toBeNull();
  });

  it("says one model for a chain of one", async () => {
    getJSON.mockImplementation(registries({ chains: { solo: ["gpt-5"] } }));
    panel({ profile: { ...PROFILE, model: "@solo" } });

    await waitFor(() => expect(screen.getByText(/· 1 model\b/)).toBeTruthy());
    expect(screen.queryByText(/· 1 models/)).toBeNull();
  });

  it("says a chain the registry does not have falls through to the default", async () => {
    getJSON.mockImplementation(registries({ chains: {} }));
    panel({ profile: { ...PROFILE, model: "@gone" } });

    await waitFor(() =>
      expect(screen.getByText("@gone — no such chain (falls through to default)")).toBeTruthy(),
    );
    // Nothing is invented: a chain the daemon does not have expands to nothing.
    expect(screen.queryByText("chain expands to")).toBeNull();
  });

  it("prints the per-agent fallback chain, and says when there is none", () => {
    const { unmount } = panel({ profile: { ...PROFILE, fallbacks: ["gpt-4.1", "gpt-4o"] } });
    expect(screen.getByText("fallback chain")).toBeTruthy();
    expect(screen.getByText("gpt-4.1")).toBeTruthy();
    expect(screen.getByText("gpt-4o")).toBeTruthy();
    // In ORDER: a fallback chain is a ladder, and the first rung is the one
    // that runs first. A row that printed the same two ids backwards would
    // still contain both words.
    const row = screen.getByText("fallback chain").parentElement!;
    expect(row.textContent).toBe("fallback chaingpt-4.1gpt-4o");
    unmount();

    panel();
    expect(screen.getByText("none — uses the per-task chain only")).toBeTruthy();
  });

  it("says a missing task type as a dash, not as nothing", () => {
    panel({ profile: { ...PROFILE, task_type: undefined } });

    // The row is printed with the daemon's own blank spelled out — a row that
    // vanished would read as "this agent has no task type row at all".
    expect(screen.getByText("task type")).toBeTruthy();
    expect(screen.getByText("—")).toBeTruthy();
  });

  it("does not print a per-agent fallback chain under a named chain", () => {
    getJSON.mockImplementation(registries({ chains: { fast: ["gpt-5"] } }));
    panel({ profile: { ...PROFILE, model: "@fast", fallbacks: ["gpt-4.1"] } });

    // A chain is self-contained: the governor ignores per-agent fallbacks, so
    // printing them beside it would describe a route that does not run.
    expect(screen.queryByText("fallback chain")).toBeNull();
    expect(screen.queryByText("gpt-4.1")).toBeNull();
  });

  it("reads the two global registries itself, and survives a daemon that cannot answer", async () => {
    getJSON.mockImplementation((path: string) =>
      path === "/api/chains" || path === "/api/catalog"
        ? Promise.reject(new Error("daemon unreachable"))
        : Promise.resolve({}),
    );
    panel();

    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/chains"));
    expect(getJSON).toHaveBeenCalledWith("/api/catalog");
    // The route is the daemon's own row; a registry that failed only costs the
    // expansion and the health dot.
    expect(screen.getByText("gpt-5")).toBeTruthy();
  });
});

describe("the Model panel's routing and fallbacks", () => {
  it("says the route is under fallback pressure, and prints the hop", () => {
    panel({
      provLog: [
        { kind: "fallback", failed: "gpt-5", next: "gpt-4.1", task_type: "ops", reason: "429", ts_unix_ms: 1 },
      ],
    });

    expect(screen.getByText("fallback pressure")).toBeTruthy();
    expect(screen.getByText("1 recent fallback hop(s) recorded for this model/task")).toBeTruthy();
    expect(screen.getByText("fallback")).toBeTruthy();
    expect(screen.getByText("degraded")).toBeTruthy();
    expect(screen.getByText("ops — 429")).toBeTruthy();
    expect(
      screen.getByText(/a model in this route\/chain has been failing over recently/),
    ).toBeTruthy();
  });

  it("clips a long hop reason instead of printing a paragraph", () => {
    const reason = "x".repeat(120);
    panel({ provLog: [{ kind: "fallback", failed: "gpt-5", next: "gpt-4.1", reason, ts_unix_ms: 1 }] });

    // Eighty characters, the last one an ellipsis — and the whole reason is
    // still the row's title, so clipping loses nothing.
    const printed = screen.getByText(new RegExp(`^${"x".repeat(79)}…$`));
    expect(printed.getAttribute("title")).toBe(reason);
  });

  it("says the route is stable when nothing failed over", () => {
    panel({ provLog: [] });

    expect(screen.getByText("stable route")).toBeTruthy();
    expect(screen.getByText("no recent fallback hop recorded for this model/task")).toBeTruthy();
    expect(screen.getByText("no routing or fallback events relevant to this agent's model/task")).toBeTruthy();
    expect(screen.queryByText(/has been failing over recently/)).toBeNull();
  });

  it("waits for the shell's fold instead of inventing an empty one", () => {
    panel({ provLog: null });

    // `null` is "the shell has not read it yet" and `[]` is "the daemon said
    // none" — the two are different answers and the panel must not print the
    // second for the first.
    expect(screen.getByText("loading…")).toBeTruthy();
    expect(screen.queryByText("no routing or fallback events relevant to this agent's model/task")).toBeNull();
  });

  it("prints at most thirty hops", () => {
    const rows = Array.from({ length: 35 }, (_, i) => ({
      kind: "ok",
      primary: `model-${i}`,
      ts_unix_ms: i,
    }));
    panel({ provLog: rows });

    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(30);
  });

  it("prints a hop whose model is unknown as the daemon's own text", () => {
    panel({ provLog: [{ kind: "", primary: "", ts_unix_ms: 1 }] });

    // No model to chip: the row falls back to the summary's text rather than
    // printing an empty chip.
    expect(screen.getByText("?")).toBeTruthy();
  });
});

describe("the Model panel's hand-offs", () => {
  it("offers the routing chains always and the fallback chains only under a chain", () => {
    const onManage = vi.fn();
    const { unmount } = panel({ onManage });
    expect(screen.queryByRole("button", { name: /Edit fallback chains/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Edit routing chains/ }));
    expect(onManage).toHaveBeenCalledWith("routing");
    unmount();

    getJSON.mockImplementation(registries({ chains: { fast: ["gpt-5"] } }));
    panel({ profile: { ...PROFILE, model: "@fast" }, onManage });
    fireEvent.click(screen.getByRole("button", { name: /Edit fallback chains/ }));
    expect(onManage).toHaveBeenCalledWith("chains");
  });
});

describe("the editor the Model panel no longer draws", () => {
  it("has no picker and no save, and writes nothing", () => {
    panel({ profile: { ...PROFILE, model: "@fast" } });

    expect(screen.queryByTitle("Choose model")).toBeNull();
    expect(screen.queryByRole("button", { name: /Save/ })).toBeNull();
    expect(screen.queryByText(/unsaved/)).toBeNull();
    expect(postJSON).not.toHaveBeenCalled();
    // The model card above the panel is the surface's ONE editor, so the panel
    // says where the write lives instead of drawing a second one.
    expect(
      screen.getByText("The model and its fallback chain are edited from the model card above this panel."),
    ).toBeTruthy();
  });

  it("imports no feature, so R2 holds without an allowance", () => {
    const src = readFileSync("src/components/v2/fleet/agent-model-panel.tsx", "utf8");
    expect(src).not.toContain("@/features/");
  });
});
