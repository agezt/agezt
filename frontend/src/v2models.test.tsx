// @vitest-environment jsdom
// The V2 Models & Keys row — Connect › `models` — and the shared add-key
// dialog the legacy page opens too.
//
// WHAT THIS FILE IS
//
// V2-3g-1 is the first slice of Connect: it moves the Models & Keys surface
// (`components/v2/connect/models.tsx`) and the add-key form that was trapped
// inside the legacy page's hand-rolled `ModelsModal` (`models-dialogs.tsx`)
// onto the V2 layer, and moves the page's rules UP into `lib/models.ts` (R2:
// the V2 layer may not import a feature). This file pins:
//
//   - the catalog table: the keyed-first ordering, the keyed/no-key badges,
//     the per-provider model count, the census sentence in the page subtitle
//     (never tiles), the expanding row with its model table (Context, In/Out
//     $/M, Caps), the search filter and its forced-open rows, the sync toast
//     and the sync-failure toast;
//   - the three states: the first-load spinner, the error state with a retry,
//     and the empty catalog / empty search copy;
//   - the keyring: the env var picked off the provider's env list, the key
//     list (label + last-4, never the value), the active badge and the
//     activate/remove actions through the shared `useApiKeySubmit`;
//   - the shared Radix dialog: the dialog name, the write-only note, the
//     reveal toggle, the make-active checkbox, the trimmed payload, the close
//     and cancel paths, and the failure path that keeps the dialog open;
//   - the wiring: `App.tsx` renders ModelsV2 under `?v2=1`, both shells open
//     the one dialog and read the one copy of the rules, the V2 layer imports
//     no feature and no legacy primitive, and the `ds.v2` MIGRATED list covers
//     `components/v2/connect/`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";

const { getJSON, postJSON, postAction, toast, confirm } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

import { ModelsV2 } from "@/components/v2/connect/models";
import { AddKeyDialog } from "@/components/v2/connect/models-dialogs";
import type { Provider } from "@/lib/models";

// ───────────────────────────── the fixtures ─────────────────────────────

/** Five minutes ago — fmtAgo's "5m ago" edge, stable for the whole run. */
function fiveMinAgo(): string {
  return new Date(Date.now() - 5 * 60_000).toISOString();
}

/** The default catalog: OpenAI is listed first but is NOT keyed, DeepSeek is
 *  keyed — so the keyed-first sort has to move DeepSeek above it. */
function makeCatalog() {
  const providers: Provider[] = [
    {
      id: "openai",
      name: "OpenAI",
      credentialed: false,
      env: ["OPENAI_API_KEY"],
      model_count: 2,
      models: [
        { id: "gpt-4o", name: "GPT-4o", family: "gpt", context: 128000, output: 16000, tool_call: true, reasoning: false },
        { id: "o3", name: "O3", family: "o", context: 200000, output: 100000, tool_call: false, reasoning: true },
      ],
    },
    {
      id: "deepseek",
      name: "DeepSeek",
      credentialed: true,
      env: ["DEEPSEEK_API_KEY"],
      model_count: 1,
      models: [
        {
          id: "deepseek-chat",
          name: "DeepSeek Chat",
          family: "deepseek",
          context: 64000,
          output: 8000,
          tool_call: true,
          cost_input_usd_per_mtok: 0.27,
        },
      ],
    },
  ];
  return {
    provider_count: 2,
    api_synced_at: fiveMinAgo(),
    api_source_url: "https://models.dev/api.json",
    providers,
  };
}

/** One keyed provider whose env list carries a decoy first, plus a local
 *  provider with no credential env at all. */
function makeKeyedCatalog() {
  return {
    provider_count: 2,
    api_synced_at: fiveMinAgo(),
    api_source_url: "https://models.dev/api.json",
    providers: [
      {
        id: "openai",
        name: "OpenAI",
        credentialed: true,
        env: ["BASE_URL", "OPENAI_API_KEY"],
        model_count: 1,
        models: [{ id: "gpt-4o", context: 128000 }],
      },
      {
        id: "ollama",
        name: "Ollama",
        credentialed: false,
        env: [],
        model_count: 1,
        models: [{ id: "llama3.2", context: 32000 }],
      },
    ],
  };
}

