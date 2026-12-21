// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const getJSON = vi.fn();
const postJSON = vi.fn();
const postAction = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

import {
  Setup,
  anyCredentialed,
  defaultSetupFallbacks,
  mergeSetupTaskRouting,
  providerKeyEnv,
  rankProviders,
  setupFallbackCandidates,
  setupModelChain,
  setupTaskSelection,
  uniqueSetupChainName,
  type SetupProvider,
} from "@/features/setup/components/Setup";
import { UIProvider } from "@/components/ui/feedback";
import type {
  CatalogListResponseProvidersItem,
  CatalogListResponseProvidersItemModelsItem,
} from "@/app/api/types.generated";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

// provider builds a COMPLETE catalog row — the daemon always sends every
// field of a provider, so a fixture that leaves one out would be a fixture
// the daemon cannot produce.
function provider(
  over: Partial<CatalogListResponseProvidersItem> = {},
): CatalogListResponseProvidersItem {
  return {
    id: "x",
    api: "",
    doc: "",
    family: "",
    name: "",
    credentialed: false,
    model_count: 0,
    env: [],
    models: [],
    ...over,
  };
}

// model builds a COMPLETE catalog model row — same rule as provider().
function model(
  over: Partial<CatalogListResponseProvidersItemModelsItem> = {},
): CatalogListResponseProvidersItemModelsItem {
  return {
    id: "m",
    name: "m",
    family: "",
    context: 0,
    output: 0,
    reasoning: false,
    tool_call: false,
    strict_tool_args: false,
    grammar_constrained_decoding: false,
    schema_constrained_decoding: false,
    ...over,
  };
}

afterEach(cleanup);
beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  postJSON.mockResolvedValue({});
  postAction.mockResolvedValue({});
});

