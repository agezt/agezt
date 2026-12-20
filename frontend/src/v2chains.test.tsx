// @vitest-environment jsdom
// The V2 Routing row — Connect › `chains` — and the shared rename/delete
// dialogs the legacy page opens too.
//
// WHAT THIS FILE IS
//
// V2-3g-2 is the second slice of Connect: it moves the Fallback Chains surface
// (`components/v2/connect/chains.tsx`) and the rename/delete asks that used to
// be the old `useUI()` provider's `prompt()`/`confirm()` pair
// (`chains-dialogs.tsx`) onto the V2 layer, and moves the page's rules UP into
// `lib/chains.ts` (R2: the V2 layer may not import a feature). This file pins:
//
//   - the page: its heading and description, the sorted chain sections, the
//     default badge, the model count, the usage badges with their hover titles,
//     and the dangling-reference notice;
//   - the ladder table: primary first, then 1..n, the per-model health badges,
//     the up/down/remove row actions with their disabled ends, the empty-chain
//     warning, and the all-bad / primary-bad health warnings;
//   - the add-model picker: only runnable models are offered, a pick appends
//     the model's id, a duplicate only toasts;
//   - the three states: the first-load spinner, the error state with a retry,
//     and the empty state that creates the first chain;
//   - saving: disabled until dirty, the validation toast, the exact payload,
//     the count toast, the unknown-models info toast, and the failure toast;
//   - the shared Radix dialogs: the rename dialog's slug and collision
//     validation, the trim, the Enter commit, the no-op same-name close; the
//     delete dialog's reference summary and the default clearing;
//   - the wiring: `App.tsx` renders ChainsV2 under `?v2=1`, both shells open
//     the one dialog pair and read the one copy of the rules, and `ds.v2`'s
//     MIGRATED list covers `components/v2/connect/`.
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