function mockAPI({
  catalog = makeCatalog(),
  keys = [] as Array<{ label: string; active: boolean; last4: string }>,
  catalogError,
  keysError,
}: {
  catalog?: ReturnType<typeof makeCatalog>;
  keys?: Array<{ label: string; active: boolean; last4: string }>;
  catalogError?: string;
  keysError?: string;
} = {}) {
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/catalog") {
      if (catalogError) return Promise.reject(new Error(catalogError));
      return Promise.resolve(catalog);
    }
    if (path === "/api/provider/keys") {
      if (keysError) return Promise.reject(new Error(keysError));
      return Promise.resolve({ env: "OPENAI_API_KEY", keys });
    }
    return Promise.reject(new Error("unexpected GET " + path));
  });
}

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  toast.mockReset();
  confirm.mockReset();
  mockAPI();
  // The ChatGPT sign-in card polls status on mount — keep it disconnected and
  // every other post inert unless a test overrides it.
  postJSON.mockImplementation((path: string) =>
    path === "/api/provider/oauth/status"
      ? Promise.resolve({ connected: false })
      : Promise.resolve({}),
  );
});

afterEach(cleanup);

// ───────────────────────────── the catalog table ─────────────────────────────

describe("ModelsV2 — the catalog table", () => {
  it("renders the census in the page subtitle, keyed providers first, with badges and counts", async () => {
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");

    expect(screen.getByRole("heading", { level: 1, name: "Models & Keys" })).toBeTruthy();
    // The census reads as a sentence, not scoreboard tiles.
    expect(
      screen.getByText("2 providers · 3 models · synced 5m ago from models.dev"),
    ).toBeTruthy();
    expect(screen.getByText("keyed")).toBeTruthy();
    expect(screen.getByText("no key")).toBeTruthy();
    expect(screen.getByText("1 model")).toBeTruthy();
    expect(screen.getByText("2 models")).toBeTruthy();

    // Keyed first: DeepSeek was listed second in the response.
    const table = screen.getByRole("table", {
      name: "The providers and models the catalog knows",
    });
    const toggles = within(table).getAllByRole("button");
    expect(toggles.map((b) => b.textContent)).toEqual(["DeepSeek", "OpenAI"]);
    expect(toggles[0].getAttribute("aria-expanded")).toBe("false");
  });

  it("expands a provider into its model table and collapses it again", async () => {
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");

    fireEvent.click(screen.getByText("DeepSeek"));
    expect(screen.getByText("DeepSeek").getAttribute("aria-expanded")).toBe("true");
    const models = screen.getByRole("table", {
      name: "The models DeepSeek serves in the catalog",
    });
    expect(within(models).getByText("deepseek-chat")).toBeTruthy();
    expect(within(models).getByText("64k")).toBeTruthy();
    expect(within(models).getByText("$0.27")).toBeTruthy();
    expect(within(models).getByText("—")).toBeTruthy(); // no output price
    expect(within(models).getByText("tools")).toBeTruthy();
    expect(within(models).queryByText("reason")).toBeNull();

    // The other provider's models are not rendered while it is collapsed.
    expect(
      screen.queryByRole("table", { name: "The models OpenAI serves in the catalog" }),
    ).toBeNull();

    fireEvent.click(screen.getByText("DeepSeek"));
    expect(screen.getByText("DeepSeek").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("deepseek-chat")).toBeNull();
  });

  it("draws the reasoning badge and the price columns on the expanded model rows", async () => {
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));

    const models = await screen.findByRole("table", {
      name: "The models OpenAI serves in the catalog",
    });
    expect(within(models).getByText("gpt-4o")).toBeTruthy();
    expect(within(models).getByText("128k")).toBeTruthy();
    expect(within(models).getByText("tools")).toBeTruthy();
    expect(within(models).getByText("o3")).toBeTruthy();
    expect(within(models).getByText("200k")).toBeTruthy();
    expect(within(models).getByText("reason")).toBeTruthy();
  });

  it("filters by the search query and forces the matching rows open", async () => {
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");

    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "gpt" } });
    await waitFor(() => expect(screen.queryByText("DeepSeek")).toBeNull());
    expect(screen.getByText("OpenAI")).toBeTruthy();
    // The provider row is whole, and the query opens it without a click.
    expect(screen.getByText("gpt-4o")).toBeTruthy();
    expect(screen.queryByText("o3")).toBeNull();
  });

  it("narrows a provider to its matching models when only a model matches", async () => {
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");

    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "o3" } });
    await waitFor(() => expect(screen.queryByText("DeepSeek")).toBeNull());
    expect(screen.getByText("o3")).toBeTruthy();
    expect(screen.queryByText("gpt-4o")).toBeNull();
    expect(screen.getByText("1 model")).toBeTruthy();
  });

  it("shows the no-match empty state while searching and the empty-catalog copy otherwise", async () => {
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");
    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "zzz" } });
    await screen.findByText("No models match");
    expect(screen.getByText("Nothing matches “zzz”.")).toBeTruthy();
  });

  it("shows the never-synced hint and the empty-catalog copy for an empty catalog", async () => {
    mockAPI({ catalog: { ...makeCatalog(), api_synced_at: "0001-01-01T00:00:00Z", providers: [], provider_count: 0 } });
    render(<ModelsV2 />);
    await screen.findByText("No providers in the catalog");
    expect(
      screen.getByText("Click “Sync models” to pull the catalog from models.dev."),
    ).toBeTruthy();
    expect(screen.getByText(/0 providers · 0 models · never synced from models\.dev/)).toBeTruthy();
  });

  it("syncs from models.dev and toasts the result, then reloads the catalog", async () => {
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/catalog/sync") {
        return Promise.resolve({ provider_count: 21, model_count: 210 });
      }
      if (path === "/api/provider/oauth/status") return Promise.resolve({ connected: false });
      return Promise.resolve({});
    });
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");

    fireEvent.click(screen.getByRole("button", { name: /Sync/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/catalog/sync", {}),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Synced 21 providers · 210 models", "success"),
    );
    await waitFor(() => {
      const calls = getJSON.mock.calls.filter((c) => c[0] === "/api/catalog");
      expect(calls.length).toBe(2);
    });
  });

  it("reports a failed sync as 'Sync failed: <reason>'", async () => {
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/catalog/sync") return Promise.reject(new Error("models.dev down"));
      return Promise.resolve({ connected: false });
    });
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");

    fireEvent.click(screen.getByRole("button", { name: /Sync/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Sync failed: models.dev down", "error"),
    );
  });

  it("shows the loading state while the catalog is in flight", async () => {
    getJSON.mockImplementation(() => new Promise(() => {}));
    render(<ModelsV2 />);
    expect(screen.getByText("Loading Models…")).toBeTruthy();
  });

  it("shows the error state with a retry that reloads", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/catalog") return Promise.reject(new Error("catalog offline"));
      return Promise.resolve({ keys: [] });
    });
    render(<ModelsV2 />);
    await screen.findByText("catalog offline");

    mockAPI();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByText("DeepSeek");
  });

  it("renders the shared ChatGPT sign-in card above the table", async () => {
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");
    expect(screen.getByRole("button", { name: "Sign in with ChatGPT" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import from Codex CLI" })).toBeTruthy();
  });
});

// ───────────────────────────── the keyring ─────────────────────────────

describe("ModelsV2 — the keyring", () => {
  it("picks the *_API_KEY env off the provider list and lists its keys", async () => {
    mockAPI({
      catalog: makeKeyedCatalog(),
      keys: [
        { label: "work", active: true, last4: "…1111" },
        { label: "personal", active: false, last4: "…2222" },
      ],
    });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));

    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/provider/keys", { env: "OPENAI_API_KEY" }),
    );
    expect(screen.getByText("API keys")).toBeTruthy();
    await screen.findByText("work");
    expect(screen.getByText("…1111")).toBeTruthy();
    expect(screen.getByText("personal")).toBeTruthy();
    // The value is never shown — only the fingerprint.
    expect(screen.queryByText(/sk-/)).toBeNull();
    // Active key shows "active"; the inactive one offers "activate".
    expect(screen.getByText("active")).toBeTruthy();
    expect(screen.getByText("activate")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Activate personal" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove work" })).toBeTruthy();
  });

  it("says the keyring is empty and offers Add key", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keys: [] });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));

    await screen.findByText("No keys saved in the local keyring.");
    expect(screen.getByRole("button", { name: /Add key/ })).toBeTruthy();
  });

  it("shows Loading… while the keyring loads", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/catalog") return Promise.resolve(makeKeyedCatalog());
      return new Promise(() => {});
    });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));
    await screen.findByText("Loading…");
  });

  it("treats a failed keyring read as an empty keyring", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keysError: "forbidden" });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));

    await screen.findByText("No keys saved in the local keyring.");
  });

  it("draws no keyring for a provider with no credential env", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keys: [] });
    render(<ModelsV2 />);
    await screen.findByText("Ollama");
    fireEvent.click(screen.getByText("Ollama"));

    await screen.findByText("llama3.2");
    expect(screen.queryByText("API keys")).toBeNull();
    expect(getJSON).not.toHaveBeenCalledWith("/api/provider/keys", expect.anything());
  });

  it("activates an inactive key through the shared hook and reloads", async () => {
    mockAPI({
      catalog: makeKeyedCatalog(),
      keys: [
        { label: "work", active: true, last4: "…1111" },
        { label: "personal", active: false, last4: "…2222" },
      ],
    });
    postAction.mockResolvedValue({ active: true });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));
    await screen.findByText("activate");

    fireEvent.click(screen.getByText("activate"));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/provider/keys/activate", {
        env: "OPENAI_API_KEY",
        label: "personal",
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("“personal” is now the active key", "success"),
    );
  });

  it("removes a key through the shared hook", async () => {
    mockAPI({
      catalog: makeKeyedCatalog(),
      keys: [{ label: "work", active: true, last4: "…1111" }],
    });
    postAction.mockResolvedValue({ removed: true });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));
    await screen.findByText("work");

    fireEvent.click(screen.getByRole("button", { name: "Remove work" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/provider/keys/remove", {
        env: "OPENAI_API_KEY",
        label: "work",
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Removed key “work”", "success"),
    );
  });
});

