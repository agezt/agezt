// @vitest-environment jsdom
// The Fallback Chains page: the chains and their models in order, the marks on a model that
// cannot run, the draft and the exact body a save sends, and the two dialogs.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";

const { getJSON, postJSON, toast } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

vi.mock("@/components/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
  }),
}));

import { ChainsV2 } from "@/components/v2/connect/chains";
import { DeleteChainDialog, RenameChainDialog } from "@/components/v2/connect/chains-dialogs";

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a control down.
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

// ───────────────────────────── the fixtures ─────────────────────────────

/** The keyed provider carries the runnable model; the unkeyed one carries two
 *  models that cannot run — so health has all three verdicts available. */
function makeCatalog() {
  return {
    provider_count: 2,
    api_synced_at: "2026-12-20T00:00:00Z",
    api_source_url: "https://models.dev/api.json",
    providers: [
      {
        id: "deepseek",
        name: "DeepSeek",
        credentialed: true,
        env: ["DEEPSEEK_API_KEY"],
        model_count: 1,
        models: [{ id: "deepseek-chat", name: "DeepSeek Chat", context: 64000 }],
      },
      {
        id: "openai",
        name: "OpenAI",
        credentialed: false,
        env: [],
        model_count: 2,
        models: [
          { id: "gpt-4o", name: "GPT-4o", context: 128000 },
          { id: "o3", name: "O3", context: 200000 },
        ],
      },
    ],
  };
}

/** The daemon's answer: chains deliberately UNSORTED (slow first), fast is the
 *  default and referenced by two agents and one task type, and "gone" dangles. */
function makeChainsData(over: Record<string, unknown> = {}) {
  return {
    chains: {
      slow: ["deepseek-chat"],
      fast: ["deepseek-chat", "gpt-4o"],
    },
    default: "fast",
    usage: {
      fast: { agents: ["writer", "coder"], tasks: ["summarise"] },
      __dangling__: ["gone"],
    },
    ...over,
  };
}

function mockAPI({
  chainsData = makeChainsData() as ReturnType<typeof makeChainsData>,
  catalog = makeCatalog() as ReturnType<typeof makeCatalog>,
  chainsError,
  catalogError,
}: {
  chainsData?: ReturnType<typeof makeChainsData>;
  catalog?: ReturnType<typeof makeCatalog>;
  chainsError?: string;
  catalogError?: string;
} = {}) {
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/chains") {
      if (chainsError) return Promise.reject(new Error(chainsError));
      return Promise.resolve(chainsData);
    }
    if (path === "/api/catalog") {
      if (catalogError) return Promise.reject(new Error(catalogError));
      return Promise.resolve(catalog);
    }
    return Promise.reject(new Error("unexpected GET " + path));
  });
}

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  toast.mockReset();
  postJSON.mockResolvedValue({ applied: "live", chain_count: 2, default: "fast", saved: true });
  mockAPI();
});

afterEach(cleanup);

function region(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

/** The models of a chain as the page lists them. */
const ladder = (name: string) =>
  within(screen.getByRole("list", { name: `Models of ${name}, in order` })).getAllByRole("listitem");

/** Opens the menu of a chain and picks an entry. */
async function pick(chain: string, entry: string) {
  fireEvent.keyDown(within(region(chain)).getByRole("button", { name: `More for ${chain}` }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: entry }));
}

const saveButton = () => screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement;

// ───────────────────────────── the page and the sections ─────────────────────────────