vi.mock("@/components/ui/feedback", () => ({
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
  return screen.getByRole("region", { name: `@${name}` });
}

// ───────────────────────────── the page and the sections ─────────────────────────────

describe("ChainsV2 — the page and the chain sections", () => {
  it("renders the heading, description, sorted sections, default badge, counts and usage", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    expect(
      screen.getByRole("heading", { level: 1, name: "Fallback Chains" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Named model ladders — pick @name anywhere a model is chosen, edit it here once",
      ),
    ).toBeTruthy();

    // Sorted by name even though the daemon listed "slow" first.
    const regions = screen.getAllByRole("region");
    expect(regions.map((r) => r.getAttribute("aria-label"))).toEqual(["@fast", "@slow"]);

    const fast = region("fast");
    expect(within(fast).getByRole("heading", { level: 2, name: "@fast" })).toBeTruthy();
    expect(within(fast).getByText("default")).toBeTruthy();
    expect(within(fast).getByText("2 models")).toBeTruthy();
    expect(within(fast).getByText("2 agents")).toBeTruthy();
    expect(within(fast).getByText("1 task")).toBeTruthy();
    expect(within(fast).getByTitle("Referenced by: writer, coder")).toBeTruthy();
    expect(within(fast).getByTitle("Task types: summarise")).toBeTruthy();

    const slow = region("slow");
    expect(within(slow).queryByText("default")).toBeNull();
    expect(within(slow).getByText("1 model")).toBeTruthy();
  });

  it("shows the dangling-reference notice naming every undefined @name", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });
    expect(screen.getByText(/Dangling reference: @gone is used somewhere/)).toBeTruthy();
  });

  it("draws no dangling notice when nothing dangles", async () => {
    mockAPI({ chainsData: makeChainsData({ usage: {} }) });
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });
    expect(screen.queryByText(/Dangling reference/)).toBeNull();
  });

  it("renders each ladder as a table: primary first, then 1..n, with health badges", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    const fast = region("fast");
    const table = within(fast).getByRole("table", {
      name: "The ordered fallback ladder for @fast",
    });
    const rows = within(table).getAllByRole("row");
    // header + two models
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByText("primary")).toBeTruthy();
    expect(within(rows[1]).getByText("deepseek-chat")).toBeTruthy();
    expect(within(rows[2]).getByText("1")).toBeTruthy();
    expect(within(rows[2]).getByText("gpt-4o")).toBeTruthy();

    // gpt-4o's provider has no key — the ladder says so; the keyed row has no badge.
    expect(within(rows[2]).getByText("no key")).toBeTruthy();
    expect(
      within(rows[2]).getByTitle("No keyed provider — add an API key under Models"),
    ).toBeTruthy();
    expect(within(rows[1]).queryByText("no key")).toBeNull();
  });

  it("warns when a chain has no models — it cannot be saved that way", async () => {
    mockAPI({ chainsData: makeChainsData({ chains: { empty: [] }, default: "", usage: {} }) });
    render(<ChainsV2 />);
    const empty = await screen.findByRole("region", { name: "@empty" });
    expect(within(empty).getByText("0 models")).toBeTruthy();
    expect(
      within(empty).getByText("Empty chain — add at least one model before saving."),
    ).toBeTruthy();
    expect(within(empty).queryByRole("table")).toBeNull();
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
    await screen.findByRole("region", { name: "@allbad" });

    expect(
      within(region("allbad")).getByText(
        "No model in this chain has a keyed provider — runs using it will fall through to the daemon default.",
      ),
    ).toBeTruthy();
    expect(
      within(region("allbad")).getAllByText("no key").length,
    ).toBeGreaterThanOrEqual(2);

    expect(
      within(region("primarybad")).getByText(
        "The primary model can't run (no keyed provider) — a fallback will be used first.",
      ),
    ).toBeTruthy();

    const ok = region("ok");
    expect(within(ok).queryByText(/has a keyed provider/)).toBeNull();
    expect(within(ok).queryByText(/The primary model can't run/)).toBeNull();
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
    expect(screen.queryByText("No fallback chains yet")).toBeNull();

    mockAPI();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByRole("heading", { level: 2, name: "@fast" });
  });

  it("shows the empty state and creates the first chain from it", async () => {
    // The daemon's chain map is nullable; a null answer reads as the empty set.
    mockAPI({ chainsData: makeChainsData({ chains: null, default: "", usage: {} }) });
    render(<ChainsV2 />);
    expect(await screen.findByText("No fallback chains yet")).toBeTruthy();
    expect(
      screen.getByText(
        "A chain is a reusable model ladder — define it once, pick @name anywhere a model is chosen.",
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Create a chain/ }));
    const created = await screen.findByRole("region", { name: "@new-chain" });
    expect(within(created).getByText("0 models")).toBeTruthy();
    // Creating a chain is a draft change: Save is enabled.
    expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(false);
  });

  it("treats a failed catalog read as 'no health to show' — it never hides the chains", async () => {
    mockAPI({ catalogError: "catalog offline" });
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });
    expect(within(region("fast")).queryByText("no key")).toBeNull();
    expect(screen.queryByText(/has a keyed provider/)).toBeNull();
    expect(screen.queryByText("catalog offline")).toBeNull();
  });

  it("reloads on demand", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });
    const before = getJSON.mock.calls.filter((c) => c[0] === "/api/chains").length;
    fireEvent.click(screen.getByTitle("Reload"));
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
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(screen.getByTitle("Create a new fallback chain"));
    await screen.findByRole("region", { name: "@new-chain" });

    fireEvent.click(screen.getByTitle("Create a new fallback chain"));
    await screen.findByRole("region", { name: "@new-chain-2" });
  });

  it("keeps Save disabled until something changes", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });
    expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(region("fast")).getAllByTitle("Remove")[0]);
    await waitFor(() =>
      expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(false),
    );
  });

  it("moves a model up and down, and the ends cannot move further", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });
    const fast = region("fast");
    const up = within(fast).getAllByTitle("Move up") as HTMLButtonElement[];
    const down = within(fast).getAllByTitle("Move down") as HTMLButtonElement[];
    expect(up[0].disabled).toBe(true);
    expect(up[1].disabled).toBe(false);
    expect(down[0].disabled).toBe(false);
    expect(down[1].disabled).toBe(true);

    const table = within(fast).getByRole("table", {
      name: "The ordered fallback ladder for @fast",
    });
    fireEvent.click(down[0]);
    await waitFor(() => {
      const rows = within(table).getAllByRole("row");
      expect(within(rows[1]).getByText("gpt-4o")).toBeTruthy();
      expect(within(rows[1]).getByText("primary")).toBeTruthy();
    });
    // And back up again: the primary returns to the top.
    fireEvent.click(within(region("fast")).getAllByTitle("Move up")[1]);
    await waitFor(() => {
      const rows = within(table).getAllByRole("row");
      expect(within(rows[1]).getByText("deepseek-chat")).toBeTruthy();
    });
  });

  it("removes a model from the ladder and the next one becomes primary", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });
    const fast = region("fast");

    fireEvent.click(within(fast).getAllByTitle("Remove")[0]);
    await waitFor(() => {
      const table = within(region("fast")).getByRole("table", {
        name: "The ordered fallback ladder for @fast",
      });
      const rows = within(table).getAllByRole("row");
      expect(rows).toHaveLength(2);
      expect(within(rows[1]).getByText("gpt-4o")).toBeTruthy();
      expect(within(rows[1]).getByText("primary")).toBeTruthy();
    });
    expect(within(region("fast")).getByText("1 model")).toBeTruthy();
  });

  it("makes a chain the default and clears it again, and Save follows", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    // fast starts as the default; its button says "unset".
    expect(within(region("fast")).getByTitle("Unset as default chain")).toBeTruthy();
    expect(within(region("slow")).getByTitle("Use as the default chain")).toBeTruthy();

    fireEvent.click(within(region("slow")).getByTitle("Use as the default chain"));
    await waitFor(() => {
      expect(within(region("slow")).getByText("default")).toBeTruthy();
    });
    expect(within(region("fast")).queryByText("default")).toBeNull();
    expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(false);

    // Tapping the default chain again clears the default entirely.
    fireEvent.click(within(region("slow")).getByTitle("Unset as default chain"));
    await waitFor(() => {
      expect(within(region("slow")).queryByText("default")).toBeNull();
    });
    expect(within(region("slow")).getByTitle("Use as the default chain")).toBeTruthy();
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
    const slow = await screen.findByRole("region", { name: "@slow" });

    fireEvent.click(within(slow).getByRole("button", { name: "Add a model to @slow" }));
    const listbox = await screen.findByRole("listbox");
    // The keyed model is offered; the unkeyed gpt-4o (already in the ladder) is not.
    const option = within(listbox).getByRole("option", { name: /DeepSeek Chat/ });
    expect(within(listbox).queryByRole("option", { name: /GPT-4o/ })).toBeNull();
    // No chain-of-chains: the ladder's picker asks for a model id, not an @name,
    // so the chains group the picker can offer elsewhere is absent here.
    expect(within(listbox).queryByRole("group", { name: "Fallback chains" })).toBeNull();
    expect(within(listbox).getAllByRole("option")).toHaveLength(1);

    fireEvent.click(option);
    await waitFor(() => {
      const table = within(region("slow")).getByRole("table", {
        name: "The ordered fallback ladder for @slow",
      });
      expect(within(table).getByText("deepseek-chat")).toBeTruthy();
      expect(within(table).getAllByRole("row")).toHaveLength(3);
    });
    expect(within(region("slow")).getByText("2 models")).toBeTruthy();
    expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(false);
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
    await screen.findByRole("region", { name: "@fast" });

    fireEvent.click(screen.getByRole("button", { name: "Add a model to @fast" }));
    const listbox = await screen.findByRole("listbox");
    fireEvent.click(within(listbox).getByRole("option", { name: /DeepSeek Chat/ }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "deepseek-chat is already in “fast”",
        "info",
      ),
    );
    const table = within(region("fast")).getByRole("table", {
      name: "The ordered fallback ladder for @fast",
    });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(true);
  });
});