// ───────────────────────────── the shared add-key dialog ─────────────────────────────

describe("ModelsV2 — the shared add-key dialog", () => {
  it("opens from Add key, names itself after the env var, and submits the trimmed key", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keys: [] });
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/provider/keys/add") return Promise.resolve({ added: true });
      return Promise.resolve({ connected: false });
    });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));
    await screen.findByText("No keys saved in the local keyring.");

    fireEvent.click(screen.getByRole("button", { name: /Add key/ }));
    const dialog = await screen.findByRole("dialog", { name: "Add OPENAI_API_KEY key" });
    expect(
      within(dialog).getByText(/Values are write-only/),
    ).toBeTruthy();

    const label = within(dialog).getByLabelText("New key label");
    const value = within(dialog).getByLabelText("New key value");
    const save = within(dialog).getByRole("button", { name: "Save new key" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    // The reveal toggle switches the password field to plain text and back.
    expect((value as HTMLInputElement).type).toBe("password");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reveal key" }));
    expect((value as HTMLInputElement).type).toBe("text");
    fireEvent.click(within(dialog).getByRole("button", { name: "Hide key" }));
    expect((value as HTMLInputElement).type).toBe("password");

    fireEvent.change(label, { target: { value: "  personal  " } });
    fireEvent.change(value, { target: { value: "  sk-secret-xyz  " } });
    expect(save.disabled).toBe(false);

    fireEvent.click(within(dialog).getByRole("checkbox", { name: "make active" }));
    fireEvent.click(save);

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/provider/keys/add", {
        env: "OPENAI_API_KEY",
        label: "personal",
        value: "sk-secret-xyz",
        active: true,
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Added key “personal” (now active)", "success"),
    );
    // A saved key closes the dialog and reloads the keyring and the catalog.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => {
      const keyCalls = getJSON.mock.calls.filter((c) => c[0] === "/api/provider/keys");
      expect(keyCalls.length).toBeGreaterThanOrEqual(2);
      const catalogCalls = getJSON.mock.calls.filter((c) => c[0] === "/api/catalog");
      expect(catalogCalls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("keeps the dialog open with the fields intact when the save fails", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keys: [] });
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/provider/keys/add") return Promise.reject(new Error("keyring locked"));
      return Promise.resolve({ connected: false });
    });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));
    await screen.findByText("No keys saved in the local keyring.");

    fireEvent.click(screen.getByRole("button", { name: /Add key/ }));
    const dialog = await screen.findByRole("dialog", { name: "Add OPENAI_API_KEY key" });
    fireEvent.change(within(dialog).getByLabelText("New key label"), { target: { value: "work" } });
    fireEvent.change(within(dialog).getByLabelText("New key value"), { target: { value: "sk-1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save new key" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("keyring locked", "error"));
    expect(screen.getByRole("dialog", { name: "Add OPENAI_API_KEY key" })).toBeTruthy();
    expect((within(dialog).getByLabelText("New key label") as HTMLInputElement).value).toBe("work");
  });

  it("closes through Cancel and clears the fields for the next open", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keys: [] });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByText("OpenAI"));
    await screen.findByText("No keys saved in the local keyring.");

    fireEvent.click(screen.getByRole("button", { name: /Add key/ }));
    let dialog = await screen.findByRole("dialog", { name: "Add OPENAI_API_KEY key" });
    fireEvent.change(within(dialog).getByLabelText("New key label"), { target: { value: "draft" } });
    fireEvent.change(within(dialog).getByLabelText("New key value"), { target: { value: "sk-draft" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: /Add key/ }));
    dialog = await screen.findByRole("dialog", { name: "Add OPENAI_API_KEY key" });
    expect((within(dialog).getByLabelText("New key label") as HTMLInputElement).value).toBe("");
    expect((within(dialog).getByLabelText("New key value") as HTMLInputElement).value).toBe("");
  });
});