describe("ChainsV2 — the page and the chain sections", () => {
  it("renders the heading, description, sorted sections, default badge, counts and usage", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    expect(
      screen.getByRole("heading", { level: 1, name: "Fallback Chains" }),
    ).toBeTruthy();
    // Sorted by name even though the daemon listed "slow" first.
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["fast", "slow"]);

    const fast = region("fast");
    expect(within(fast).getByText("Default")).toBeTruthy();
    const used = within(fast).getByText("Used by 2 agents and for 1 kind of work");
    expect(used.getAttribute("title")).toBe("Agents: writer, coder. Kinds of work: summarise");
    // How to write it in a setting.
    expect(within(fast).getByText("@fast")).toBeTruthy();

    expect(within(region("slow")).queryByText("Default")).toBeNull();
    expect(within(region("slow")).getByText("Not used yet")).toBeTruthy();
  });

  it("puts the default chain first, whatever its name", async () => {
    mockAPI({ chainsData: makeChainsData({ default: "slow" }) });
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "slow" });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["slow", "fast"]);
  });

  it("shows the dangling-reference notice naming every undefined @name", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });
    expect(screen.getByText(/“gone” is still used somewhere, but there is no such chain/)).toBeTruthy();
  });

  it("draws no dangling notice when nothing dangles", async () => {
    mockAPI({ chainsData: makeChainsData({ usage: {} }) });
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });
    expect(screen.queryByText(/is still used somewhere/)).toBeNull();
  });

  it("lists the models of a chain in order and marks the ones that cannot run", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    const [first, second] = ladder("fast");
    expect(within(first).getByText("deepseek-chat")).toBeTruthy();
    expect(within(second).getByText("gpt-4o")).toBeTruthy();
    // gpt-4o has no key: the list says so where it stands. What can run has no mark.
    expect(within(second).getByText("No key").getAttribute("title")).toBe("Add a key for its service in Models & Keys");
    expect(within(first).queryByText("No key")).toBeNull();
  });

  it("warns when a chain has no models — it cannot be saved that way", async () => {
    mockAPI({ chainsData: makeChainsData({ chains: { empty: [] }, default: "", usage: {} }) });
    render(<ChainsV2 />);
    const empty = await screen.findByRole("region", { name: "empty" });
    expect(
      within(empty).getByText("This chain has no model yet. Add one before you save."),
    ).toBeTruthy();
    expect(within(empty).queryByRole("list")).toBeNull();
  });

  it("draws the all-bad, primary-bad and ok health verdicts separately", async () => {
    mockAPI({
      chainsData: makeChainsData({
        chains: {
          allbad: ["gpt-4o", "o3"],
          primarybad: ["gpt-4o", "deepseek-chat"],
          ok: ["deepseek-chat", "gpt-4o"],
        },
        default: "",
        usage: {},
      }),
    });
    render(<ChainsV2 />);
    await screen.findByRole("region", { name: "allbad" });

    expect(
      within(region("allbad")).getByText(
        "None of these models can run now, so work with this chain goes to the default model.",
      ),
    ).toBeTruthy();
    expect(
      within(region("allbad")).getAllByText("No key").length,
    ).toBeGreaterThanOrEqual(2);

    expect(
      within(region("primarybad")).getByText(
        "The first model cannot run now, so the next one is used from the start.",
      ),
    ).toBeTruthy();

    const ok = region("ok");
    expect(within(ok).queryByText(/None of these models can run/)).toBeNull();
    expect(within(ok).queryByText(/The first model cannot run/)).toBeNull();
  });

  it("shows the loading state while the chain set is in flight", () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/chains") return new Promise(() => {});
      return Promise.resolve(makeCatalog());
    });
    render(<ChainsV2 />);
    expect(screen.getByText("Loading Fallback chains…")).toBeTruthy();
  });

  it("shows the error state with a retry that reloads, never an empty list", async () => {
    mockAPI({ chainsError: "chains offline" });
    render(<ChainsV2 />);
    await screen.findByText("chains offline");
    expect(screen.queryByText("No chain yet")).toBeNull();

    mockAPI();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByRole("heading", { level: 2, name: "fast" });
  });

  it("shows the empty state and creates the first chain from it", async () => {
    // The daemon's chain map is nullable; a null answer reads as the empty set.
    mockAPI({ chainsData: makeChainsData({ chains: null, default: "", usage: {} }) });
    render(<ChainsV2 />);
    expect(await screen.findByText("No chain yet")).toBeTruthy();
    expect(
      screen.getByText(
        "A chain is a list of models. Choose it where you would choose one model, and when the first does not answer, the next one takes over.",
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Create a chain/ }));
    const created = await screen.findByRole("region", { name: "new-chain" });
    expect(within(created).getByText(/has no model yet/)).toBeTruthy();
    // Creating a chain is a draft change: Save is enabled.
    expect(saveButton().disabled).toBe(false);
  });

  it("treats a failed catalog read as 'no health to show' — it never hides the chains", async () => {
    mockAPI({ catalogError: "catalog offline" });
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });
    expect(within(region("fast")).queryByText("No key")).toBeNull();
    expect(screen.queryByText(/None of these models can run/)).toBeNull();
    expect(screen.queryByText("catalog offline")).toBeNull();
  });

  it("reloads on demand", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });
    const before = getJSON.mock.calls.filter((c) => c[0] === "/api/chains").length;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => {
      const after = getJSON.mock.calls.filter((c) => c[0] === "/api/chains").length;
      expect(after).toBe(before + 1);
    });
  });
});