// ───────────────────────────── saving ─────────────────────────────

describe("ChainsV2 — saving", () => {
  it("posts the whole chain set and the default on save, toasts the count, and goes clean", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("fast")).getAllByTitle("Move down")[0]);
    fireEvent.click(screen.getByTitle("Save chains"));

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
      expect(toast).toHaveBeenCalledWith("Saved 2 fallback chains", "success"),
    );
    await waitFor(() =>
      expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(true),
    );
  });

  it("toasts the count in singular for one chain", async () => {
    postJSON.mockResolvedValue({ applied: "live", chain_count: 1, default: "", saved: true });
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("fast")).getAllByTitle("Remove")[0]);
    fireEvent.click(screen.getByTitle("Save chains"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Saved 1 fallback chain", "success"),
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
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("fast")).getAllByTitle("Remove")[0]);
    fireEvent.click(screen.getByTitle("Save chains"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Saved — but 1 model(s) aren't in the catalog: ghost",
        "info",
      ),
    );
  });

  it("blocks a save with an empty chain and says which chain to fill", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(screen.getByTitle("Create a new fallback chain"));
    fireEvent.click(screen.getByTitle("Save chains"));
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
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("fast")).getAllByTitle("Remove")[0]);
    fireEvent.click(screen.getByTitle("Save chains"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("daemon busy", "error"),
    );
  });
});