describe("AddKeyDialog — the shared dialog on its own", () => {
  it("renders nothing while closed and opens on its title when open", async () => {
    const { rerender } = render(
      <AddKeyDialog open={false} onOpenChange={() => {}} env="OPENAI_API_KEY" onSubmit={vi.fn()} />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <AddKeyDialog open onOpenChange={() => {}} env="OPENAI_API_KEY" onSubmit={vi.fn()} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add OPENAI_API_KEY key" });
    expect(within(dialog).getByText("OPENAI_API_KEY")).toBeTruthy();
  });

  it("closes through the close button without submitting", async () => {
    const onSubmit = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <AddKeyDialog open onOpenChange={onOpenChange} env="OPENAI_API_KEY" onSubmit={onSubmit} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add OPENAI_API_KEY key" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("trims the payload, defaults active to false, and closes only on a true result", async () => {
    const onSubmit = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onOpenChange = vi.fn();
    render(
      <AddKeyDialog open onOpenChange={onOpenChange} env="OPENAI_API_KEY" onSubmit={onSubmit} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add OPENAI_API_KEY key" });
    const label = within(dialog).getByLabelText("New key label");
    const value = within(dialog).getByLabelText("New key value");
    const save = within(dialog).getByRole("button", { name: "Save new key" }) as HTMLButtonElement;

    // Whitespace-only input never enables the save button.
    fireEvent.change(label, { target: { value: "   " } });
    fireEvent.change(value, { target: { value: "sk-1" } });
    expect(save.disabled).toBe(true);

    fireEvent.change(label, { target: { value: " work " } });
    fireEvent.change(value, { target: { value: " sk-1 " } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ label: "work", value: "sk-1", active: false }),
    );
    // false keeps it open: no close was requested.
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole("dialog", { name: "Add OPENAI_API_KEY key" })).toBeTruthy();

    // Enter in the key field is the same commit; true closes it.
    fireEvent.keyDown(value, { key: "Enter" });
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("disables the fields and the Add button while busy", async () => {
    render(
      <AddKeyDialog open busy onOpenChange={() => {}} env="OPENAI_API_KEY" onSubmit={vi.fn()} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add OPENAI_API_KEY key" });
    expect((within(dialog).getByLabelText("New key label") as HTMLInputElement).disabled).toBe(true);
    expect((within(dialog).getByLabelText("New key value") as HTMLInputElement).disabled).toBe(true);
    expect(
      (within(dialog).getByRole("button", { name: "Save new key" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

// ───────────────────────────── the wiring and the rules ─────────────────────────────

describe("ModelsV2 — the wiring and the one copy of the rules", () => {
  it("wires ModelsV2 into the App's V2 dispatch beside the legacy shell's own", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/connect/models")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/connect\/models"\)\.then\(\(m\) => \(\{ default: m\.ModelsV2 \}\)\)/,
    );
    expect(app).toMatch(/v2 && active === "models" \? \(\s*<ModelsV2 \/>\s*\) : null;/);
    expect(app).toContain("v2ConnectView ?");
    expect(app).toMatch(/v2ConnectView \? \(\s*v2ConnectView\s*\) :/);

    const nav = readFileSync("src/nav.tsx", "utf8");
    expect(nav).toContain('import("@/features/models/components/Models")');
  });

  it("keeps the rules in lib/models.ts, free of features and components", () => {
    const lib = readFileSync("src/lib/models.ts", "utf8");
    expect(lib).not.toContain("@/features/");
    expect(lib).not.toContain("@/components/");
    for (const fn of [
      "modelsProviderKeyEnv",
      "modelsSyncedMs",
      "modelsContextLabel",
      "modelsCostLabel",
      "modelsSortProviders",
      "modelsProviderCount",
      "modelsProviderCountLabel",
      "modelsTotalCount",
      "modelsCensus",
      "modelsFilterProviders",
      "modelsSyncedToast",
      "modelsSyncFailedToast",
      "modelsEmptyCopy",
      "modelsAddKeyTitle",
      "modelsAddKeyPayload",
    ]) {
      expect(lib, `lib/models.ts exports ${fn}`).toContain(`export function ${fn}`);
    }
    expect(lib).toContain('export const MODELS_TITLE = "Models & Keys"');
    expect(lib).toContain("export type Provider = {");
    expect(lib).toContain("CatalogListResponseProvidersItemModelsItem[\"id\"]");
    expect(lib).toContain("fmtContext"); // the picker's formatter stays intact
  });

  it("has the V2 surface read lib/models.ts and import no feature or legacy primitive", () => {
    for (const file of ["models.tsx", "models-dialogs.tsx"]) {
      const src = readFileSync(`src/components/v2/connect/${file}`, "utf8");
      expect(src, `${file} reads the shared rules`).toContain('from "@/lib/models"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
      expect(src, `${file} borrows no legacy page`).not.toContain("@/components/ui/page");
    }
    const surface = readFileSync("src/components/v2/connect/models.tsx", "utf8");
    expect(surface).toContain("ChatGPTSignInCard");
    expect(surface).toContain("KeyListItem");
    expect(surface).toContain("useApiKeySubmit");
    expect(surface).toContain('from "@/components/apikeys/index"');
  });

  it("writes the add-key form once and both shells open it", () => {
    const surface = readFileSync("src/components/v2/connect/models.tsx", "utf8");
    const dialogs = readFileSync("src/components/v2/connect/models-dialogs.tsx", "utf8");
    const page = readFileSync("src/features/models/components/page.tsx", "utf8");

    expect(surface).toContain('from "./models-dialogs"');
    expect(surface).toContain("AddKeyDialog");
    expect(dialogs).toContain("export function AddKeyDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain("modelsAddKeyPayload");
    expect(dialogs).toContain("modelsAddKeyTitle");

    expect(page).toContain('from "@/components/v2/connect/models-dialogs"');
    expect(page).toContain("AddKeyDialog");
    expect(page).not.toContain("ModelsModal");
    expect(page).not.toContain('role="dialog"');
  });

  it("has the legacy page read the shared rules and keep its own shell", () => {
    const page = readFileSync("src/features/models/components/page.tsx", "utf8");
    expect(page).toContain('from "@/lib/models"');
    expect(page).not.toContain("ApiKeyField");
    expect(page).not.toMatch(/function (providerKeyEnv|syncedMs|fmtContext|fmtCost)\b/);
    expect(page).not.toMatch(/^(?:export\s+)?type (Provider|CatalogResp)\s*=/m);
    expect(page).toContain("modelsProviderKeyEnv(provider)");
    expect(page).toContain("modelsSortProviders(data?.providers || [])");
    expect(page).toContain("modelsTotalCount(providers)");
    expect(page).toContain("modelsSyncedMs(data?.api_synced_at)");
    expect(page).toContain("modelsCensus(providers.length, totalModels, syncedAt)");
    expect(page).toContain("modelsFilterProviders(providers, query)");
    expect(page).toContain("modelsSyncedToast(r.provider_count, r.model_count)");
    expect(page).toContain("modelsSyncFailedToast((e as Error).message)");
    expect(page).toContain("modelsEmptyCopy(query)");
    expect(page).toContain("modelsProviderCountLabel(provider)");
    expect(page).toContain("modelsContextLabel(m.context)");
    expect(page).toContain("modelsCostLabel(m.cost_input_usd_per_mtok)");
    expect(page).toContain("modelsCostLabel(m.cost_output_usd_per_mtok)");
    expect(page).toContain("title={MODELS_TITLE}");
    expect(page).toContain(": MODELS_DESCRIPTION_UNSYNCED");
    expect(page).toContain("title={empty.title}");
    expect(page).toContain("hint={empty.description}");
    expect(page).toContain("KeyListItem");
  });

  it("covers components/v2/connect/ in the ds.v2 MIGRATED list and leaves no ledger entry", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).toContain('"components/v2/connect/"');
    expect(ds).not.toContain('"features/models/components/page.tsx"');
  });

  it("moves the Provider pin to lib/models.ts", () => {
    const pins = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(pins).toContain(
      "// @pin lib/models.ts:Provider | CatalogListResponseProvidersItem | pinned=models | own=",
    );
    expect(pins).not.toContain("features/models/components/page.tsx:Provider");
    expect(pins).toContain('import type { ModelOption, Provider } from "@/lib/models";');
  });
});
