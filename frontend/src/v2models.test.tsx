// @vitest-environment jsdom
// The Models & Keys page: which services are ready, the search over the others, the keys
// of a service, and the form that stores one with the exact body it sends.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

vi.mock("@/components/feedback", () => ({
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

beforeAll(() => {
  // Radix measures the checkbox of a form, and jsdom has nothing to measure with.
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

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
  it("puts the services with a key first and offers the others with a button", async () => {
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");
    expect(screen.getByRole("heading", { level: 1, name: "Models & Keys" })).toBeTruthy();

    const ready = screen.getByRole("list", { name: "Services with a key" });
    expect(within(ready).getByRole("button", { name: /DeepSeek/ }).getAttribute("aria-expanded")).toBe("false");
    expect(within(ready).getByText("1 model")).toBeTruthy();
    expect(within(ready).queryByRole("button", { name: /add a key/i })).toBeNull();

    const others = screen.getByRole("list", { name: "Services without a key" });
    expect(within(others).getByText("2 models")).toBeTruthy();
    expect(within(others).getByRole("button", { name: "Add a key for OpenAI" })).toBeTruthy();
    expect(
      screen.getByText("The list has 2 services with 3 models. It was updated from models.dev 5m ago."),
    ).toBeTruthy();
  });

  it("says that agents cannot think while no service has a key", async () => {
    const cat = makeCatalog();
    mockAPI({ catalog: { ...cat, providers: cat.providers.map((p) => ({ ...p, credentialed: false })) } });
    render(<ModelsV2 />);
    expect(await screen.findByText(/None yet, so your agents cannot think/)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Services with a key" })).toBeNull();
  });

  it("opens a service into its models and closes it again", async () => {
    render(<ModelsV2 />);
    const toggle = await screen.findByRole("button", { name: /DeepSeek/ });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const models = screen.getByRole("table", { name: "The models of DeepSeek" });
    expect(within(models).getByText("deepseek-chat")).toBeTruthy();
    expect(within(models).getByText("64k")).toBeTruthy();
    expect(within(models).getByText("$0.27")).toBeTruthy();
    expect(within(models).getByText("—")).toBeTruthy(); // no output price
    expect(within(models).getByText("use tools")).toBeTruthy();
    // The other service is not drawn, and its keys are not asked for, while it is closed.
    expect(screen.queryByRole("table", { name: "The models of OpenAI" })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("deepseek-chat")).toBeNull();
  });

  it("says what each model can do beside its context", async () => {
    render(<ModelsV2 />);
    fireEvent.click(await screen.findByRole("button", { name: /^OpenAI/ }));
    const models = await screen.findByRole("table", { name: "The models of OpenAI" });
    const row = (id: string) => within(models).getByText(id).closest("tr") as HTMLElement;
    expect(within(row("gpt-4o")).getByText("128k")).toBeTruthy();
    expect(within(row("gpt-4o")).getByText("use tools")).toBeTruthy();
    expect(within(row("o3")).getByText("200k")).toBeTruthy();
    expect(within(row("o3")).getByText(/reason/)).toBeTruthy();
  });

  it("finds a service by one of its models and opens it with only those", async () => {
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");
    fireEvent.change(screen.getByLabelText("Search services and models"), { target: { value: "o3" } });
    const found = await screen.findByRole("list", { name: "Found services" });
    expect(within(found).queryByText("DeepSeek")).toBeNull();
    expect(within(found).getByText("o3")).toBeTruthy();
    expect(within(found).queryByText("gpt-4o")).toBeNull();
    expect(within(found).getByText("1 model")).toBeTruthy();
  });

  it("does not open, draw or read the keys of every hit of a wide search", async () => {
    const many = Array.from({ length: 90 }, (_, i) => ({
      ...makeKeyedCatalog().providers[0],
      id: `svc-${i}`,
      name: `Service ${i}`,
      credentialed: false,
    }));
    mockAPI({ catalog: { ...makeCatalog(), providers: many, provider_count: 90 } });
    render(<ModelsV2 />);
    await screen.findByText("Service 0");
    // Before a search a few stand there, and the rest is one press away.
    expect(screen.getByRole("list", { name: "Services without a key" }).children).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Show more of the 82 others" }));
    expect(screen.getByRole("list", { name: "Services without a key" }).children).toHaveLength(68);

    fireEvent.change(screen.getByLabelText("Search services and models"), { target: { value: "service" } });
    const found = await screen.findByRole("list", { name: "Found services" });
    expect(found.children).toHaveLength(60);
    expect(found.querySelector('[aria-expanded="true"]')).toBeNull();
    expect(getJSON).not.toHaveBeenCalledWith("/api/provider/keys", expect.anything());
  });

  it("says that nothing was found, and what to do with an empty list", async () => {
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");
    fireEvent.change(screen.getByLabelText("Search services and models"), { target: { value: "zzz" } });
    await screen.findByText("Nothing found");
    expect(screen.getByText("No service and no model matches “zzz”.")).toBeTruthy();
    cleanup();

    mockAPI({ catalog: { ...makeCatalog(), api_synced_at: "0001-01-01T00:00:00Z", providers: [], provider_count: 0 } });
    render(<ModelsV2 />);
    await screen.findByText("The list is empty");
    expect(screen.getByRole("button", { name: "Update the list" })).toBeTruthy();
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

    fireEvent.click(screen.getByRole("button", { name: "Update the list" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/catalog/sync", {}),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("The list is up to date: 21 services, 210 models", "success"),
    );
    await waitFor(() => {
      const calls = getJSON.mock.calls.filter((c) => c[0] === "/api/catalog");
      expect(calls.length).toBe(2);
    });
  });

  it("says why the list could not be updated", async () => {
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/catalog/sync") return Promise.reject(new Error("models.dev down"));
      return Promise.resolve({ connected: false });
    });
    render(<ModelsV2 />);
    await screen.findByText("DeepSeek");

    fireEvent.click(screen.getByRole("button", { name: "Update the list" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("The list could not be updated: models.dev down", "error"),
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
    expect(screen.getByRole("button", { name: "Continue with ChatGPT" })).toBeTruthy();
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
    fireEvent.click(screen.getByRole("button", { name: /^OpenAI/ }));

    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/provider/keys", { env: "OPENAI_API_KEY" }),
    );
    expect(screen.getByRole("heading", { name: "Keys" })).toBeTruthy();
    await screen.findByText("work");
    expect(screen.getByText("…1111")).toBeTruthy();
    expect(screen.getByText("personal")).toBeTruthy();
    // The value is never shown — only the fingerprint.
    expect(screen.queryByText(/sk-/)).toBeNull();
    expect(screen.getByText("In use")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use personal" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use work" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove work" })).toBeTruthy();
  });

  it("says the keyring is empty and offers Add key", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keys: [] });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByRole("button", { name: /^OpenAI/ }));

    await screen.findByText("No key is stored for OpenAI.");
    expect(screen.getByRole("button", { name: "Store a key" })).toBeTruthy();
  });

  it("shows Loading… while the keyring loads", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/catalog") return Promise.resolve(makeKeyedCatalog());
      return new Promise(() => {});
    });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByRole("button", { name: /^OpenAI/ }));
    await screen.findByText("Loading…");
  });

  it("says that the keys could not be read, and never that there are none", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keysError: "forbidden" });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByRole("button", { name: /^OpenAI/ }));

    expect((await screen.findByRole("alert")).textContent).toContain("The keys could not be read: forbidden");
    expect(screen.queryByText("No key is stored for OpenAI.")).toBeNull();
    // Storing a key into a list nobody could read would look like the first one.
    expect(screen.queryByRole("button", { name: /Store/ })).toBeNull();

    mockAPI({ catalog: makeKeyedCatalog(), keys: [] });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("No key is stored for OpenAI.");
  });

  it("draws no keyring for a provider with no credential env", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keys: [] });
    render(<ModelsV2 />);
    await screen.findByText("Ollama");
    fireEvent.click(screen.getByText("Ollama"));

    await screen.findByText("llama3.2");
    expect(screen.queryByRole("heading", { name: "Keys" })).toBeNull();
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
    fireEvent.click(screen.getByRole("button", { name: /^OpenAI/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Use personal" }));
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
    fireEvent.click(screen.getByRole("button", { name: /^OpenAI/ }));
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
    fireEvent.click(screen.getByRole("button", { name: /^OpenAI/ }));
    await screen.findByText("No key is stored for OpenAI.");

    fireEvent.click(screen.getByRole("button", { name: "Store a key" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a key for OpenAI" });
    expect(
      within(dialog).getByText(/shows only its last characters/),
    ).toBeTruthy();

    const label = within(dialog).getByLabelText("Name");
    const value = within(dialog).getByLabelText("Key");
    const save = within(dialog).getByRole("button", { name: "Save key" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    // The first key of a service only has to be pasted: it has a name and is used at once.
    expect((label as HTMLInputElement).value).toBe("default");
    expect(
      within(dialog).getByRole("checkbox", { name: "Use this key from now on" }).getAttribute("aria-checked"),
    ).toBe("true");

    // The reveal toggle switches the password field to plain text and back.
    expect((value as HTMLInputElement).type).toBe("password");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reveal key" }));
    expect((value as HTMLInputElement).type).toBe("text");
    fireEvent.click(within(dialog).getByRole("button", { name: "Hide key" }));
    expect((value as HTMLInputElement).type).toBe("password");

    fireEvent.change(label, { target: { value: "  personal  " } });
    fireEvent.change(value, { target: { value: "  sk-secret-xyz  " } });
    expect(save.disabled).toBe(false);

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
    fireEvent.click(screen.getByRole("button", { name: /^OpenAI/ }));
    await screen.findByText("No key is stored for OpenAI.");

    fireEvent.click(screen.getByRole("button", { name: "Store a key" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a key for OpenAI" });
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "work" } });
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "sk-1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save key" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("keyring locked", "error"));
    expect(screen.getByRole("dialog", { name: "Add a key for OpenAI" })).toBeTruthy();
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe("work");
  });

  it("closes through Cancel and clears the fields for the next open", async () => {
    mockAPI({ catalog: makeKeyedCatalog(), keys: [] });
    render(<ModelsV2 />);
    await screen.findByText("OpenAI");
    fireEvent.click(screen.getByRole("button", { name: /^OpenAI/ }));
    await screen.findByText("No key is stored for OpenAI.");

    fireEvent.click(screen.getByRole("button", { name: "Store a key" }));
    let dialog = await screen.findByRole("dialog", { name: "Add a key for OpenAI" });
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "draft" } });
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "sk-draft" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Store a key" }));
    dialog = await screen.findByRole("dialog", { name: "Add a key for OpenAI" });
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe("default");
    expect((within(dialog).getByLabelText("Key") as HTMLInputElement).value).toBe("");
  });
});