async function keepDefaultPassword() {
  await waitFor(() => expect(screen.getByText("Console access")).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Keep default password" }));
  await waitFor(() => expect(screen.getByText("Choose a provider")).toBeTruthy());
}

describe("pure helpers", () => {
  it("providerKeyEnv prefers a *_API_KEY / *_KEY / *_TOKEN name, null when keyless", () => {
    expect(providerKeyEnv(provider({ env: ["X_BASE", "X_API_KEY"] }))).toBe("X_API_KEY");
    expect(providerKeyEnv(provider({ env: ["X_TOKEN"] }))).toBe("X_TOKEN");
    expect(providerKeyEnv(provider({ env: [] }))).toBeNull();
    expect(providerKeyEnv(provider({ id: "ollama-local" }))).toBeNull();
  });

  it("anyCredentialed reflects the auto-open signal", () => {
    expect(anyCredentialed({ providers: [provider({ id: "a" }), provider({ id: "b", credentialed: true })] })).toBe(true);
    expect(anyCredentialed({ providers: [provider({ id: "ollama-local", env: [], credentialed: true })] })).toBe(true);
    expect(anyCredentialed({ providers: [provider({ id: "a" })] })).toBe(false);
    expect(anyCredentialed(null)).toBe(false);
  });

  it("rankProviders surfaces credentialed, then keyed, then local; query filters", () => {
    const ps: SetupProvider[] = [
      provider({ id: "local", env: [] }),
      provider({ id: "openai", env: ["OPENAI_API_KEY"] }),
      provider({ id: "minimax", env: ["MINIMAX_API_KEY"], credentialed: true }),
    ];
    expect(rankProviders(ps, "").map((p) => p.id)).toEqual(["minimax", "openai", "local"]);
    expect(rankProviders(ps, "open").map((p) => p.id)).toEqual(["openai"]);
  });

  it("builds setup fallback chains and task routing without duplicates", () => {
    expect(setupModelChain("m1", ["m2", "m1", " ", "m3"])).toEqual(["m1", "m2", "m3"]);
    expect(uniqueSetupChainName({ main: ["m1"], "main-2": ["m2"] })).toBe("main-3");
    expect(setupTaskSelection(["chat", "salience", "code"])).toEqual(["chat", "code"]);
    expect(mergeSetupTaskRouting({ salience: ["cheap"] }, ["chat", "code"], "@main")).toEqual({
      salience: ["cheap"],
      chat: ["@main"],
      code: ["@main"],
    });
  });

  it("suggests fallback candidates from the picked/keyed providers", () => {
    const cat = {
      providers: [
        provider({
          id: "minimax",
          env: ["MINIMAX_API_KEY"],
          models: [model({ id: "primary" }), model({ id: "local-fallback" })],
        }),
        provider({
          id: "openai",
          env: ["OPENAI_API_KEY"],
          credentialed: true,
          models: [model({ id: "remote-fallback" })],
        }),
        provider({ id: "closed", env: ["CLOSED_API_KEY"], models: [model({ id: "not-runnable" })] }),
      ],
      provider_count: 3,
    };
    const candidates = setupFallbackCandidates(cat, "minimax", "primary");
    expect(candidates.map((c) => c.id)).toEqual(["local-fallback", "remote-fallback"]);
    expect(defaultSetupFallbacks(candidates, 1)).toEqual(["local-fallback"]);
  });
});

describe("Setup wizard", () => {
  const catalog = {
    providers: [
      provider({
        id: "minimax",
        env: ["MINIMAX_API_KEY"],
        credentialed: false,
        model_count: 2,
        models: [model({ id: "MiniMax-M2" }), model({ id: "MiniMax-M2-Light" })],
      }),
    ],
    provider_count: 1,
  };

  it("walks catalog → key → model → routing and finishes via onDone", async () => {
    getJSON.mockResolvedValue(catalog);
    const onDone = vi.fn();
    render(withUI(<Setup onDone={onDone} />));

    // Catalog non-empty → jumps to access, then the operator can keep the built-in loopback password.
    await keepDefaultPassword();

    fireEvent.click(screen.getByRole("button", { name: "Pick minimax" }));
    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "sk-secret-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Use minimax" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/provider/keys/add", {
        provider: "minimax",
        env: "MINIMAX_API_KEY",
        label: "default",
        value: "sk-secret-123",
        active: true,
      }),
    );
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", { name: "AGEZT_PROVIDER", value: "minimax" });
    expect(postJSON).toHaveBeenCalledWith("/api/provider/reload", {});

    // Model step → pick the one model → sets AGEZT_MODEL → password step.
    await waitFor(() => expect(screen.getByRole("button", { name: "Use model MiniMax-M2" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Use model MiniMax-M2" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", { name: "AGEZT_MODEL", value: "MiniMax-M2" }),
    );

    // Routing step: default preset builds a named fallback ladder and routes the core task types through it.
    await waitFor(() => expect(screen.getByText("Fallbacks and routing")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Save routing" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/chains/set", {
        chains: { main: ["MiniMax-M2", "MiniMax-M2-Light"] },
        default: "",
      }),
    );
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/routing/set", {
        chains: {
          chat: ["@main"],
          plan: ["@main"],
          code: ["@main"],
          delegate: ["@main"],
          verify: ["@main"],
        },
      }),
    );

    // Telegram is optional at the end.
    await waitFor(() => expect(screen.getByText("Telegram operator channel")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Skip Telegram" }));

    await waitFor(() => expect(screen.getByText("You're ready")).toBeTruthy());
    expect(screen.getByText(/Provider API key saved/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start chatting" }));
    expect(onDone).toHaveBeenCalled();
  });

  it("can set a custom console password before provider setup", async () => {
    getJSON.mockResolvedValue(catalog);
    render(withUI(<Setup />));
    await waitFor(() => expect(screen.getByText("Console access")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Console password"), { target: { value: "hunter2" } });
    fireEvent.change(screen.getByLabelText("Repeat console password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Set console password" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", { name: "AGEZT_WEB_PASSWORD", value: "hunter2" }),
    );
    await waitFor(() => expect(screen.getByText("Choose a provider")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Pick minimax" }));
    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "sk-x" } });
    fireEvent.click(screen.getByRole("button", { name: "Use minimax" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Use model MiniMax-M2" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Use model MiniMax-M2" }));
    await waitFor(() => expect(screen.getByText("Fallbacks and routing")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Simple/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue without routing" }));
    await waitFor(() => expect(screen.getByText("Telegram operator channel")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Skip Telegram" }));
    await waitFor(() => expect(screen.getByText("You're ready")).toBeTruthy());
  });

  it("uses an already credentialed provider without asking for the key again", async () => {
    getJSON.mockResolvedValue({
      providers: [
        provider({
          id: "minimax",
          env: ["MINIMAX_API_KEY"],
          credentialed: true,
          model_count: 1,
          models: [model({ id: "MiniMax-M2" })],
        }),
      ],
    });
    render(withUI(<Setup />));

    await keepDefaultPassword();
    fireEvent.click(screen.getByRole("button", { name: "Pick minimax" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Use minimax" })).toBeTruthy());
    expect(screen.queryByLabelText("API key")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use minimax" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", { name: "AGEZT_PROVIDER", value: "minimax" }),
    );
    expect(postJSON.mock.calls.some(([path]) => path === "/api/provider/keys/add")).toBe(false);
    await waitFor(() => expect(screen.getByRole("button", { name: "Use model MiniMax-M2" })).toBeTruthy());
    // The stored-credential path returns before the key checks — it never falls
    // through to the paste-a-key guard.
    expect(screen.queryByText("paste the API key first")).toBeNull();
  });

  it("finishes keyless/local providers without saying an API key was saved", async () => {
    getJSON.mockResolvedValue({
      providers: [
        provider({
          id: "ollama-local",
          env: [],
          credentialed: false,
          model_count: 1,
          models: [model({ id: "llama3.2" })],
        }),
      ],
    });
    render(withUI(<Setup />));

    await keepDefaultPassword();
    fireEvent.click(screen.getByRole("button", { name: "Pick ollama-local" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Use ollama-local" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Use ollama-local" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Use model llama3.2" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Use model llama3.2" }));
    await waitFor(() => expect(screen.getByText("Fallbacks and routing")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Simple/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue without routing" }));
    await waitFor(() => expect(screen.getByText("Telegram operator channel")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Skip Telegram" }));

    await waitFor(() => expect(screen.getByText("You're ready")).toBeTruthy());
    expect(screen.getByText(/Local\/keyless provider selected/)).toBeTruthy();
    expect(screen.queryByText(/Provider API key saved/)).toBeNull();
  });

  it("uses routing task chips instead of checkbox controls", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/routing") return Promise.resolve({ task_types: ["chat", "code"] });
      if (path === "/api/chains") return Promise.resolve({ chains: {}, default: "" });
      return Promise.resolve(catalog);
    });
    render(withUI(<Setup />));
    await keepDefaultPassword();
    fireEvent.click(screen.getByRole("button", { name: "Pick minimax" }));
    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "sk-x" } });
    fireEvent.click(screen.getByRole("button", { name: "Use minimax" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Use model MiniMax-M2" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Use model MiniMax-M2" }));
    await waitFor(() => expect(screen.getByText("Fallbacks and routing")).toBeTruthy());

    const chat = await screen.findByRole("button", { name: "Route chat through setup chain" });
    expect(chat.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chat);
    expect(chat.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("checkbox", { name: "Route chat through setup chain" })).toBeNull();
  });

  it("offers Sync when the catalog is empty", async () => {
    getJSON.mockResolvedValueOnce({ providers: [] }).mockResolvedValue(catalog);
    render(withUI(<Setup />));
    await waitFor(() => expect(screen.getByText("Model catalog")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Sync catalog" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/catalog/sync", {}));
  });

  it("overlay mode offers Skip", async () => {
    getJSON.mockResolvedValue(catalog);
    const onSkip = vi.fn();
    render(withUI(<Setup overlay onSkip={onSkip} />));
    await waitFor(() => expect(screen.getByRole("button", { name: "Skip setup" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Skip setup" }));
    expect(onSkip).toHaveBeenCalled();
  });
});