// ───────────────────────────── the shared dialogs ─────────────────────────────

describe("ChainsV2 — the shared rename dialog", () => {
  it("opens on the chain name, holds the slug and collision errors inline, then renames and follows the default", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("fast")).getByTitle("Rename chain"));
    const dialog = await screen.findByRole("dialog", { name: "Rename chain “fast”" });
    const input = within(dialog).getByLabelText("Chain name") as HTMLInputElement;
    expect(input.value).toBe("fast");

    // A bad slug is refused inline, and the dialog stays open on the draft.
    fireEvent.change(input, { target: { value: "Fast" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "use lower-case letters, digits, and dashes (e.g. fast-cheap)",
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
    const quick = await screen.findByRole("region", { name: "@quick" });
    expect(within(quick).getByText("default")).toBeTruthy();
    expect(within(quick).getByText("2 models")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "@fast" })).toBeNull();
    expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(false);
  });

  it("commits on Enter and closes on Cancel without changing anything", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("fast")).getByTitle("Rename chain"));
    let dialog = await screen.findByRole("dialog", { name: "Rename chain “fast”" });
    // The field's accessible name is the label, not only the <label for> match.
    expect(within(dialog).getByRole("textbox", { name: "Chain name" })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Chain name"), {
      target: { value: "ignored" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(region("fast")).toBeTruthy();
    expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(region("fast")).getByTitle("Rename chain"));
    dialog = await screen.findByRole("dialog", { name: "Rename chain “fast”" });
    const input = within(dialog).getByLabelText("Chain name");
    fireEvent.change(input, { target: { value: "quick" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByRole("region", { name: "@quick" })).toBeTruthy();
  });

  it("closes as a no-op when the name did not change", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("fast")).getByTitle("Rename chain"));
    const dialog = await screen.findByRole("dialog", { name: "Rename chain “fast”" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(region("fast")).toBeTruthy();
    expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("ChainsV2 — the shared delete dialog", () => {
  it("names who still references the chain before asking", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("fast")).getByTitle("Delete chain"));
    const dialog = await screen.findByRole("dialog", { name: "Delete chain “fast”?" });

    expect(
      within(dialog).getByText(
        "Still referenced by 2 agents (writer, coder) and 1 task (summarise) — those will fall through to the default chain (or the daemon model).",
      ),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(region("fast")).toBeTruthy();
  });

  it("deletes the chain on confirm, clears the default with it, and marks dirty", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("fast")).getByTitle("Delete chain"));
    const dialog = await screen.findByRole("dialog", { name: "Delete chain “fast”?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("region", { name: "@fast" })).toBeNull());
    const slow = region("slow");
    // fast was the default, so the deletion clears it.
    expect(within(slow).queryByText("default")).toBeNull();
    expect(within(slow).getByTitle("Use as the default chain")).toBeTruthy();
    expect((screen.getByTitle("Save chains") as HTMLButtonElement).disabled).toBe(false);

    // The cleared default is what the daemon is told, not just what the badge hides.
    fireEvent.click(screen.getByTitle("Save chains"));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/chains/set", {
        chains: { slow: ["deepseek-chat"] },
        default: "",
      }),
    );
  });

  it("words the plain fall-through sentence for an unreferenced chain", async () => {
    render(<ChainsV2 />);
    await screen.findByRole("heading", { level: 2, name: "@fast" });

    fireEvent.click(within(region("slow")).getByTitle("Delete chain"));
    const dialog = await screen.findByRole("dialog", { name: "Delete chain “slow”?" });
    expect(
      within(dialog).getByText(
        "References to @slow will fall through to the default chain (or the daemon model).",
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
    const dialog = await screen.findByRole("dialog", { name: "Rename chain “fast”" });
    expect(
      within(dialog).getByText(/Only the chain's own name changes/),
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
    const dialog = await screen.findByRole("dialog", { name: "Delete chain “fast”?" });
    expect(
      within(dialog).getByText(
        "Still referenced by 1 agent (writer) — those will fall through to the default chain (or the daemon model).",
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

// ───────────────────────────── the wiring and the rules ─────────────────────────────

describe("ChainsV2 — the wiring and the one copy of the rules", () => {
  it("wires ChainsV2 into the App's V2 dispatch beside the legacy shell's own", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/connect/chains")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/connect\/chains"\)\.then\(\(m\) => \(\{ default: m\.ChainsV2 \}\)\)/,
    );
    expect(app).toMatch(/v2 && active === "chains" \? \(\s*<ChainsV2 \/>\s*\) : null;/);
    expect(app).toContain("v2ConnectView ?");
    expect(app).toMatch(/v2ConnectView \? \(\s*v2ConnectView\s*\) :/);

    const nav = readFileSync("src/nav.tsx", "utf8");
    expect(nav).toContain('import("@/features/workflows/components/Chains")');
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
      "chainModelCountLabel",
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

  it("writes the rename and delete dialogs once and both shells open them", () => {
    const surface = readFileSync("src/components/v2/connect/chains.tsx", "utf8");
    const dialogs = readFileSync("src/components/v2/connect/chains-dialogs.tsx", "utf8");
    const page = readFileSync("src/features/workflows/components/Chains.tsx", "utf8");

    expect(surface).toContain("RenameChainDialog");
    expect(surface).toContain("DeleteChainDialog");
    expect(dialogs).toContain("export function RenameChainDialog");
    expect(dialogs).toContain("export function DeleteChainDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain("chainRenameError");
    expect(dialogs).toContain("chainDeleteMessage");

    expect(page).toContain('from "@/components/v2/connect/chains-dialogs"');
    expect(page).toContain("RenameChainDialog");
    expect(page).toContain("DeleteChainDialog");
    expect(page).toContain("const { toast } = useUI();");
    expect(page).not.toMatch(
      /^\s*(?:const|let|var)\s*\{[^}]*\b(?:prompt|confirm)\b[^}]*\}\s*=\s*useUI\(\)/m,
    );
  });

  it("has the legacy page read the shared rules and keep its own shell", () => {
    const page = readFileSync("src/features/workflows/components/Chains.tsx", "utf8");
    expect(page).toContain('from "@/lib/chains"');
    expect(page).not.toMatch(/^(?:export\s+)?interface ChainUsage\s*\{/m);
    expect(page).toContain("chainNames(chains)");
    expect(page).toContain("chainsDangling(usage)");
    expect(page).toContain("chainsUsageMap(r.usage)");
    expect(page).toContain("chainsDirty(chains, savedChains, def, savedDef)");
    expect(page).toContain("newChainName(c)");
    expect(page).toContain("chainToggleDefault(d, name)");
    expect(page).toContain("chainsSaveProblem(chains)");
    expect(page).toContain("chainsSaveToast(r)");
    expect(page).toContain("chainWithModel(c, name, id)");
    expect(page).toContain("chainUsageFor(usage, name)");
    expect(page).toContain("chainHealth(cat, models)");
    expect(page).toContain("chainsDanglingSentence(dangling)");
    expect(page).toContain("title={CHAINS_TITLE}");
    expect(page).toContain("hint={CHAINS_EMPTY_HINT}");
    expect(page).toContain("ModelChip");
  });

  it("covers components/v2/connect/ in the ds.v2 MIGRATED list and leaves no ledger entry", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).toContain('"components/v2/connect/"');
    expect(ds).not.toContain('"features/workflows/components/Chains.tsx"');
  });
});