describe("AddKeyDialog — the shared dialog on its own", () => {
  it("renders nothing while closed and opens on its title when open", async () => {
    const { rerender } = render(
      <AddKeyDialog open={false} onOpenChange={() => {}} provider="OpenAI"
        env="OPENAI_API_KEY" onSubmit={vi.fn()} />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <AddKeyDialog open onOpenChange={() => {}} provider="OpenAI"
        env="OPENAI_API_KEY" onSubmit={vi.fn()} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add a key for OpenAI" });
    expect(within(dialog).getByText("OPENAI_API_KEY")).toBeTruthy();
  });

  it("closes through the close button without submitting", async () => {
    const onSubmit = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <AddKeyDialog open onOpenChange={onOpenChange} provider="OpenAI"
        env="OPENAI_API_KEY" onSubmit={onSubmit} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add a key for OpenAI" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("trims the payload, defaults active to false, and closes only on a true result", async () => {
    const onSubmit = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onOpenChange = vi.fn();
    render(
      <AddKeyDialog open onOpenChange={onOpenChange} provider="OpenAI"
        env="OPENAI_API_KEY" onSubmit={onSubmit} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add a key for OpenAI" });
    const label = within(dialog).getByLabelText("Name");
    const value = within(dialog).getByLabelText("Key");
    const save = within(dialog).getByRole("button", { name: "Save key" }) as HTMLButtonElement;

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
    expect(screen.getByRole("dialog", { name: "Add a key for OpenAI" })).toBeTruthy();

    // Enter in the key field is the same commit; true closes it.
    fireEvent.submit(value.closest("form")!);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("disables the fields and the Add button while busy", async () => {
    render(
      <AddKeyDialog open busy onOpenChange={() => {}} provider="OpenAI"
        env="OPENAI_API_KEY" onSubmit={vi.fn()} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Add a key for OpenAI" });
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).disabled).toBe(true);
    expect((within(dialog).getByLabelText("Key") as HTMLInputElement).disabled).toBe(true);
    expect(
      (within(dialog).getByRole("button", { name: "Save key" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

// ───────────────────────────── the wiring and the rules ─────────────────────────────

describe("ModelsV2 — the wiring and the one copy of the rules", () => {
  it("wires ModelsV2 into the App's dispatch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/connect/models")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/connect\/models"\)\.then\(\(m\) => \(\{ default: m\.ModelsV2 \}\)\)/,
    );
    expect(app).toMatch(/active === "models" \? \(\s*<ModelsV2 \/>\s*\) :/);
    expect(app).toContain("connectView ?");
    expect(app).toMatch(/connectView \? \(\s*connectView\s*\) :/);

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

  it("writes the add-key form once and the surface opens it", () => {
    const surface = readFileSync("src/components/v2/connect/models.tsx", "utf8");
    const dialogs = readFileSync("src/components/v2/connect/models-dialogs.tsx", "utf8");

    expect(surface).toContain('from "./models-dialogs"');
    expect(surface).toContain("AddKeyDialog");
    expect(dialogs).toContain("export function AddKeyDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain("modelsAddKeyPayload");
    expect(dialogs).toContain("modelsAddKeyTitle");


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