// ───────────────────────────── the chain editor ─────────────────────────────

describe("ChainsV2 — editing the draft", () => {
  it("adds a chain under the first free new-chain name", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    fireEvent.click(screen.getByRole("button", { name: "New chain" }));
    await screen.findByRole("region", { name: "new-chain" });

    fireEvent.click(screen.getByRole("button", { name: "New chain" }));
    await screen.findByRole("region", { name: "new-chain-2" });
  });

  it("keeps Save disabled until something changes", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });
    expect(saveButton().disabled).toBe(true);

    fireEvent.click(within(region("fast")).getAllByTitle("Remove")[0]);
    await waitFor(() =>
      expect(saveButton().disabled).toBe(false),
    );
  });

  it("moves a model up and down, and the ends cannot move further", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });
    const fast = region("fast");
    const up = within(fast).getAllByTitle("Move up") as HTMLButtonElement[];
    const down = within(fast).getAllByTitle("Move down") as HTMLButtonElement[];
    expect(up[0].disabled).toBe(true);
    expect(up[1].disabled).toBe(false);
    expect(down[0].disabled).toBe(false);
    expect(down[1].disabled).toBe(true);

    fireEvent.click(down[0]);
    await waitFor(() => expect(within(ladder("fast")[0]).getByText("gpt-4o")).toBeTruthy());
    // And back up again.
    fireEvent.click(within(region("fast")).getByRole("button", { name: "Move deepseek-chat up" }));
    await waitFor(() => expect(within(ladder("fast")[0]).getByText("deepseek-chat")).toBeTruthy());
  });

  it("undoes the changes of the draft without asking the daemon", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });
    fireEvent.click(within(region("fast")).getAllByTitle("Remove")[0]);
    // Reading again would drop the draft, so it is not offered beside one.
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    const reads = getJSON.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Undo changes" }));
    expect(ladder("fast")).toHaveLength(2);
    expect(saveButton().disabled).toBe(true);
    expect(getJSON.mock.calls.length).toBe(reads);
  });

  it("removes a model from the ladder and the next one becomes primary", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });
    const fast = region("fast");

    fireEvent.click(within(fast).getAllByTitle("Remove")[0]);
    await waitFor(() => expect(ladder("fast")).toHaveLength(1));
    expect(within(ladder("fast")[0]).getByText("gpt-4o")).toBeTruthy();
  });

  it("makes a chain the default and clears it again, and Save follows", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    await pick("slow", "Use as the default");
    await waitFor(() => expect(within(region("slow")).getByText("Default")).toBeTruthy());
    expect(within(region("fast")).queryByText("Default")).toBeNull();
    expect(saveButton().disabled).toBe(false);

    // The same entry takes it back, and then there is no default at all.
    await pick("slow", "Do not use as the default");
    await waitFor(() => expect(within(region("slow")).queryByText("Default")).toBeNull());
    expect(within(region("fast")).queryByText("Default")).toBeNull();
  });

  it("adds a runnable model through the shared V2 picker, and never offers an unkeyed one", async () => {
    mockAPI({
      chainsData: makeChainsData({
        chains: { slow: ["gpt-4o"] },
        default: "",
        usage: {},
      }),
    });
    render(<ChainsV2 />);
    const slow = await screen.findByRole("region", { name: "slow" });

    fireEvent.click(within(slow).getByRole("button", { name: "Add a model to slow" }));
    const listbox = await screen.findByRole("listbox");
    // The keyed model is offered; the unkeyed gpt-4o (already in the ladder) is not.
    const option = within(listbox).getByRole("option", { name: /DeepSeek Chat/ });
    expect(within(listbox).queryByRole("option", { name: /GPT-4o/ })).toBeNull();
    // No chain-of-chains: the ladder's picker asks for a model id, not an @name,
    // so the chains group the picker can offer elsewhere is absent here.
    expect(within(listbox).queryByRole("group", { name: "Fallback chains" })).toBeNull();
    expect(within(listbox).getAllByRole("option")).toHaveLength(1);

    fireEvent.click(option);
    await waitFor(() => expect(ladder("slow")).toHaveLength(2));
    expect(within(ladder("slow")[1]).getByText("deepseek-chat")).toBeTruthy();
    expect(saveButton().disabled).toBe(false);
  });

  it("refuses a duplicate model with an info toast instead of doubling it", async () => {
    mockAPI({
      chainsData: makeChainsData({
        chains: { fast: ["deepseek-chat"] },
        default: "",
        usage: {},
      }),
    });
    render(<ChainsV2 />);
    await screen.findByRole("region", { name: "fast" });

    fireEvent.click(screen.getByRole("button", { name: "Add a model to fast" }));
    const listbox = await screen.findByRole("listbox");
    fireEvent.click(within(listbox).getByRole("option", { name: /DeepSeek Chat/ }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "deepseek-chat is in “fast” already",
        "info",
      ),
    );
    expect(ladder("fast")).toHaveLength(1);
    expect(saveButton().disabled).toBe(true);
  });
});

