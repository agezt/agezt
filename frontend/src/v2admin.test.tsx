// @vitest-environment jsdom
// Setup, Config Center and Backups: what each page shows for every answer of the daemon, the
// exact bodies its forms send, and what happens when something fails.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";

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

// The mock UI value is a single stable object: SetupV2's catalog loader is a
// useCallback keyed on `ui`, so a fresh object per render would re-fire the
// load effect on every render (the real context value is stable too).
vi.mock("@/components/feedback", () => {
  const ui = {
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  };
  return { useUI: () => ui };
});

const { openRun } = vi.hoisted(() => ({ openRun: vi.fn() }));
vi.mock("@/lib/runnav", () => ({ openRun }));

import { SetupV2 } from "@/components/v2/admin/setup";
import { ConfigCenterV2 } from "@/components/v2/admin/configcenter";
import { BackupsV2 } from "@/components/v2/admin/backup";
import { BackupRestoreDialog } from "@/components/v2/admin/backup-dialogs";
import {
  AgentRuntimeKeyDialog,
  QuickConfigDialog,
} from "@/components/v2/admin/configcenter-dialogs";
import {
  agentConfigDeleteAsk,
  buildQuickConfigActions,
  type AgentConfigEntry,
  type Field,
  type Section,
  type ValueEntry,
} from "@/lib/configcenter";
import { BACKUP_EMPTY_HINT, BACKUP_EMPTY_TITLE, type BackupCheckpoint } from "@/lib/backup";
import {
  SETUP_KEYLESS_READY_TEXT,
  SETUP_KEY_SAVED_READY_TEXT,
  SETUP_STORED_READY_TEXT,
  setupTelegramAccountBodies,
} from "@/lib/setup";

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

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  toast.mockReset();
  confirm.mockReset();
  postJSON.mockResolvedValue({});
  postAction.mockResolvedValue({});
  confirm.mockResolvedValue(true);
});

afterEach(cleanup);

// ══════════════════════════════════ Setup ══════════════════════════════════