// ───────────────────────────── saving ─────────────────────────────

describe("ChainsV2 — saving", () => {
  it("posts the whole chain set and the default on save, toasts the count, and goes clean", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    fireEvent.click(within(region("fast")).getAllByTitle("Move down")[0]);
    fireEvent.click(saveButton());

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/chains/set", {
        chains: {
          slow: ["deepseek-chat"],
          fast: ["gpt-4o", "deepseek-chat"],
        },
        default: "fast",
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Saved 2 chains", "success"),
    );
    await waitFor(() =>
      expect(saveButton().disabled).toBe(true),
    );
  });

  it("toasts the count in singular for one chain", async () => {
    postJSON.mockResolvedValue({ applied: "live", chain_count: 1, default: "", saved: true });
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    fireEvent.click(within(region("fast")).getAllByTitle("Remove")[0]);
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Saved 1 chain", "success"),
    );
  });

  it("reports unknown models as an info notice after saving them", async () => {
    postJSON.mockResolvedValue({
      applied: "live",
      chain_count: 2,
      default: "fast",
      saved: true,
      unknown_models: ["ghost"],
    });
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    fireEvent.click(within(region("fast")).getAllByTitle("Remove")[0]);
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Saved. One model is not in the list of models: ghost",
        "info",
      ),
    );
  });

  it("blocks a save with an empty chain and says which chain to fill", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    fireEvent.click(screen.getByRole("button", { name: "New chain" }));
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Add at least one model to: new-chain",
        "error",
      ),
    );
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("reports a failed save as the daemon's message", async () => {
    postJSON.mockRejectedValue(new Error("daemon busy"));
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    fireEvent.click(within(region("fast")).getAllByTitle("Remove")[0]);
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("daemon busy", "error"),
    );
  });
});

// ───────────────────────────── the shared dialogs ─────────────────────────────