function provider(over: Record<string, unknown> = {}) {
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

function model(over: Record<string, unknown> = {}) {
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

const SETUP_CATALOG = {
  providers: [
    provider({
      id: "minimax",
      env: ["MINIMAX_API_KEY"],
      credentialed: false,
      model_count: 2,
      models: [model({ id: "MiniMax-M2", name: "" }), model({ id: "MiniMax-M2-Light", name: "" })],
    }),
  ],
  provider_count: 1,
};

function setupGet(
  path: string,
  over: { catalog?: unknown; routing?: unknown; chains?: unknown } = {},
): Promise<unknown> {
  if (path === "/api/catalog") return Promise.resolve(over.catalog ?? SETUP_CATALOG);
  if (path === "/api/routing")
    return Promise.resolve(
      over.routing ?? { task_types: ["chat", "code"], chains: { salience: ["cheap"] } },
    );
  if (path === "/api/chains") return Promise.resolve(over.chains ?? { chains: null, default: "" });
  return Promise.reject(new Error("unexpected " + path));
}

/** The order the wizard says the models are tried in. */
function ladder(): (string | null)[] {
  const list = screen.getByText("Tried in this order").parentElement!.querySelector("ol")!;
  return [...list.querySelectorAll("li > span:last-child")].map((n) => n.textContent);
}

async function keepDefaultPassword() {
  await waitFor(() => expect(screen.getByRole("heading", { name: "Protect this console" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Keep the current one" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Connect an AI service" })).toBeTruthy());
}

async function walkToRouting(over: Parameters<typeof setupGet>[1] = {}) {
  getJSON.mockImplementation((path: string) => setupGet(path, over));
  render(<SetupV2 />);
  await keepDefaultPassword();
  await waitFor(() => expect(screen.getByLabelText("API key")).toBeTruthy());
  fireEvent.change(screen.getByLabelText("API key"), { target: { value: "sk-x" } });
  fireEvent.click(screen.getByRole("button", { name: "Use minimax" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Use model MiniMax-M2" })).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Use model MiniMax-M2" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Choose a stand-in" })).toBeTruthy());
  // Wait for the routing/chains reads to settle so the chip list is final.
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Use the stand-ins for plan" })).toBeNull(),
  );
}

describe("SetupV2 — the six-step walk", () => {
  it("walks catalog → access → provider → key → model → routing → telegram → done with exact payloads", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    const onDone = vi.fn();
    render(<SetupV2 onDone={onDone} />);

    // Catalog non-empty → jumps to access; keep the built-in loopback password.
    await keepDefaultPassword();

    // Provider: pick minimax, paste its key, Use minimax.
    fireEvent.click(screen.getByRole("button", { name: /^minimax/ }));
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
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
      name: "AGEZT_PROVIDER",
      value: "minimax",
    });
    expect(postJSON).toHaveBeenCalledWith("/api/provider/reload", {});

    // Model step → pick the primary model → sets AGEZT_MODEL → routing.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Use model MiniMax-M2" })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Use model MiniMax-M2" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_MODEL",
        value: "MiniMax-M2",
      }),
    );

    // Routing step: the default ladder includes the suggested fallback; the
    // task mode routes chat/code through @main and keeps the existing task.
    await waitFor(() => expect(screen.getByRole("heading", { name: "Choose a stand-in" })).toBeTruthy());
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Use the stand-ins for plan" })).toBeNull(),
    );
    expect(ladder()).toEqual(["MiniMax-M2", "MiniMax-M2-Light"]);
    fireEvent.click(screen.getByRole("button", { name: "Save and go on" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/chains/set", {
        chains: { main: ["MiniMax-M2", "MiniMax-M2-Light"] },
        default: "",
      }),
    );
    expect(postJSON).toHaveBeenCalledWith("/api/routing/set", {
      chains: { salience: ["cheap"], chat: ["@main"], code: ["@main"] },
    });

    // Telegram: one field alone is an error; both save the two account bodies.
    await waitFor(() => expect(screen.getByRole("heading", { name: "Talk to them on Telegram" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Telegram chat ID"), { target: { value: "12345" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Telegram" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Telegram needs both the bot token and your chat ID",
        "error",
      ),
    );
    expect(postJSON.mock.calls.some(([p]) => p === "/api/channel/account/set")).toBe(false);

    fireEvent.change(screen.getByLabelText("Telegram bot token"), {
      target: { value: "123:abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Telegram" }));
    for (const body of setupTelegramAccountBodies("123:abc", "12345")) {
      await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/channel/account/set", body));
    }

    // Done card names the provider readiness line and starts chatting.
    await waitFor(() => expect(screen.getByRole("heading", { name: "You're ready" })).toBeTruthy());
    expect(screen.getByText(new RegExp(SETUP_KEY_SAVED_READY_TEXT))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start chatting" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("checks the custom password pair and lets Back return to the catalog step", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    render(<SetupV2 />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Protect this console" })).toBeTruthy());

    // Empty password → toast, no write.
    fireEvent.click(screen.getByRole("button", { name: "Save the password" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Type a password first", "error"));
    expect(postJSON).not.toHaveBeenCalledWith("/api/config/set", expect.anything());

    // Mismatched pair → toast, no write.
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "hunter2" } });
    fireEvent.change(screen.getByLabelText("The same password again"), {
      target: { value: "hunter3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save the password" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The two passwords are not the same", "error"));
    expect(postJSON).not.toHaveBeenCalledWith("/api/config/set", expect.anything());

    // Matching pair trims and posts the password, then the provider step opens.
    fireEvent.change(screen.getByLabelText("The same password again"), {
      target: { value: "hunter2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save the password" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_WEB_PASSWORD",
        value: "hunter2",
      }),
    );
    await waitFor(() => expect(screen.getByRole("heading", { name: "Connect an AI service" })).toBeTruthy());

    // Back walks one step back: provider → access → catalog.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Protect this console" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Get the list of AI models" })).toBeTruthy());
    expect(screen.getByRole("button", { name: "Get the list" })).toBeTruthy();
  });

  it("finishes a keyless/local provider without claiming a key was saved", async () => {
    getJSON.mockImplementation((path: string) =>
      setupGet(path, {
        catalog: {
          providers: [
            provider({
              id: "ollama-local",
              env: [],
              credentialed: false,
              model_count: 1,
              models: [model({ id: "llama3.2" })],
            }),
          ],
          provider_count: 1,
        },
      }),
    );
    render(<SetupV2 />);
    await keepDefaultPassword();

    // The provider row carries the local badge and no key field.
    expect(screen.getByText("Needs no key")).toBeTruthy();
    expect(screen.getByText("ollama-local needs no key. Nothing to paste.")).toBeTruthy();
    expect(screen.queryByLabelText("API key")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Use ollama-local" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Use model llama3.2" })).toBeTruthy());
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
      name: "AGEZT_PROVIDER",
      value: "ollama-local",
    });
    expect(postJSON.mock.calls.some(([p]) => p === "/api/provider/keys/add")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Use model llama3.2" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Choose a stand-in" })).toBeTruthy());

    // Simple mode writes no chain and no routing.
    fireEvent.click(screen.getByRole("button", { name: /Use only this model/ }));
    fireEvent.click(screen.getByRole("button", { name: "Go on" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Talk to them on Telegram" })).toBeTruthy());
    expect(postJSON.mock.calls.some(([p]) => p === "/api/chains/set")).toBe(false);
    expect(postJSON.mock.calls.some(([p]) => p === "/api/routing/set")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "You're ready" })).toBeTruthy());
    expect(screen.getByText(new RegExp(SETUP_KEYLESS_READY_TEXT))).toBeTruthy();
    expect(screen.queryByText(new RegExp(SETUP_KEY_SAVED_READY_TEXT))).toBeNull();

    // "Connect another service" returns to the provider step.
    fireEvent.click(screen.getByRole("button", { name: "Connect another service" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Connect an AI service" })).toBeTruthy());
  });

  it("uses a stored credential without asking for a key again", async () => {
    getJSON.mockImplementation((path: string) =>
      setupGet(path, {
        catalog: {
          providers: [
            provider({
              id: "minimax",
              env: ["MINIMAX_API_KEY"],
              credentialed: true,
              model_count: 1,
              models: [model({ id: "MiniMax-M2" })],
            }),
          ],
          provider_count: 1,
        },
      }),
    );
    render(<SetupV2 />);
    await keepDefaultPassword();

    expect(screen.getByText("Ready to use")).toBeTruthy();
    expect(screen.getByText("A key for minimax is already saved. Nothing to paste.")).toBeTruthy();
    expect(screen.queryByLabelText("API key")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use minimax" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_PROVIDER",
        value: "minimax",
      }),
    );
    expect(postJSON.mock.calls.some(([p]) => p === "/api/provider/keys/add")).toBe(false);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Use model MiniMax-M2" })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Use model MiniMax-M2" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Choose a stand-in" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Use only this model/ }));
    fireEvent.click(screen.getByRole("button", { name: "Go on" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Talk to them on Telegram" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "You're ready" })).toBeTruthy());
    expect(screen.getByText(new RegExp(SETUP_STORED_READY_TEXT))).toBeTruthy();
  });

  it("blocks Use when the key-backed provider has no pasted key", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    render(<SetupV2 />);
    await keepDefaultPassword();
    fireEvent.click(screen.getByRole("button", { name: "Use minimax" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Paste the key first", "error"));
    expect(postJSON.mock.calls.some(([p]) => p === "/api/provider/keys/add")).toBe(false);
    expect(screen.queryByRole("button", { name: "Use model MiniMax-M2" })).toBeNull();
  });

  it("filters the provider list by the search box", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    render(<SetupV2 />);
    await keepDefaultPassword();
    expect(screen.getByRole("button", { name: /^minimax/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search providers"), { target: { value: "zzz" } });
    await waitFor(() => expect(screen.getByText("No service matches this search.")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /^minimax/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Use minimax" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Search providers"), { target: { value: "" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /^minimax/ })).toBeTruthy());
    expect(screen.getByRole("button", { name: "Use minimax" })).toBeTruthy();
  });

  it("offers Sync when the catalog is empty and advances to access afterwards", async () => {
    getJSON
      .mockResolvedValueOnce({ providers: [], provider_count: 0 })
      .mockImplementation((path: string) => setupGet(path));
    render(<SetupV2 />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Get the list of AI models" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Get the list" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/catalog/sync", {}));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Protect this console" })).toBeTruthy());
  });

  it("opens the first run on a welcome that can be skipped, and asks one thing after it", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    const onSkip = vi.fn();
    render(<SetupV2 overlay onSkip={onSkip} />);
    // The welcome has the page: no question and no field yet.
    const title = screen.getByRole("heading", { level: 1, name: "Welcome to AGEZT" });
    expect(document.activeElement).toBe(title);
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Skip setup" }));
    expect(onSkip).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Get started" }));
    const step = await screen.findByRole("heading", { level: 1, name: "Protect this console" });
    await waitFor(() => expect(document.activeElement).toBe(step));
    // It can still be skipped from any question.
    expect(screen.getByRole("button", { name: "Skip setup" })).toBeTruthy();
  });

  it("goes to the chat from the last page, as its button says", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    location.hash = "setup";
    await walkToRouting();
    fireEvent.click(screen.getByRole("button", { name: /Use only this model/ }));
    fireEvent.click(screen.getByRole("button", { name: "Go on" }));
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start chatting" }));
    expect(location.hash).toBe("#chat");
  });

  it("does not leave the service step because ChatGPT was connected before", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    postJSON.mockImplementation((path: string) =>
      Promise.resolve(path === "/api/provider/oauth/status" ? { connected: true, email: "me@example.com" } : {}),
    );
    render(<SetupV2 />);
    await keepDefaultPassword();
    await waitFor(() => expect(screen.getByText("ChatGPT is connected")).toBeTruthy());
    expect(screen.getByRole("heading", { name: "Connect an AI service" })).toBeTruthy();
  });

  it("toasts the daemon message when the catalog read fails", async () => {
    getJSON.mockRejectedValue(new Error("catalog down"));
    render(<SetupV2 />);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("catalog down", "error"));
    expect(screen.getByRole("heading", { name: "Get the list of AI models" })).toBeTruthy();
  });
});