describe("ChainsV2 — the shared rename dialog", () => {
  it("opens on the chain name, holds the slug and collision errors inline, then renames and follows the default", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    await pick("fast", "Rename");
    const dialog = await screen.findByRole("dialog", { name: "Rename “fast”" });
    const input = within(dialog).getByLabelText("Chain name") as HTMLInputElement;
    expect(input.value).toBe("fast");

    // A bad slug is refused inline, and the dialog stays open on the draft.
    fireEvent.change(input, { target: { value: "Fast" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "Use lower-case letters, digits and dashes, for example fast-cheap",
    );

    // A name that already exists is refused too.
    fireEvent.change(input, { target: { value: "slow" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "A chain named “slow” already exists",
    );

    // A valid name renames, closes, moves the default with it, and marks dirty.
    fireEvent.change(input, { target: { value: "  quick  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const quick = await screen.findByRole("region", { name: "quick" });
    expect(within(quick).getByText("Default")).toBeTruthy();
    expect(ladder("quick")).toHaveLength(2);
    expect(screen.queryByRole("region", { name: "fast" })).toBeNull();
    expect(saveButton().disabled).toBe(false);
  });

  it("commits on Enter and closes on Cancel without changing anything", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    await pick("fast", "Rename");
    let dialog = await screen.findByRole("dialog", { name: "Rename “fast”" });
    // The field's accessible name is the label, not only the <label for> match.
    expect(within(dialog).getByRole("textbox", { name: "Chain name" })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Chain name"), {
      target: { value: "ignored" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(region("fast")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);

    await pick("fast", "Rename");
    dialog = await screen.findByRole("dialog", { name: "Rename “fast”" });
    const input = within(dialog).getByLabelText("Chain name");
    fireEvent.change(input, { target: { value: "quick" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByRole("region", { name: "quick" })).toBeTruthy();
  });

  it("closes as a no-op when the name did not change", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    await pick("fast", "Rename");
    const dialog = await screen.findByRole("dialog", { name: "Rename “fast”" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(region("fast")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });
});

describe("ChainsV2 — the shared delete dialog", () => {
  it("names who still references the chain before asking", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    await pick("fast", "Delete");
    const dialog = await screen.findByRole("dialog", { name: "Delete “fast”?" });

    expect(
      within(dialog).getByText(
        "It is still used by 2 agents (writer, coder) and 1 kind of work (summarise). That work goes to the default chain, or to the default model.",
      ),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(region("fast")).toBeTruthy();
  });

  it("deletes the chain on confirm, clears the default with it, and marks dirty", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    await pick("fast", "Delete");
    const dialog = await screen.findByRole("dialog", { name: "Delete “fast”?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("region", { name: "fast" })).toBeNull());
    const slow = region("slow");
    // fast was the default, so the deletion clears it.
    expect(within(slow).queryByText("Default")).toBeNull();
    expect(saveButton().disabled).toBe(false);

    // The cleared default is what the daemon is told, not just what the badge hides.
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/chains/set", {
        chains: { slow: ["deepseek-chat"] },
        default: "",
      }),
    );
  });

  it("words the plain fall-through sentence for an unreferenced chain", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "fast" });

    await pick("slow", "Delete");
    const dialog = await screen.findByRole("dialog", { name: "Delete “slow”?" });
    expect(
      within(dialog).getByText(
        "Nothing uses it. What asks for it later goes to the default chain, or to the default model.",
      ),
    ).toBeTruthy();
  });
});

describe("the shared Routing dialogs on their own", () => {
  it("RenameChainDialog renders nothing closed, trims its draft and commits once", async () => {
    const onRename = vi.fn();
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <RenameChainDialog
        open={false}
        onOpenChange={onOpenChange}
        from="fast"
        chains={{ fast: ["a"], slow: ["b"] }}
        onRename={onRename}
      />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <RenameChainDialog
        open
        onOpenChange={onOpenChange}
        from="fast"
        chains={{ fast: ["a"], slow: ["b"] }}
        onRename={onRename}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Rename “fast”" });
    expect(
      within(dialog).getByText(/Only the name changes/),
    ).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Chain name"), {
      target: { value: "  quick  " },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(onRename).toHaveBeenCalledWith("quick"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("DeleteChainDialog renders its message and confirms the deletion", async () => {
    const onDelete = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <DeleteChainDialog
        open
        onOpenChange={onOpenChange}
        name="fast"
        usage={{ agents: ["writer"] }}
        onDelete={onDelete}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Delete “fast”?" });
    expect(
      within(dialog).getByText(
        "It is still used by 1 agent (writer). That work goes to the default chain, or to the default model.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

// ───────────────────────────── the wiring and the rules ─────────────────────────────

describe("ChainsV2 — the wiring and the one copy of the rules", () => {
  it("wires ChainsV2 into the App's dispatch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/connect/chains")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/connect\/chains"\)\.then\(\(m\) => \(\{ default: m\.ChainsV2 \}\)\)/,
    );
    expect(app).toMatch(/active === "chains" \? \(\s*<ChainsV2 \/>\s*\) :/);
    expect(app).toContain("connectView ?");
    expect(app).toMatch(/connectView \? \(\s*connectView\s*\) :/);

  });

  it("keeps the rules in lib/chains.ts, free of features and components", () => {
    const lib = readFileSync("src/lib/chains.ts", "utf8");
    expect(lib).not.toContain("@/features/");
    expect(lib).not.toContain("@/components/");
    for (const fn of [
      "chainsUsageMap",
      "chainUsageFor",
      "chainsDangling",
      "chainsDanglingSentence",
      "chainNames",
      "chainsDirty",
      "newChainName",
      "chainToggleDefault",
      "chainsSaveProblem",
      "chainsSaveToast",
      "chainHasModel",
      "chainWithModel",
      "chainDuplicateModelToast",
      "chainRenameError",
      "chainRenameTitle",
      "chainDeleteTitle",
      "chainDeleteMessage",
      "chainUsageLabel",
      "chainAgentsTitle",
      "chainTasksTitle",
      "chainUsedBy",
      "chainHealth",
      "chainHealthWarning",
      "chainModelHealthLabel",
      "chainModelHealthTitle",
    ]) {
      expect(lib, `lib/chains.ts exports ${fn}`).toContain(`export function ${fn}`);
    }
    expect(lib).toContain('export const CHAINS_TITLE = "Fallback Chains"');
    expect(lib).toContain("export interface ChainUsage");
    expect(lib).toContain("export type ChainUsageMap");
  });

  it("has the V2 surface read lib/chains.ts and import no feature or legacy primitive", () => {
    for (const file of ["chains.tsx", "chains-dialogs.tsx"]) {
      const src = readFileSync(`src/components/v2/connect/${file}`, "utf8");
      expect(src, `${file} reads the shared rules`).toContain('from "@/lib/chains"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
      expect(src, `${file} borrows no legacy page`).not.toContain("@/components/ui/page");
    }
    const surface = readFileSync("src/components/v2/connect/chains.tsx", "utf8");
    expect(surface).toContain('from "./chains-dialogs"');
    expect(surface).toContain('from "@/components/v2/model-picker"');
    expect(surface).toContain("ModelPicker");
    expect(surface).toContain("allowChains={false}");
  });

  it("writes the rename and delete dialogs once and the surface opens them", () => {
    const surface = readFileSync("src/components/v2/connect/chains.tsx", "utf8");
    const dialogs = readFileSync("src/components/v2/connect/chains-dialogs.tsx", "utf8");

    expect(surface).toContain("RenameChainDialog");
    expect(surface).toContain("DeleteChainDialog");
    expect(dialogs).toContain("export function RenameChainDialog");
    expect(dialogs).toContain("export function DeleteChainDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain("chainRenameError");
    expect(dialogs).toContain("chainDeleteMessage");
  });

  it("covers components/v2/connect/ in the ds.v2 MIGRATED list and leaves no ledger entry", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).toContain('"components/v2/connect/"');
    expect(ds).not.toContain('"features/workflows/components/Chains.tsx"');
  });
});