describe("SetupV2 — routing details", () => {
  it("toggles a task chip, toggles a fallback, and saves the remaining task and ladder", async () => {
    await walkToRouting();

    // Both chips start pressed from the daemon's task list.
    const chat = screen.getByRole("button", { name: "Use the stand-ins for chat" });
    const code = screen.getByRole("button", { name: "Use the stand-ins for code" });
    expect(chat.getAttribute("aria-pressed")).toBe("true");
    expect(code.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chat);
    expect(
      screen
        .getByRole("button", { name: "Use the stand-ins for chat" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    // Toggle it back on (the add branch), then off again for the save below.
    fireEvent.click(screen.getByRole("button", { name: "Use the stand-ins for chat" }));
    expect(
      screen
        .getByRole("button", { name: "Use the stand-ins for chat" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Use the stand-ins for chat" }));
    expect(
      screen
        .getByRole("button", { name: "Use the stand-ins for chat" })
        .getAttribute("aria-pressed"),
    ).toBe("false");

    // The suggested fallback is on by default; remove it.
    fireEvent.click(screen.getByRole("button", { name: "Remove stand-in MiniMax-M2-Light" }));
    expect(screen.getByRole("button", { name: "Add stand-in MiniMax-M2-Light" })).toBeTruthy();
    expect(ladder()).toEqual(["MiniMax-M2"]);

    fireEvent.click(screen.getByRole("button", { name: "Save and go on" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/chains/set", {
        chains: { main: ["MiniMax-M2"] },
        default: "",
      }),
    );
    expect(postJSON).toHaveBeenCalledWith("/api/routing/set", {
      chains: { salience: ["cheap"], code: ["@main"] },
    });
  });

  it("points the default chain at the new ladder in default mode and writes no routing", async () => {
    await walkToRouting({
      chains: { chains: { main: ["old"] }, default: "main" },
      routing: { task_types: ["chat"], chains: {} },
    });
    fireEvent.click(screen.getByRole("button", { name: /For everything/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save and go on" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/chains/set", {
        chains: { main: ["old"], "main-2": ["MiniMax-M2", "MiniMax-M2-Light"] },
        default: "main-2",
      }),
    );
    expect(postJSON.mock.calls.some(([p]) => p === "/api/routing/set")).toBe(false);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Talk to them on Telegram" })).toBeTruthy());
  });

  it("stays on routing and toasts when the chain write fails", async () => {
    postJSON.mockImplementation((path: string) =>
      path === "/api/chains/set"
        ? Promise.reject(new Error("chain boom"))
        : Promise.resolve({}),
    );
    await walkToRouting();
    fireEvent.click(screen.getByRole("button", { name: "Save and go on" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("chain boom", "error"));
    expect(screen.queryByRole("heading", { name: "Talk to them on Telegram" })).toBeNull();
    expect(postJSON.mock.calls.some(([p]) => p === "/api/routing/set")).toBe(false);
  });
});

// ════════════════════════════ Config Center ═════════════════════════════════

function fieldRow(
  env: string,
  label: string,
  apply: "live" | "restart",
  over: Partial<Field> = {},
): Field {
  return { env, label, type: "text", secret: false, required: false, apply, ...over };
}

const CC_SCHEMA: { sections: Section[] } = {
  sections: [
    {
      id: "provider",
      name: "Provider & Model",
      help: "Applies live.",
      source: "builtin",
      fields: [
        fieldRow("AGEZT_PROVIDER", "Provider", "live"),
        fieldRow("AGEZT_MODEL", "Model", "live"),
      ],
    },
    {
      id: "telegram",
      name: "Telegram",
      source: "builtin",
      fields: [
        fieldRow("AGEZT_TELEGRAM_TOKEN", "Bot token", "restart", {
          type: "password",
          secret: true,
        }),
        fieldRow("AGEZT_TELEGRAM_CHAT_ID", "Allowed chat IDs", "restart", { type: "csv" }),
      ],
    },
    {
      id: "weather-skill",
      name: "Weather Skill",
      source: "weather-skill",
      fields: [fieldRow("AGEZT_X_WEATHER_UNITS", "Units", "restart")],
    },
  ],
};

function ccValues(over: Record<string, Partial<ValueEntry>> = {}) {
  return {
    fields: [
      { env: "AGEZT_PROVIDER", secret: false, env_pinned: false, set: false, value: "", ...over.AGEZT_PROVIDER },
      { env: "AGEZT_MODEL", secret: false, env_pinned: false, set: true, value: "deepseek-chat", ...over.AGEZT_MODEL },
      { env: "AGEZT_TELEGRAM_TOKEN", secret: true, env_pinned: false, set: true, ...over.AGEZT_TELEGRAM_TOKEN },
      { env: "AGEZT_TELEGRAM_CHAT_ID", secret: false, env_pinned: false, set: false, value: "", ...over.AGEZT_TELEGRAM_CHAT_ID },
      { env: "AGEZT_X_WEATHER_UNITS", secret: false, env_pinned: false, set: false, value: "", ...over.AGEZT_X_WEATHER_UNITS },
    ],
  };
}

function ccGet(
  path: string,
  over: {
    schema?: unknown;
    values?: unknown;
    entries?: AgentConfigEntry[];
    inventory?: unknown;
  } = {},
): Promise<unknown> {
  if (path === "/api/config/schema") return Promise.resolve(over.schema ?? CC_SCHEMA);
  if (path === "/api/config/values") return Promise.resolve(over.values ?? ccValues());
  if (path === "/api/configcenter/list") return Promise.resolve({ entries: over.entries ?? [] });
  if (path === "/api/config")
    return Promise.resolve(
      over.inventory ?? {
        env: {},
        model: "MiniMax-M2",
        tool_count: 0,
        plugin_count: 0,
        ask_policy: "",
        system_prompt_set: false,
      },
    );
  return Promise.reject(new Error("unexpected " + path));
}

async function renderConfigCenter(over: Parameters<typeof ccGet>[1] = {}) {
  getJSON.mockImplementation((path: string) => ccGet(path, over));
  render(<ConfigCenterV2 />);
  await screen.findByRole("list", { name: "Common settings" });
}

const nav = () => screen.getByRole("navigation", { name: "Groups of settings" });
/** Opens one group from the list on the left. */
function openPart(name: string) {
  fireEvent.click(within(nav()).getByRole("button", { name }));
}
const setting = (name: string) => screen.getByRole("listitem", { name });
const search = (value: string) => fireEvent.change(screen.getByLabelText("Search settings"), { target: { value } });
const reads = (path: string) => getJSON.mock.calls.filter(([p]) => p === path).length;

describe("Config Center: finding a setting", () => {
  it("opens on what people look for most and lists the groups beside it", async () => {
    await renderConfigCenter();
    expect(screen.getByRole("heading", { level: 1, name: "Config Center" })).toBeTruthy();
    const common = screen.getByRole("list", { name: "Common settings" });
    // A task without a setting in this schema is not offered.
    expect(within(common).getAllByRole("button").map((b) => b.querySelector("span span")?.textContent)).toEqual([
      "The model your agents think with",
      "Telegram",
      "Plugins and skills",
    ]);
    expect(within(nav()).getAllByRole("heading").map((h) => h.textContent)).toEqual([
      "General",
      "Channels",
      "Plugins and skills",
      "More",
    ]);
    // No setting is listed before a group is chosen.
    expect(screen.queryByText("AGEZT_MODEL")).toBeNull();
  });

  it("shows one group at a time, with its help and where it came from", async () => {
    await renderConfigCenter();
    openPart("Provider & Model");
    expect(within(nav()).getByRole("button", { name: "Provider & Model" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("Applies live.")).toBeTruthy();
    expect(within(setting("Model")).getByText("deepseek-chat")).toBeTruthy();
    expect(within(setting("Model")).getByText("AGEZT_MODEL")).toBeTruthy();
    expect(within(setting("Provider")).getByText("Not set")).toBeTruthy();
    // The value is text, not a field that could be changed by accident.
    expect(screen.queryByDisplayValue("deepseek-chat")).toBeNull();

    openPart("Weather Skill");
    expect(screen.getByText("Added by weather-skill")).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "Model" })).toBeNull();
  });

  it("folds a long group and opens it on demand", async () => {
    const many = ["telegram", "email", "slack", "discord", "whatsapp", "matrix", "sms", "signal", "teams", "webhook", "ntfy", "pushover", "gotify", "line", "zulip"];
    await renderConfigCenter({
      schema: {
        sections: [
          ...CC_SCHEMA.sections,
          ...many.slice(1).map((id) => ({ id, name: `Channel ${id}`, source: "builtin", fields: [fieldRow(`AGEZT_${id}`, id, "restart")] })),
        ],
      },
    });
    expect(within(nav()).queryByRole("button", { name: "Channel zulip" })).toBeNull();
    const channels = within(nav()).getByRole("button", { name: "Channels" });
    expect(channels.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(channels);
    openPart("Channel zulip");
    expect(setting("zulip")).toBeTruthy();
  });

  it("searches in all groups at once, and says when nothing matches", async () => {
    await renderConfigCenter();
    search("weather");
    expect(setting("Units")).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "Model" })).toBeNull();
    search("AGEZT_MODEL");
    expect(setting("Model")).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "Provider" })).toBeNull();
    search("zzz-nomatch");
    expect(screen.getByText("No setting matches “zzz-nomatch”.")).toBeTruthy();
    search("");
    expect(screen.getByRole("list", { name: "Common settings" })).toBeTruthy();
  });

  it("draws a long result in parts", async () => {
    const fields = Array.from({ length: 50 }, (_, i) => fieldRow(`AGEZT_N${i}`, `Number ${i}`, "restart"));
    await renderConfigCenter({ schema: { sections: [...CC_SCHEMA.sections, { id: "big", name: "Big", source: "builtin", fields }] } });
    search("number");
    const list = screen.getByRole("list", { name: "Settings of Big" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(40);
    fireEvent.click(screen.getByRole("button", { name: "Show more of the 10 others" }));
    expect(within(screen.getByRole("list", { name: "Settings of Big" })).getAllByRole("listitem")).toHaveLength(50);
  });

  it("says when a change takes effect, from the settings when the daemon sends no answer of its own", async () => {
    await renderConfigCenter();
    fireEvent.click(screen.getByRole("button", { name: "When a change takes effect" }));
    expect(screen.getByText(/A change to 2 settings takes effect at once\. The other 3 need AGEZT/)).toBeTruthy();
    expect(screen.getByText("AGEZT_MODEL, AGEZT_PROVIDER")).toBeTruthy();
  });

  it("shows that it is loading, then an error with a way to try again", async () => {
    let resolveSchema!: (v: unknown) => void;
    const pending = new Promise<unknown>((r) => {
      resolveSchema = r;
    });
    getJSON.mockImplementation((path: string) => (path === "/api/config/schema" ? pending : ccGet(path)));
    render(<ConfigCenterV2 />);
    expect(await screen.findByText("Loading Config Center…")).toBeTruthy();
    resolveSchema(CC_SCHEMA);
    await screen.findByRole("list", { name: "Common settings" });
    cleanup();

    let fail = true;
    getJSON.mockImplementation((path: string) =>
      path === "/api/config/schema" && fail ? Promise.reject(new Error("schema down")) : ccGet(path),
    );
    render(<ConfigCenterV2 />);
    expect(await screen.findByText("schema down")).toBeTruthy();
    // A list that could not be read is not shown as an empty one.
    expect(screen.queryByLabelText("Search settings")).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByRole("list", { name: "Common settings" });
    expect(screen.queryByText("schema down")).toBeNull();
  });

  it("reads the settings and their values again on Refresh", async () => {
    await renderConfigCenter();
    const before = [reads("/api/config/schema"), reads("/api/config/values")];
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(reads("/api/config/schema")).toBe(before[0] + 1));
    expect(reads("/api/config/values")).toBe(before[1] + 1);
  });
});

describe("Config Center: changing a setting", () => {
  it("saves a new value, says that it is in effect and reads the values again", async () => {
    await renderConfigCenter();
    openPart("Provider & Model");
    postJSON.mockResolvedValueOnce({ env: "AGEZT_MODEL", saved: true, applied: "live" });
    const before = reads("/api/config/values");
    fireEvent.click(screen.getByRole("button", { name: "Change Model" }));
    const dialog = await screen.findByRole("dialog", { name: "Model" });
    expect(within(dialog).getByText("AGEZT_MODEL")).toBeTruthy();
    expect(within(dialog).getByText("Takes effect at once.")).toBeTruthy();
    const input = within(dialog).getByLabelText("Value") as HTMLInputElement;
    expect(input.value).toBe("deepseek-chat");
    // There is nothing to save until something changed.
    const save = within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "deepseek-reasoner" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", { name: "AGEZT_MODEL", value: "deepseek-reasoner" }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Model is saved and in effect", "success"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(reads("/api/config/values")).toBeGreaterThan(before);
  });

  it("keeps the form and what was typed when it could not be saved", async () => {
    await renderConfigCenter();
    openPart("Provider & Model");
    postJSON.mockRejectedValueOnce(new Error("read-only store"));
    fireEvent.click(screen.getByRole("button", { name: "Change Model" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Value"), { target: { value: "other" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("read-only store", "error"));
    expect((within(dialog).getByLabelText("Value") as HTMLInputElement).value).toBe("other");
  });

  it("closes on Cancel without saving", async () => {
    await renderConfigCenter();
    openPart("Provider & Model");
    fireEvent.click(screen.getByRole("button", { name: "Change Model" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Value"), { target: { value: "changed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("offers a choice as buttons and sends the one that was picked", async () => {
    await renderConfigCenter({
      schema: {
        sections: [
          ...CC_SCHEMA.sections,
          {
            id: "security",
            name: "Security",
            source: "builtin",
            fields: [
              fieldRow("AGEZT_ALLOW_ALL", "Allow all", "restart", { type: "bool" }),
              fieldRow("AGEZT_MODE", "Mode", "restart", { type: "select", options: ["", "ask", "deny"] }),
            ],
          },
        ],
      },
    });
    openPart("Security");
    fireEvent.click(screen.getByRole("button", { name: "Change Mode" }));
    let group = await screen.findByRole("group", { name: "Mode" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["Not set", "ask", "deny"]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Change Allow all" }));
    group = await screen.findByRole("group", { name: "Allow all" });
    expect(within(group).getByRole("button", { name: "Not set" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(group).getByRole("button", { name: "Off" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/config/set", { name: "AGEZT_ALLOW_ALL", value: "off" }));
  });

  it("never shows a secret, and removes it only with its own button", async () => {
    await renderConfigCenter({ values: ccValues({ AGEZT_TELEGRAM_TOKEN: { value: "leaked-by-mistake" } }) });
    openPart("Telegram");
    expect(within(setting("Bot token")).getByText("Stored")).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("leaked-by-mistake");

    fireEvent.click(screen.getByRole("button", { name: "Change Bot token" }));
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByLabelText("Value") as HTMLInputElement;
    expect(field.type).toBe("password");
    expect(field.value).toBe("");
    expect(within(dialog).getByText("One is stored. What you type here replaces it.")).toBeTruthy();
    // An empty form cannot wipe it.
    expect((within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    postJSON.mockResolvedValueOnce({ env: "AGEZT_TELEGRAM_TOKEN", saved: true, applied: "restart" });
    fireEvent.click(screen.getByRole("button", { name: "Remove Bot token" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/config/set", { name: "AGEZT_TELEGRAM_TOKEN", value: "" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Bot token removed", "success"));
  });

  it("does not offer to change what is set elsewhere, nor to remove what must stay", async () => {
    await renderConfigCenter({
      schema: {
        sections: [
          ...CC_SCHEMA.sections,
          {
            id: "sys",
            name: "System",
            source: "sys",
            fields: [
              fieldRow("AGEZT_X_RO", "Fixed", "restart", { read_only: true }),
              fieldRow("AGEZT_X_PINNED", "Pinned", "live"),
              fieldRow("AGEZT_X_LOCKED", "Locked secret", "restart", { type: "password", secret: true, locked: true }),
            ],
          },
        ],
      },
      values: {
        fields: [
          { env: "AGEZT_X_RO", secret: false, env_pinned: false, set: true, value: "system-value" },
          { env: "AGEZT_X_PINNED", secret: false, env_pinned: true, set: true, value: "gpt-4o" },
          { env: "AGEZT_X_LOCKED", secret: true, env_pinned: false, set: true },
        ],
      },
    });
    openPart("System");
    expect(within(setting("Fixed")).getByText("system-value")).toBeTruthy();
    expect(within(setting("Fixed")).getByText("Set by AGEZT itself")).toBeTruthy();
    expect(within(setting("Fixed")).queryByRole("button")).toBeNull();
    expect(within(setting("Pinned")).getByText("gpt-4o")).toBeTruthy();
    expect(within(setting("Pinned")).getByText("Set in the environment of AGEZT")).toBeTruthy();
    expect(within(setting("Pinned")).queryByRole("button")).toBeNull();
    expect(within(setting("Locked secret")).getAllByRole("button").map((b) => b.textContent)).toEqual(["Change"]);
  });
});

describe("Config Center: a common task", () => {
  it("opens its settings in one form, saves one of them and closes", async () => {
    await renderConfigCenter();
    fireEvent.click(screen.getByRole("button", { name: /The model your agents think with/ }));
    const quick = await screen.findByRole("dialog", { name: "The model your agents think with" });
    const rows = within(quick).getByRole("list", { name: "The model your agents think with" });
    expect(within(rows).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["Provider", "Model"]);

    postJSON.mockResolvedValueOnce({ env: "AGEZT_MODEL", saved: true, applied: "live" });
    fireEvent.click(within(quick).getByRole("button", { name: "Change Model" }));
    fireEvent.change(await screen.findByDisplayValue("deepseek-chat"), { target: { value: "deepseek-reasoner" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", { name: "AGEZT_MODEL", value: "deepseek-reasoner" }),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save" })).toBeNull());
    fireEvent.click(within(quick).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes on Escape", async () => {
    await renderConfigCenter();
    fireEvent.click(screen.getByRole("button", { name: /The model your agents think with/ }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("Config Center: values for agents", () => {
  const ENTRIES: AgentConfigEntry[] = [
    { key: "shared/provider-token", value: "leaked-by-mistake", rating: "secret", allowed_agents: ["ops"] },
    { key: "crm/address", value: "https://crm.example.test", rating: "restricted", description: "Where customers are kept", excluded_agents: ["guest"] },
    { key: "office/hours", value: "9 to 18", rating: "internal" },
  ];

  it("shows each value, who may read it, and never a secret one", async () => {
    await renderConfigCenter({ entries: ENTRIES });
    // They are read when they are looked at.
    expect(reads("/api/configcenter/list")).toBe(0);
    openPart("Values for agents");
    const list = await screen.findByRole("list", { name: "Values for agents" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(setting("shared/provider-token")).getByText("Stored, not shown")).toBeTruthy();
    expect(within(setting("shared/provider-token")).getByText("Secret")).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("leaked-by-mistake");
    expect(within(setting("crm/address")).getByText("https://crm.example.test")).toBeTruthy();
    expect(within(setting("crm/address")).getByText("Ask me")).toBeTruthy();
    expect(within(setting("crm/address")).getByText("All agents but not guest")).toBeTruthy();
    // The usual kind has no mark.
    expect(within(setting("office/hours")).queryByText("Internal")).toBeNull();
    expect(within(setting("office/hours")).getByText("All agents")).toBeTruthy();
  });

  it("asks before it removes one, and says when that failed", async () => {
    await renderConfigCenter({ entries: ENTRIES });
    openPart("Values for agents");
    const button = await screen.findByRole("button", { name: "Remove crm/address" });
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(button);
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(agentConfigDeleteAsk(ENTRIES[1])));
    expect(postJSON).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    const before = reads("/api/configcenter/list");
    fireEvent.click(button);
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/configcenter/delete", { key: "crm/address" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("crm/address removed", "success"));
    expect(reads("/api/configcenter/list")).toBeGreaterThan(before);

    confirm.mockResolvedValueOnce(true);
    postJSON.mockRejectedValueOnce(new Error("delete boom"));
    fireEvent.click(screen.getByRole("button", { name: "Remove office/hours" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("delete boom", "error"));
  });

  it("adds one with the exact body and reads the list again", async () => {
    await renderConfigCenter({ entries: [] });
    openPart("Values for agents");
    expect(await screen.findByText("There are none yet.")).toBeTruthy();
    const before = reads("/api/configcenter/list");
    fireEvent.click(screen.getByRole("button", { name: "Add a value" }));
    const dialog = await screen.findByRole("dialog");
    fillAgentValue(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/configcenter/set", AGENT_VALUE_BODY));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("crm/address saved", "success"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(reads("/api/configcenter/list")).toBeGreaterThan(before);
  });

  it("shows an error, not an empty list, when the values cannot be read", async () => {
    let fail = true;
    getJSON.mockImplementation((path: string) =>
      path === "/api/configcenter/list" && fail ? Promise.reject(new Error("nope")) : ccGet(path, { entries: ENTRIES }),
    );
    render(<ConfigCenterV2 />);
    await screen.findByRole("list", { name: "Common settings" });
    openPart("Values for agents");
    expect(await screen.findByText("nope")).toBeTruthy();
    expect(screen.queryByText("There are none yet.")).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("list", { name: "Values for agents" })).toBeTruthy();
  });
});

describe("Config Center: what AGEZT runs with", () => {
  it("is read only when it is opened, and lists the settings by name", async () => {
    await renderConfigCenter({
      inventory: { env: { AGEZT_MODEL: true, AGEZT_HOME: true, AGEZT_UNUSED: false }, model: "MiniMax-M2", tool_count: 3, plugin_count: 0, paths: { base: "/home/agezt" } },
    });
    expect(reads("/api/config")).toBe(0);
    openPart("What AGEZT runs with");
    expect(await screen.findByText("MiniMax-M2")).toBeTruthy();
    expect(reads("/api/config")).toBe(1);
    expect(screen.getByText("AGEZT_MODEL")).toBeTruthy();
    expect(screen.getByText("AGEZT_HOME")).toBeTruthy();
    expect(screen.queryByText(/AGEZT_UNUSED/)).toBeNull();
    expect(screen.getByText("/home/agezt")).toBeTruthy();
  });
});

const AGENT_VALUE_BODY = {
  key: "crm/address",
  value: "https://crm.example.test",
  rating: "restricted",
  description: "customers",
  allowed_agents: ["planner", "ops"],
  excluded_agents: ["guest"],
};

function fillAgentValue(dialog: HTMLElement) {
  const fill = (label: string, value: string) => fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  const save = within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fill("Name", "crm/address");
  // A name alone is not enough.
  expect(save.disabled).toBe(true);
  fill("Value", "https://crm.example.test");
  expect(save.disabled).toBe(false);
  fireEvent.click(within(dialog).getByRole("radio", { name: "Ask me" }));
  fill("Only these agents", "planner, ops");
  fill("Never these agents", "guest");
  fill("What it is for", "customers");
}

// ══════════════════════════════════ Backups ═════════════════════════════════

function checkpoint(over: Partial<BackupCheckpoint> = {}): BackupCheckpoint {
  return {
    id: "rb-abc123",
    kind: "file.snapshot",
    action: "file.write",
    run_id: "run-1",
    subject_id: "f1",
    subject_name: "reports/november.md",
    before: { abs_path: "/work/reports/november.md", exists: true },
    created_ms: Date.now() - 60_000,
    ...over,
  };
}

const BACKUP_ROWS = {
  checkpoints: [
    checkpoint(),
    checkpoint({
      id: "rb-def456",
      kind: "skill.status",
      action: "skill.set",
      run_id: undefined,
      subject_id: "skill-1",
      subject_name: "digest",
      before: undefined,
      before_status: "paused",
      created_ms: Date.now() - 120_000,
      applied_ms: Date.now() - 60_000,
    }),
  ],
  count: 2,
};

function backupsGet(rows: unknown = BACKUP_ROWS) {
  return (path: string) =>
    path === "/api/rollback/checkpoints" ? Promise.resolve(rows) : Promise.reject(new Error("unexpected " + path));
}

async function renderBackups(rows: unknown = BACKUP_ROWS) {
  getJSON.mockImplementation(backupsGet(rows));
  render(<BackupsV2 />);
  return screen.findByRole("list", { name: "Backups" });
}

describe("Backups: the list", () => {
  it("names what was changed, where it is, and what was brought back already", async () => {
    const list = await renderBackups();
    expect(screen.getByRole("heading", { level: 1, name: "Backups" })).toBeTruthy();
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const file = within(list).getByRole("listitem", { name: "november.md" });
    expect(within(file).getByText("reports")).toBeTruthy();
    expect(within(file).getByRole("button", { name: "Bring back november.md" })).toBeTruthy();
    const skill = within(list).getByRole("listitem", { name: "digest" });
    expect(within(skill).getByText("Skill, it was “paused”")).toBeTruthy();
    expect(within(skill).getByText("Brought back")).toBeTruthy();
    // It is done once, and there is no run to open.
    expect(within(skill).queryByRole("button")).toBeNull();
    expect(getJSON).toHaveBeenCalledWith("/api/rollback/checkpoints", undefined);
  });

  it("opens the run that made the change", async () => {
    await renderBackups();
    fireEvent.click(screen.getByRole("button", { name: "Open the run that changed november.md" }));
    expect(openRun).toHaveBeenCalledWith("run-1");
  });

  it("does not offer to bring back a setting whose old value was not kept", async () => {
    await renderBackups({
      checkpoints: [checkpoint({ kind: "config.setting", subject_name: "AGEZT_TOKEN", before: { rollbackable: false }, run_id: "" })],
      count: 1,
    });
    expect(screen.getByText("Only noted. The old value was not kept.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bring back AGEZT_TOKEN" })).toBeNull();
  });

  it("narrows by kind, and offers that only when there are several", async () => {
    const list = await renderBackups();
    const kinds = screen.getByRole("group", { name: "Kind of backup" });
    fireEvent.click(within(kinds).getByRole("button", { name: /Skills/ }));
    expect(within(list).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["digest"]);
    fireEvent.click(within(kinds).getByRole("button", { name: /All/ }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    cleanup();
    await renderBackups({ checkpoints: [checkpoint()], count: 1 });
    expect(screen.queryByRole("group", { name: "Kind of backup" })).toBeNull();
  });

  it("asks for one run by its trimmed ID and goes back to all", async () => {
    await renderBackups();
    fireEvent.change(screen.getByLabelText("ID of the run"), { target: { value: "  run-1  " } });
    // Typing alone reads nothing.
    expect(getJSON).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    await waitFor(() => expect(getJSON).toHaveBeenLastCalledWith("/api/rollback/checkpoints", { run_id: "run-1" }));
    expect(screen.getByText("Only what the run run-1 changed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(getJSON).toHaveBeenLastCalledWith("/api/rollback/checkpoints", undefined));
  });

  it("tells an empty list from a run that changed nothing", async () => {
    getJSON.mockImplementation(backupsGet({ checkpoints: [], count: 0 }));
    render(<BackupsV2 />);
    expect(await screen.findByText(BACKUP_EMPTY_TITLE)).toBeTruthy();
    expect(screen.getByText(BACKUP_EMPTY_HINT)).toBeTruthy();
    cleanup();
    await renderBackups();
    getJSON.mockImplementation(backupsGet({ checkpoints: [], count: 0 }));
    fireEvent.change(screen.getByLabelText("ID of the run"), { target: { value: "run-9" } });
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(await screen.findByText("Nothing was kept for this run.")).toBeTruthy();
    expect(screen.queryByText(BACKUP_EMPTY_TITLE)).toBeNull();
  });

  it("draws a long list in parts", async () => {
    const many = Array.from({ length: 70 }, (_, i) => checkpoint({ id: `rb-${i}`, subject_name: `f${i}.md` }));
    const list = await renderBackups({ checkpoints: many, count: 70 });
    expect(within(list).getAllByRole("listitem")).toHaveLength(60);
    fireEvent.click(screen.getByRole("button", { name: "Show more of the 10 others" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(70);
  });

  it("shows that it is loading, then an error with a way to try again", async () => {
    getJSON.mockReturnValue(new Promise(() => {}));
    render(<BackupsV2 />);
    expect(screen.getByText("Loading Backups…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Refresh" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    let fail = true;
    getJSON.mockImplementation((path: string) => (fail ? Promise.reject(new Error("backups down")) : backupsGet()(path)));
    render(<BackupsV2 />);
    expect(await screen.findByText("backups down")).toBeTruthy();
    expect(screen.queryByText(BACKUP_EMPTY_TITLE)).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("list", { name: "Backups" })).toBeTruthy();
  });
});

describe("Backups: bringing one back", () => {
  const open = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Bring back november.md" }));
    return screen.findByRole("dialog", { name: "Bring back november.md?" });
  };

  it("does nothing on Cancel; on yes it is sent once, says so and reads the list again", async () => {
    await renderBackups();
    let dialog = await open();
    expect(within(dialog).getByText(/changed in it since then is lost\. This cannot be undone from here\./)).toBeTruthy();
    expect(within(dialog).getByText("/work/reports/november.md")).toBeTruthy();
    expect(within(dialog).getByText("rb-abc123")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();

    let finish!: (v: unknown) => void;
    postJSON.mockImplementationOnce(
      () =>
        new Promise<unknown>((r) => {
          finish = r;
        }),
    );
    const before = getJSON.mock.calls.length;
    dialog = await open();
    fireEvent.click(within(dialog).getByRole("button", { name: "Bring it back" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/rollback/apply", { id: "rb-abc123" }));
    // While it runs it can neither be sent again nor be closed.
    for (const name of ["Bring it back", "Cancel"]) {
      expect((within(dialog).getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    finish({});
    await waitFor(() => expect(toast).toHaveBeenCalledWith("november.md is back", "success"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getJSON.mock.calls.length).toBeGreaterThan(before);
  });

  it("stays open with what the daemon said when it failed", async () => {
    await renderBackups();
    postJSON.mockRejectedValueOnce(new Error("restore boom"));
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole("button", { name: "Bring it back" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("restore boom", "error"));
    expect((within(dialog).getByRole("button", { name: "Bring it back" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("warns when it deletes a file that did not exist then", () => {
    render(
      <BackupRestoreDialog cp={checkpoint({ before: { exists: false } })} busy={false} onCancel={vi.fn()} onConfirm={vi.fn()} />,
    );
    const dialog = screen.getByRole("dialog", { name: "Delete november.md?" });
    expect(within(dialog).getByText(/There was no such file on .+ deletes it/)).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Delete it" })).toBeTruthy();
  });
});

// ═══════════════════════════ the forms on their own ═════════════════════════

describe("the form for a value agents can read", () => {
  it("empties itself after a save but keeps the kind, which the next value often shares", async () => {
    const onOpenChange = vi.fn();
    const onSaved = vi.fn().mockResolvedValue(undefined);
    render(<AgentRuntimeKeyDialog open onOpenChange={onOpenChange} onSaved={onSaved} toast={toast} />);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["public", "internal", "restricted", "secret"]);
    expect(within(dialog).getByRole("radio", { name: "Internal" }).getAttribute("aria-checked")).toBe("true");
    fillAgentValue(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/configcenter/set", AGENT_VALUE_BODY));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    for (const label of ["Name", "Value", "Only these agents", "Never these agents", "What it is for"]) {
      expect((within(dialog).getByLabelText(label) as HTMLInputElement).value, label).toBe("");
    }
    expect(within(dialog).getByRole("radio", { name: "Ask me" }).getAttribute("aria-checked")).toBe("true");
  });

  it("keeps what was typed when it could not be saved", async () => {
    const onOpenChange = vi.fn();
    const onSaved = vi.fn();
    postJSON.mockRejectedValueOnce(new Error("store locked"));
    render(<AgentRuntimeKeyDialog open onOpenChange={onOpenChange} onSaved={onSaved} toast={toast} />);
    const dialog = screen.getByRole("dialog");
    fillAgentValue(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("store locked", "error"));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe("crm/address");
  });

  it("closes on Cancel without saving", () => {
    const onOpenChange = vi.fn();
    render(<AgentRuntimeKeyDialog open onOpenChange={onOpenChange} onSaved={vi.fn()} toast={toast} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(postJSON).not.toHaveBeenCalled();
  });
});

describe("the form of a common task", () => {
  it("shows the settings of the task and closes from its button or Escape", () => {
    const values = Object.fromEntries(ccValues().fields.map((f) => [f.env, f])) as Record<string, ValueEntry>;
    const action = buildQuickConfigActions(CC_SCHEMA.sections).find((a) => a.id === "provider")!;
    const onClose = vi.fn();
    render(<QuickConfigDialog action={action} values={values} onSaved={vi.fn()} toast={toast} onClose={onClose} />);
    expect(within(setting("Model")).getByText("deepseek-chat")).toBeTruthy();
    expect(within(setting("Provider")).getByText("Not set")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

// ═════════════════════ the wiring and the one copy ══════════════════════════

describe("V2-3h — the wiring and the one copy of the rules", () => {
  it("wires SetupV2, ConfigCenterV2 and BackupsV2 into the App's dispatch and the overlay", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/admin/setup")');
    expect(app).toContain('import("@/components/v2/admin/configcenter")');
    expect(app).toContain('import("@/components/v2/admin/backup")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/admin\/setup"\)\.then\(\(m\) => \(\{ default: m\.SetupV2 \}\)\)/,
    );
    expect(app).toMatch(
      /import\("@\/components\/v2\/admin\/configcenter"\)\.then\(\(m\) => \(\{\s*default: m\.ConfigCenterV2,?\s*\}\)\)/,
    );
    expect(app).toMatch(
      /import\("@\/components\/v2\/admin\/backup"\)\.then\(\(m\) => \(\{ default: m\.BackupsV2 \}\)\)/,
    );
    expect(app).toMatch(/active === "setup" \? \(\s*<SetupV2 \/>\s*\) :/);
    expect(app).toMatch(/active === "configcenter" \? \(\s*<ConfigCenterV2 \/>\s*\) :/);
    expect(app).toMatch(/active === "backup" \? \(\s*<BackupsV2 \/>\s*\) :/);
    expect(app).toContain("adminView ?");
    expect(app).toMatch(/<SetupV2\s+overlay/);
    expect(app).toContain('from "@/lib/setup"');
  });

  it("keeps the rules and view types in lib/{setup,configcenter,backup}.ts, free of features and components", () => {
    for (const file of ["src/lib/setup.ts", "src/lib/configcenter.ts", "src/lib/backup.ts"]) {
      const lib = readFileSync(file, "utf8");
      expect(lib, `${file} imports no feature`).not.toContain("@/features/");
      expect(lib, `${file} imports no component`).not.toContain("@/components/");
    }
    const setup = readFileSync("src/lib/setup.ts", "utf8");
    for (const fn of [
      "export const SETUP_STEPS",
      "export const SETUP_STEP_ORDER",
      "export function setupProviderBadge",
      "export function setupStepIndex",
      "export function setupStepNumber",
      "export function setupStepTitle",
      "export function setupStepDetail",
      "export function setupStepProgress",
      "export function setupPreviousStep",
      "export function setupKeyProblem",
      "export function setupPasswordProblem",
      "export function setupTelegramProblem",
      "export function setupRoutingProblem",
      "export function setupProviderConfigBody",
      "export function setupModelConfigBody",
      "export function setupPasswordConfigBody",
      "export function setupKeyAddBody",
      "export function setupTelegramAccountBodies",
      "export function setupRoutingPlan",
    ]) {
      expect(setup).toContain(fn);
    }
    const cc = readFileSync("src/lib/configcenter.ts", "utf8");
    for (const fn of [
      "export type Field",
      "export type Section",
      "export interface QuickConfigAction",
      "export function reloadBoundariesFromSections",
      "export function summarizeReloadBoundaries",
      "export function configFilterSections",
      "export function configGroupSections",
      "export function buildQuickConfigActions",
      "export function configFieldManaged",
      "export function configFieldDirty",
      "export function configSaveBody",
      "export function configSaveToast",
      "export function agentConfigReaders",
      "export function agentConfigFormBody",
      "export function agentConfigDeleteAsk",
    ]) {
      expect(cc).toContain(fn);
    }
    const backup = readFileSync("src/lib/backup.ts", "utf8");
    for (const fn of [
      "export type BackupCheckpoint",
      "export function backupRestoredPath",
      "export function backupName",
      "export function backupBlocked",
      "export function backupAlreadyApplied",
      "export function backupRunQuery",
      "export function backupKinds",
      "export function backupFilter",
      "export function backupRestoreAsk",
      "export function backupRestoredToast",
    ]) {
      expect(backup).toContain(fn);
    }
  });

  it("has every V2 surface read its lib file and import no feature, legacy primitive or flat colour", () => {
    const specs: [string, string][] = [
      ["setup.tsx", "@/lib/setup"],
      ["configcenter.tsx", "@/lib/configcenter"],
      ["configcenter-field.tsx", "@/lib/configcenter"],
      ["configcenter-dialogs.tsx", "@/lib/configcenter"],
      ["backup.tsx", "@/lib/backup"],
      ["backup-dialogs.tsx", "@/lib/backup"],
    ];
    for (const [file, lib] of specs) {
      const src = readFileSync(`src/components/v2/admin/${file}`, "utf8");
      expect(src, `${file} reads the shared rules`).toContain(`from "${lib}"`);
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy button`).not.toContain("@/components/ui/button");
      expect(src, `${file} borrows no legacy page`).not.toContain("@/components/ui/page");
      expect(src, `${file} uses no legacy flat colour`).not.toMatch(
        /\b(bg|text|border)-(card|panel|foreground|muted|background)\b/,
      );
    }
    const setup = readFileSync("src/components/v2/admin/setup.tsx", "utf8");
    const cc = readFileSync("src/components/v2/admin/configcenter.tsx", "utf8");
    const backup = readFileSync("src/components/v2/admin/backup.tsx", "utf8");
    expect(setup).toMatch(/<Page[\s\S]{0,200}title="Setup"/);
    expect(cc).toMatch(/<Page[\s\S]{0,200}title="Config Center"/);
    expect(backup).toMatch(/<Page[\s\S]{0,200}title="Backups"/);
    expect(setup).toContain("setupProviderBadge");
    expect(setup).toContain("setupStepProgress(step)");
    expect(setup).toContain("setupRoutingPlan(");
    expect(setup).toContain("setupTelegramAccountBodies(");
    expect(setup).toContain("setupKeyProblem(");
    expect(setup).toContain("setupPasswordProblem(");
    expect(setup).toContain("setupTelegramProblem(");
    expect(cc).toContain("configFilterSections(");
    expect(cc).toContain("configGroupSections(");
    expect(cc).toContain("buildQuickConfigActions(");
    expect(cc).toContain("reloadBoundariesFromSections(");
    expect(cc).toContain("agentConfigDeleteAsk(");
    expect(backup).toContain("backupFilter(");
    expect(backup).toContain("backupKinds(");
    expect(backup).toContain("backupRunQuery(");
    expect(backup).toContain("backupRestoredToast(");
  });

  it("writes the Config Center field row and both dialogs once and both shells open them", () => {
    const field = readFileSync("src/components/v2/admin/configcenter-field.tsx", "utf8");
    expect(field).toContain("export function FieldRow");
    expect(field).toContain("function FieldEditDialog");
    expect(field).toContain('from "@/components/ui/v2/dialog"');
    expect(field).toContain('postJSON("/api/config/set", configSaveBody(');
    expect(field).toContain("configSaveToast(");
    expect(field).toContain("configClearedToast(");

    const dialogs = readFileSync("src/components/v2/admin/configcenter-dialogs.tsx", "utf8");
    expect(dialogs).toContain("export function QuickConfigDialog");
    expect(dialogs).toContain("export function AgentRuntimeKeyDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain('"/api/configcenter/set"');
    expect(dialogs).toContain("agentConfigFormBody(");
    expect(dialogs).toContain("agentConfigSaveReady(");


    const cc = readFileSync("src/components/v2/admin/configcenter.tsx", "utf8");
    expect(cc).toContain('from "./configcenter-field"');
    expect(cc).toContain('from "./configcenter-dialogs"');
    expect(cc).toContain("QuickConfigDialog");
    expect(cc).toContain("AgentRuntimeKeyDialog");
  });

  it("writes the restore dialog once and both shells open it", () => {
    const dialogs = readFileSync("src/components/v2/admin/backup-dialogs.tsx", "utf8");
    expect(dialogs).toContain("export function BackupRestoreDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain("backupRestoreAsk(");

    const surface = readFileSync("src/components/v2/admin/backup.tsx", "utf8");
    expect(surface).toContain('from "./backup-dialogs"');
    expect(surface).toContain("BackupRestoreDialog");
  });

  it("points the ratchets at the lib files and deletes the old setup lib", () => {
    expect(existsSync("src/features/setup/lib/setup.ts")).toBe(false);
    expect(existsSync("src/components/configcenter/types.ts")).toBe(false);

    const payload = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(payload).toContain('import type { Section } from "@/lib/configcenter"');
    expect(payload).toContain("// @pin lib/configcenter.ts:Section |");
    expect(payload).not.toContain("@own components/configcenter/page.tsx");
    expect(payload).not.toContain("@pin components/configcenter/page.tsx");

    const view = readFileSync("src/app/api/viewtypes.ratchet.test.ts", "utf8");
    expect(view).toContain('from "@/lib/setup"');
    expect(view).not.toContain("features/setup/lib/setup");
  });

  it("covers components/v2/admin/ in the ds.v2 MIGRATED list and pays the Config Center ledger entry", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).toContain('"components/v2/admin/"');
    expect(ds).not.toMatch(/^\s*"components\/configcenter\/page\.tsx":\s*\d/m);
  });
});
