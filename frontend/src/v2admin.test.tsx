// @vitest-environment jsdom
// The V2 Admin rows — Admin › Setup, Config Center and Backups (V2-3h): the
// three surfaces, the shared dialogs the legacy pages open too, and the rules
// moved up to `lib/{setup,configcenter,backup}.ts`.
//
// WHAT THIS FILE IS
//
// V2-3h is the last slice of the Admin section. It moves three surfaces
// (`components/v2/admin/setup.tsx`, `configcenter.tsx`, `backup.tsx`) onto the
// V2 layer, moves the Config Center field row and the three dialogs (quick
// config, agent runtime key, restore confirmation) out of the hand-rolled
// `ConfigModal` / `Confirm` panels into shared Radix dialogs that BOTH shells
// open, and moves the three pages' rules, view types and payload builders UP
// into `lib/setup.ts`, `lib/configcenter.ts` and `lib/backup.ts` (R2: the V2
// layer may not import a feature). This file pins:
//
//   - Setup: the six-step walk (access → provider → key → model → routing →
//     Telegram → done) with its exact payloads, the custom-password checks and
//     the Back path, the keyless/credentialed paths, the missing-key guard,
//     the provider search, the empty-catalog Sync, the routing modes (task
//     chips, default chain, simple), the fallback toggle, the overlay Skip and
//     the failure toasts;
//   - Config Center: the grouped sections, reload boundaries, quick deck and
//     empty search, the shared field row (edit save toast, secret presence,
//     explicit clear, read-only/pinned/locked rows), the quick-config dialog,
//     the agent runtime panel (summary, accordion, badges, table, masked
//     secret, access lines, delete confirm/cancel/error, refresh, add key),
//     the effective inventory accordion, and loading/error/refresh;
//   - Backups: the table and its states, the kind filter, the run filter and
//     refresh query, the restore dialog flow (cancel, confirm, busy, error),
//     and the already-restored guard;
//   - the shared dialogs written once: `BackupRestoreDialog`,
//     `QuickConfigDialog`, `AgentRuntimeKeyDialog` (incl. the rating that
//     survives a save and the error that keeps the form);
//   - the wiring: `App.tsx` renders all three under `?v2=1` (and SetupV2 as
//     the first-run overlay), the legacy pages read the same rules and open
//     the one dialog, the barrels and the ratchets point at the lib files,
//     `types.ts` and `features/setup/lib/setup.ts` are gone and the ds.v2
//     ledger entry is paid.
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
vi.mock("@/components/ui/feedback", () => {
  const ui = {
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  };
  return { useUI: () => ui };
});

import { SetupV2 } from "@/components/v2/admin/setup";
import { ConfigCenterV2 } from "@/components/v2/admin/configcenter";
import { BackupsV2 } from "@/components/v2/admin/backup";
import { BackupRestoreDialog } from "@/components/v2/admin/backup-dialogs";
import {
  AgentRuntimeKeyDialog,
  QuickConfigDialog,
} from "@/components/v2/admin/configcenter-dialogs";
import {
  CONFIG_AGENT_DIALOG_TITLE,
  CONFIG_AGENT_EMPTY,
  CONFIG_AGENT_LOADING,
  CONFIG_AGENT_MASKED,
  CONFIG_AGENT_PANEL_TITLE,
  CONFIG_BOUNDARIES_TITLE,
  CONFIG_EFFECTIVE_SUMMARY,
  CONFIG_EMPTY_TITLE,
  CONFIG_SEARCH_LABEL,
  agentConfigDeleteAsk,
  buildQuickConfigActions,
  configEmptyHint,
  type AgentConfigEntry,
  type Field,
  type Section,
  type ValueEntry,
} from "@/lib/configcenter";
import {
  BACKUP_ALREADY_RESTORED_TITLE,
  BACKUP_EMPTY_HINT,
  BACKUP_EMPTY_TITLE,
  BACKUP_IRREVERSIBLE,
  BACKUP_LIST_LABEL,
  BACKUP_RESTORE_TITLE,
  BACKUP_RESTORED_BADGE,
  BACKUP_RESTORING,
  backupRestoreAsk,
  backupRestoredToast,
  type BackupCheckpoint,
} from "@/lib/backup";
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
      models: [model({ id: "MiniMax-M2" }), model({ id: "MiniMax-M2-Light" })],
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

async function keepDefaultPassword() {
  await waitFor(() => expect(screen.getByText("Console access")).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Keep default password" }));
  await waitFor(() => expect(screen.getByText("Choose a provider")).toBeTruthy());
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
  await waitFor(() => expect(screen.getByText("Fallbacks and routing")).toBeTruthy());
  // Wait for the routing/chains reads to settle so the chip list is final.
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Route plan through setup chain" })).toBeNull(),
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
    await waitFor(() => expect(screen.getByText("Fallbacks and routing")).toBeTruthy());
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Route plan through setup chain" })).toBeNull(),
    );
    expect(screen.getByText("2 models in ladder")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save routing" }));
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
    await waitFor(() => expect(screen.getByText("Telegram operator channel")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Telegram chat id"), { target: { value: "12345" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Telegram" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Telegram bot token and chat id are both required",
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
    await waitFor(() => expect(screen.getByText("You're ready")).toBeTruthy());
    expect(screen.getByText(new RegExp(SETUP_KEY_SAVED_READY_TEXT))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start chatting" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("checks the custom password pair and lets Back return to the catalog step", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    render(<SetupV2 />);
    await waitFor(() => expect(screen.getByText("Console access")).toBeTruthy());

    // Empty password → toast, no write.
    fireEvent.click(screen.getByRole("button", { name: "Set console password" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("type a password first (or Skip)", "error"));
    expect(postJSON).not.toHaveBeenCalledWith("/api/config/set", expect.anything());

    // Mismatched pair → toast, no write.
    fireEvent.change(screen.getByLabelText("Console password"), { target: { value: "hunter2" } });
    fireEvent.change(screen.getByLabelText("Repeat console password"), {
      target: { value: "hunter3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Set console password" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("passwords don't match", "error"));
    expect(postJSON).not.toHaveBeenCalledWith("/api/config/set", expect.anything());

    // Matching pair trims and posts the password, then the provider step opens.
    fireEvent.change(screen.getByLabelText("Repeat console password"), {
      target: { value: "hunter2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Set console password" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_WEB_PASSWORD",
        value: "hunter2",
      }),
    );
    await waitFor(() => expect(screen.getByText("Choose a provider")).toBeTruthy());

    // Back walks one step back: provider → access → catalog.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByText("Console access")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByText("Model catalog")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Sync catalog" })).toBeTruthy();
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
    expect(screen.getByText("local")).toBeTruthy();
    expect(screen.getByText("ollama-local is keyless (local) — nothing to paste.")).toBeTruthy();
    expect(screen.queryByLabelText("API key")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Use ollama-local" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Use model llama3.2" })).toBeTruthy());
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
      name: "AGEZT_PROVIDER",
      value: "ollama-local",
    });
    expect(postJSON.mock.calls.some(([p]) => p === "/api/provider/keys/add")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Use model llama3.2" }));
    await waitFor(() => expect(screen.getByText("Fallbacks and routing")).toBeTruthy());

    // Simple mode writes no chain and no routing.
    fireEvent.click(screen.getByRole("button", { name: /Simple/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue without routing" }));
    await waitFor(() => expect(screen.getByText("Telegram operator channel")).toBeTruthy());
    expect(postJSON.mock.calls.some(([p]) => p === "/api/chains/set")).toBe(false);
    expect(postJSON.mock.calls.some(([p]) => p === "/api/routing/set")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Skip Telegram" }));
    await waitFor(() => expect(screen.getByText("You're ready")).toBeTruthy());
    expect(screen.getByText(new RegExp(SETUP_KEYLESS_READY_TEXT))).toBeTruthy();
    expect(screen.queryByText(new RegExp(SETUP_KEY_SAVED_READY_TEXT))).toBeNull();

    // "Add another provider" returns to the provider step.
    fireEvent.click(screen.getByRole("button", { name: "Add another provider" }));
    await waitFor(() => expect(screen.getByText("Choose a provider")).toBeTruthy());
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

    expect(screen.getByText("keyed")).toBeTruthy();
    expect(screen.getByText("A stored credential is already active for minimax.")).toBeTruthy();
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
    await waitFor(() => expect(screen.getByText("Fallbacks and routing")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Simple/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue without routing" }));
    await waitFor(() => expect(screen.getByText("Telegram operator channel")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Skip Telegram" }));

    await waitFor(() => expect(screen.getByText("You're ready")).toBeTruthy());
    expect(screen.getByText(new RegExp(SETUP_STORED_READY_TEXT))).toBeTruthy();
  });

  it("blocks Use when the key-backed provider has no pasted key", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    render(<SetupV2 />);
    await keepDefaultPassword();
    fireEvent.click(screen.getByRole("button", { name: "Use minimax" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("paste the API key first", "error"));
    expect(postJSON.mock.calls.some(([p]) => p === "/api/provider/keys/add")).toBe(false);
    expect(screen.queryByRole("button", { name: "Use model MiniMax-M2" })).toBeNull();
  });

  it("filters the provider list by the search box", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    render(<SetupV2 />);
    await keepDefaultPassword();
    expect(screen.getByRole("button", { name: "Pick minimax" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search providers"), { target: { value: "zzz" } });
    await waitFor(() => expect(screen.getByText("No providers match this search.")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Pick minimax" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Use minimax" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Search providers"), { target: { value: "" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Pick minimax" })).toBeTruthy());
    expect(screen.getByRole("button", { name: "Use minimax" })).toBeTruthy();
  });

  it("offers Sync when the catalog is empty and advances to access afterwards", async () => {
    getJSON
      .mockResolvedValueOnce({ providers: [], provider_count: 0 })
      .mockImplementation((path: string) => setupGet(path));
    render(<SetupV2 />);
    await waitFor(() => expect(screen.getByText("Model catalog")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Sync catalog" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/catalog/sync", {}));
    await waitFor(() => expect(screen.getByText("Console access")).toBeTruthy());
  });

  it("offers Skip in overlay mode", async () => {
    getJSON.mockImplementation((path: string) => setupGet(path));
    const onSkip = vi.fn();
    render(<SetupV2 overlay onSkip={onSkip} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Skip setup" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Skip setup" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("toasts the daemon message when the catalog read fails", async () => {
    getJSON.mockRejectedValue(new Error("catalog down"));
    render(<SetupV2 />);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("catalog down", "error"));
    expect(screen.getByText("Model catalog")).toBeTruthy();
  });
});

describe("SetupV2 — routing details", () => {
  it("toggles a task chip, toggles a fallback, and saves the remaining task and ladder", async () => {
    await walkToRouting();

    // Both chips start pressed from the daemon's task list.
    const chat = screen.getByRole("button", { name: "Route chat through setup chain" });
    const code = screen.getByRole("button", { name: "Route code through setup chain" });
    expect(chat.getAttribute("aria-pressed")).toBe("true");
    expect(code.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chat);
    expect(
      screen
        .getByRole("button", { name: "Route chat through setup chain" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    // Toggle it back on (the add branch), then off again for the save below.
    fireEvent.click(screen.getByRole("button", { name: "Route chat through setup chain" }));
    expect(
      screen
        .getByRole("button", { name: "Route chat through setup chain" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Route chat through setup chain" }));
    expect(
      screen
        .getByRole("button", { name: "Route chat through setup chain" })
        .getAttribute("aria-pressed"),
    ).toBe("false");

    // The suggested fallback is on by default; remove it.
    fireEvent.click(screen.getByRole("button", { name: "Remove fallback MiniMax-M2-Light" }));
    expect(screen.getByRole("button", { name: "Add fallback MiniMax-M2-Light" })).toBeTruthy();
    expect(screen.getByText("1 model in ladder")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save routing" }));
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
    fireEvent.click(screen.getByRole("button", { name: /Default chain/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save routing" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/chains/set", {
        chains: { main: ["old"], "main-2": ["MiniMax-M2", "MiniMax-M2-Light"] },
        default: "main-2",
      }),
    );
    expect(postJSON.mock.calls.some(([p]) => p === "/api/routing/set")).toBe(false);
    await waitFor(() => expect(screen.getByText("Telegram operator channel")).toBeTruthy());
  });

  it("stays on routing and toasts when the chain write fails", async () => {
    postJSON.mockImplementation((path: string) =>
      path === "/api/chains/set"
        ? Promise.reject(new Error("chain boom"))
        : Promise.resolve({}),
    );
    await walkToRouting();
    fireEvent.click(screen.getByRole("button", { name: "Save routing" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("chain boom", "error"));
    expect(screen.queryByText("Telegram operator channel")).toBeNull();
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

function sectionCard(name: string): HTMLElement {
  return screen.getByLabelText(`Config section: ${name}`);
}

async function renderConfigCenter(over: Parameters<typeof ccGet>[1] = {}) {
  getJSON.mockImplementation((path: string) => ccGet(path, over));
  render(<ConfigCenterV2 />);
  await waitFor(() => expect(sectionCard("Provider & Model")).toBeTruthy());
  return { dialog: () => screen.getByRole("dialog") };
}

describe("ConfigCenterV2 — the page and its sections", () => {
  it("renders the grouped sections, reload boundaries, quick deck and provenance", async () => {
    await renderConfigCenter();

    expect(screen.getByRole("heading", { level: 1, name: "Config Center" })).toBeTruthy();
    // Reload boundaries fold from the sections when the schema sends none.
    expect(screen.getByText(CONFIG_BOUNDARIES_TITLE)).toBeTruthy();
    expect(screen.getByText("2 live")).toBeTruthy();
    expect(screen.getByText("3 restart")).toBeTruthy();
    expect(screen.getByText("2 configured")).toBeTruthy();
    expect(screen.getByTitle("AGEZT_MODEL, AGEZT_PROVIDER")).toBeTruthy();
    expect(
      screen.getByTitle("AGEZT_TELEGRAM_CHAT_ID, AGEZT_TELEGRAM_TOKEN, AGEZT_X_WEATHER_UNITS"),
    ).toBeTruthy();

    // Category headings and the section cards underneath them.
    expect(screen.getByRole("heading", { level: 3, name: "Core" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Channels" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Skills & Plugins" })).toBeTruthy();
    expect(sectionCard("Telegram")).toBeTruthy();
    expect(sectionCard("Weather Skill")).toBeTruthy();
    expect(screen.getByText("Registered by weather-skill")).toBeTruthy();
    // The non-secret value is visible as compact state, not an input.
    expect(screen.getByText("deepseek-chat")).toBeTruthy();
    expect(screen.queryByDisplayValue("deepseek-chat")).toBeNull();

    // The quick deck carries one card per populated area with its counters;
    // the areas with no fields in this schema drop out.
    const deck = screen.getByRole("button", { name: /Brain route/ });
    expect(within(deck).getByText("1/2")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Telegram ops/ })).toBeTruthy();
    const ext = screen.getByRole("button", { name: /Extensions/ });
    expect(within(ext).getByText("0/1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Console access/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Fallbacks/ })).toBeNull();

    // The sticky nav lists every visible section and its button jumps to it.
    const nav = screen.getByRole("navigation", { name: "Config sections" });
    const navWeather = within(nav).getByRole("button", { name: "Weather Skill" });
    fireEvent.click(navWeather);
    expect(sectionCard("Weather Skill").id).toBe("cfg-section-weather-skill");
  });

  it("filters the fields by the search box and shows the empty state", async () => {
    await renderConfigCenter();
    fireEvent.change(screen.getByLabelText(CONFIG_SEARCH_LABEL), { target: { value: "weather" } });
    await waitFor(() => expect(screen.queryByLabelText("Config section: Telegram")).toBeNull());
    expect(sectionCard("Weather Skill")).toBeTruthy();
    expect(screen.queryByLabelText("Config section: Provider & Model")).toBeNull();

    fireEvent.change(screen.getByLabelText(CONFIG_SEARCH_LABEL), {
      target: { value: "zzz-nomatch" },
    });
    await waitFor(() => expect(screen.getByText(CONFIG_EMPTY_TITLE)).toBeTruthy());
    expect(screen.getByText(configEmptyHint("zzz-nomatch"))).toBeTruthy();

    fireEvent.change(screen.getByLabelText(CONFIG_SEARCH_LABEL), { target: { value: "" } });
    await waitFor(() => expect(sectionCard("Telegram")).toBeTruthy());
  });

  it("shows Loading while the schema is pending and an ErrorState with a retry when it fails", async () => {
    let resolveSchema!: (v: unknown) => void;
    const schemaPromise = new Promise<unknown>((r) => {
      resolveSchema = r;
    });
    getJSON.mockImplementation((path: string) =>
      path === "/api/config/schema" ? schemaPromise : ccGet(path),
    );
    render(<ConfigCenterV2 />);
    expect(await screen.findByText("Loading Config Center…")).toBeTruthy();
    resolveSchema(CC_SCHEMA);
    await waitFor(() => expect(sectionCard("Provider & Model")).toBeTruthy());
    expect(screen.queryByText("Loading Config Center…")).toBeNull();
    cleanup();

    // Now the schema rejects: the error state names it and the retry re-reads.
    getJSON.mockReset();
    let fail = true;
    getJSON.mockImplementation((path: string) =>
      path === "/api/config/schema" && fail
        ? Promise.reject(new Error("schema down"))
        : ccGet(path),
    );
    render(<ConfigCenterV2 />);
    expect(await screen.findByText("schema down")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeTruthy();

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(sectionCard("Provider & Model")).toBeTruthy());
    expect(screen.queryByText("schema down")).toBeNull();
    expect(
      getJSON.mock.calls.filter(([p]) => p === "/api/config/schema").length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("refreshes the schema and values on Refresh", async () => {
    await renderConfigCenter();
    const before = getJSON.mock.calls.filter(([p]) => p === "/api/config/schema").length;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() =>
      expect(
        getJSON.mock.calls.filter(([p]) => p === "/api/config/schema").length,
      ).toBeGreaterThan(before),
    );
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });
});

describe("ConfigCenterV2 — the shared field row", () => {
  it("edits a non-secret field in the shared dialog and reports applied live", async () => {
    await renderConfigCenter();
    postJSON.mockResolvedValueOnce({ env: "AGEZT_MODEL", saved: true, applied: "live" });
    const valuesBefore = getJSON.mock.calls.filter(([p]) => p === "/api/config/values").length;

    fireEvent.click(screen.getByRole("button", { name: "Edit Model" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Model" })).toBeTruthy();
    expect(within(dialog).getByText("AGEZT_MODEL")).toBeTruthy();
    const input = within(dialog).getByDisplayValue("deepseek-chat") as HTMLInputElement;

    // The Save button stays disabled until the draft is dirty.
    const save = within(dialog).getByTitle("Save") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "deepseek-reasoner" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_MODEL",
        value: "deepseek-reasoner",
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Model applied live", "success"),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // onSaved re-reads the values after the write.
    expect(
      getJSON.mock.calls.filter(([p]) => p === "/api/config/values").length,
    ).toBeGreaterThan(valuesBefore);
  });

  it("cancels the edit dialog without posting", async () => {
    await renderConfigCenter();
    fireEvent.click(screen.getByRole("button", { name: "Edit Model" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByDisplayValue("deepseek-chat"), {
      target: { value: "changed" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("never shows a secret value and clears it with an explicit empty write", async () => {
    await renderConfigCenter();
    // The row itself renders no password input.
    expect(document.querySelector('input[type="password"]')).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Edit Bot token" }));
    const dialog = await screen.findByRole("dialog");
    const pw = document.querySelector('input[type="password"]') as HTMLInputElement;
    expect(pw).toBeTruthy();
    expect(pw.value).toBe("");
    expect(within(dialog).getByText(/set — type a new value to replace/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    postJSON.mockResolvedValueOnce({
      env: "AGEZT_TELEGRAM_TOKEN",
      saved: true,
      applied: "restart",
    });
    fireEvent.click(screen.getByRole("button", { name: "Clear Bot token" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_TELEGRAM_TOKEN",
        value: "",
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Bot token cleared", "success"));
  });

  it("renders read-only and env-pinned fields non-editable and locked secrets without Clear", async () => {
    getJSON.mockImplementation((path: string) =>
      ccGet(path, {
        schema: {
          sections: [
            {
              id: "sys",
              name: "System Managed",
              source: "sys",
              fields: [
                fieldRow("AGEZT_X_RO", "Read only", "restart", { read_only: true }),
                fieldRow("AGEZT_X_PINNED", "Pinned", "live"),
                fieldRow("AGEZT_X_LOCKED", "Locked secret", "restart", {
                  type: "password",
                  secret: true,
                  locked: true,
                }),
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
      }),
    );
    render(<ConfigCenterV2 />);
    await waitFor(() => expect(sectionCard("System Managed")).toBeTruthy());

    // Read-only: the value is displayed as managed text and there is no editor.
    // The chip, the badge and the status line all say read-only.
    const sys = sectionCard("System Managed");
    expect(within(sys).getAllByText("read-only")).toHaveLength(3);
    expect(screen.getByText("system-value")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit Read only" })).toBeNull();
    expect(screen.queryByDisplayValue("system-value")).toBeNull();

    // Env-pinned: the external chip and the value, still no editor.
    expect(within(sys).getAllByText("external")).toHaveLength(3);
    expect(screen.getByText("gpt-4o")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit Pinned" })).toBeNull();
    expect(screen.queryByDisplayValue("gpt-4o")).toBeNull();

    // Locked secret: the locked chip, an Edit button, and no Clear button.
    expect(screen.getByText("locked")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit Locked secret" })).toBeTruthy();
    expect(screen.queryByTitle("Clear (remove from vault)")).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear Locked secret" })).toBeNull();
  });
});

describe("ConfigCenterV2 — the quick config dialog", () => {
  it("opens from a deck card, renders its rows, saves through the shared row and closes", async () => {
    await renderConfigCenter();
    fireEvent.click(screen.getByRole("button", { name: /Brain route/ }));
    const quick = await screen.findByRole("dialog");
    expect(within(quick).getByRole("heading", { name: "Brain route" })).toBeTruthy();
    expect(within(quick).getByText("Provider, default model, fallback chain")).toBeTruthy();
    expect(within(quick).getByText("PROVIDER")).toBeTruthy();
    expect(within(quick).getByText("MODEL")).toBeTruthy();
    expect(within(quick).getByText("deepseek-chat")).toBeTruthy();

    // Saving from inside the quick dialog re-reads the values and toasts.
    postJSON.mockResolvedValueOnce({ env: "AGEZT_MODEL", saved: true, applied: "live" });
    fireEvent.click(within(quick).getByRole("button", { name: "Edit Model" }));
    await waitFor(() => expect(screen.getByDisplayValue("deepseek-chat")).toBeTruthy());
    const input = screen.getByDisplayValue("deepseek-chat") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "deepseek-reasoner" } });
    fireEvent.click(screen.getByTitle("Save"));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_MODEL",
        value: "deepseek-reasoner",
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Model applied live", "success"));
    await waitFor(() => expect(screen.queryByTitle("Save")).toBeNull());

    // The footer Close closes the quick dialog itself.
    const closes = within(quick).getAllByRole("button", { name: "Close" });
    const footerClose = closes.find((b) => b.textContent === "Close")!;
    fireEvent.click(footerClose);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes the quick dialog on Escape", async () => {
    await renderConfigCenter();
    fireEvent.click(screen.getByRole("button", { name: /Brain route/ }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("ConfigCenterV2 — the agent runtime config panel", () => {
  const ENTRIES: AgentConfigEntry[] = [
    {
      key: "shared/provider-token",
      value: "tok-123",
      rating: "secret",
      allowed_agents: ["ops"],
    },
    {
      key: "agent/planner/runtime",
      value: "mode=plan",
      rating: "restricted",
      description: "plans",
    },
  ];

  it("shows the summary in the trigger, folds its content, and renders the table", async () => {
    await renderConfigCenter({ entries: ENTRIES });
    expect(await screen.findByText("2 runtime keys · 1 secret")).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 3, name: CONFIG_AGENT_PANEL_TITLE }),
    ).toBeTruthy();

    // The accordion starts closed: the table is not mounted until expanded.
    expect(screen.queryByText("shared/provider-token")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Agent Runtime Config/ }));

    const table = await screen.findByRole("table", { name: "Agent runtime config" });
    expect(screen.getByText("2 total")).toBeTruthy();
    expect(screen.getByText("1 identity-bound")).toBeTruthy();
    expect(screen.getByText("1 shared")).toBeTruthy();
    expect(screen.getByText("1 restricted")).toBeTruthy();
    expect(screen.getByText("1 secret")).toBeTruthy();

    const rows = within(table).getAllByRole("row");
    // header + two entries
    expect(rows).toHaveLength(3);
    expect(within(table).getByText("shared/provider-token")).toBeTruthy();
    expect(within(table).getByText("agent/planner/runtime")).toBeTruthy();
    // A secret value is masked; the other value is shown.
    expect(within(table).getByText(CONFIG_AGENT_MASKED)).toBeTruthy();
    expect(within(table).queryByText("tok-123")).toBeNull();
    expect(within(table).getByText("mode=plan")).toBeTruthy();
    // Scope and description line.
    expect(within(table).getByText("identity-bound")).toBeTruthy();
    expect(within(table).getByText("agent namespace · plans")).toBeTruthy();
    // Access lines: allow list vs all-eligible.
    expect(within(table).getByText("allow: ops")).toBeTruthy();
    expect(within(table).getByText("all eligible agents")).toBeTruthy();
    expect(
      within(table).getByRole("button", { name: "Delete agent config shared/provider-token" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh agent config" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add runtime key/ })).toBeTruthy();
  });

  it("asks before deleting, honours cancel, deletes on confirm and toasts a failure", async () => {
    await renderConfigCenter({ entries: ENTRIES });
    expect(await screen.findByText("2 runtime keys · 1 secret")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Agent Runtime Config/ }));
    await screen.findByRole("table", { name: "Agent runtime config" });

    // Cancel: confirm resolves false, no delete is posted.
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(
      screen.getByRole("button", { name: "Delete agent config shared/provider-token" }),
    );
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toEqual(agentConfigDeleteAsk(ENTRIES[0]));
    expect(postJSON).not.toHaveBeenCalledWith("/api/configcenter/delete", expect.anything());

    // Confirm: deletes, reloads the list and toasts.
    confirm.mockResolvedValueOnce(true);
    const listBefore = getJSON.mock.calls.filter(([p]) => p === "/api/configcenter/list").length;
    fireEvent.click(
      screen.getByRole("button", { name: "Delete agent config shared/provider-token" }),
    );
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/configcenter/delete", {
        key: "shared/provider-token",
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Agent config deleted", "success"));
    expect(
      getJSON.mock.calls.filter(([p]) => p === "/api/configcenter/list").length,
    ).toBeGreaterThan(listBefore);

    // A failed delete toasts the daemon's message.
    confirm.mockResolvedValueOnce(true);
    postJSON.mockImplementation((path: string) =>
      path === "/api/configcenter/delete"
        ? Promise.reject(new Error("delete boom"))
        : Promise.resolve({}),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Delete agent config agent/planner/runtime" }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("delete boom", "error"));
  });

  it("refreshes the agent list from the panel and adds a runtime key through the shared dialog", async () => {
    await renderConfigCenter({ entries: [] });
    expect(await screen.findByText("no runtime keys yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Agent Runtime Config/ }));
    expect(await screen.findByText(CONFIG_AGENT_EMPTY)).toBeTruthy();

    const listBefore = getJSON.mock.calls.filter(([p]) => p === "/api/configcenter/list").length;
    fireEvent.click(screen.getByRole("button", { name: "Refresh agent config" }));
    await waitFor(() =>
      expect(
        getJSON.mock.calls.filter(([p]) => p === "/api/configcenter/list").length,
      ).toBeGreaterThan(listBefore),
    );

    // Add: the shared dialog validates and posts the exact body.
    fireEvent.click(screen.getByRole("button", { name: /Add runtime key/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: CONFIG_AGENT_DIALOG_TITLE })).toBeTruthy();
    const save = within(dialog).getByRole("button", { name: "Save agent config" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText("Agent config key"), {
      target: { value: "agent/planner/runtime" },
    });
    fireEvent.change(within(dialog).getByLabelText("Agent config value"), {
      target: { value: "mode=plan" },
    });
    expect(save.disabled).toBe(false);
    const rating = within(dialog).getByRole("group", { name: "Agent config rating" });
    fireEvent.click(within(rating).getByRole("button", { name: "restricted" }));
    fireEvent.change(within(dialog).getByLabelText("Allowed agents"), {
      target: { value: "planner, ops" },
    });
    fireEvent.change(within(dialog).getByLabelText("Denied agents"), {
      target: { value: "blocked" },
    });
    fireEvent.change(within(dialog).getByLabelText("Agent config description"), {
      target: { value: "plans" },
    });
    fireEvent.click(save);

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/configcenter/set", {
        key: "agent/planner/runtime",
        value: "mode=plan",
        rating: "restricted",
        description: "plans",
        allowed_agents: ["planner", "ops"],
        excluded_agents: ["blocked"],
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Agent config saved", "success"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      getJSON.mock.calls.filter(([p]) => p === "/api/configcenter/list").length,
    ).toBeGreaterThan(listBefore + 1);
  });

  it("shows loading while the list is pending and the failure toast with the empty sentence", async () => {
    let resolveList!: (v: unknown) => void;
    const pending = new Promise<unknown>((r) => {
      resolveList = r;
    });
    getJSON.mockImplementation((path: string) =>
      path === "/api/configcenter/list" ? pending : ccGet(path),
    );
    render(<ConfigCenterV2 />);
    expect(await screen.findByText("loading…")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Agent Runtime Config/ }));
    expect(await screen.findByText(CONFIG_AGENT_LOADING)).toBeTruthy();
    resolveList({ entries: [] });
    await waitFor(() => expect(screen.getByText("no runtime keys yet")).toBeTruthy());
    expect(screen.getByText(CONFIG_AGENT_EMPTY)).toBeTruthy();
    cleanup();

    getJSON.mockReset();
    getJSON.mockImplementation((path: string) =>
      path === "/api/configcenter/list"
        ? Promise.reject(new Error("nope"))
        : ccGet(path),
    );
    render(<ConfigCenterV2 />);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Agent config load failed: nope", "error"),
    );
    expect(await screen.findByText("no runtime keys yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Agent Runtime Config/ }));
    await waitFor(() => expect(screen.getByText(CONFIG_AGENT_EMPTY)).toBeTruthy());
  });
});

describe("ConfigCenterV2 — the effective configuration fold", () => {
  it("mounts the inventory when the accordion opens", async () => {
    await renderConfigCenter();
    expect(getJSON.mock.calls.some(([p]) => p === "/api/config")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Effective configuration/ }));
    await waitFor(() =>
      expect(getJSON.mock.calls.some(([p]) => p === "/api/config")).toBe(true),
    );
  });
});

// ══════════════════════════════════ Backups ═════════════════════════════════

function checkpoint(over: Partial<BackupCheckpoint> = {}): BackupCheckpoint {
  return {
    id: "rb-abc123",
    kind: "config.setting",
    action: "config.set",
    run_id: "run-1",
    subject_id: "settings",
    subject_name: "agentzt/config.yaml",
    before_status: "paused",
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
      run_id: "run-2",
      subject_id: "skill-1",
      subject_name: "ops",
      before_status: undefined,
      created_ms: Date.now() - 120_000,
      applied_ms: Date.now() - 60_000,
    }),
  ],
  count: 2,
};

function backupsGet(rows: unknown = BACKUP_ROWS) {
  return (path: string) =>
    path === "/api/rollback/checkpoints"
      ? Promise.resolve(rows)
      : Promise.reject(new Error("unexpected " + path));
}

async function renderBackups(rows: unknown = BACKUP_ROWS) {
  getJSON.mockImplementation(backupsGet(rows));
  render(<BackupsV2 />);
  await waitFor(() => expect(screen.getByRole("table", { name: BACKUP_LIST_LABEL })).toBeTruthy());
  return { table: screen.getByRole("table", { name: BACKUP_LIST_LABEL }) };
}

describe("BackupsV2 — the table and its states", () => {
  it("renders the checkpoints with their derivations and the already-restored guard", async () => {
    const { table } = await renderBackups();

    expect(screen.getByRole("heading", { level: 1, name: "Backups" })).toBeTruthy();
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(table).getByText("rb-abc123")).toBeTruthy();
    expect(within(table).getByText("rb-def456")).toBeTruthy();
    expect(within(table).getByText("run-1")).toBeTruthy();
    expect(within(table).getByText("run-2")).toBeTruthy();
    expect(within(table).getByText("config.setting")).toBeTruthy();
    expect(within(table).getByText("skill.status")).toBeTruthy();
    expect(within(table).getByText("agentzt/config.yaml")).toBeTruthy();
    expect(within(table).getByText("ops")).toBeTruthy();
    expect(within(table).getByText("paused")).toBeTruthy();
    expect(within(table).getByText(BACKUP_RESTORED_BADGE)).toBeTruthy();

    const first = within(table).getByRole("button", {
      name: "Restore checkpoint rb-abc123",
    }) as HTMLButtonElement;
    const second = within(table).getByRole("button", {
      name: "Restore checkpoint rb-def456",
    }) as HTMLButtonElement;
    expect(first.disabled).toBe(false);
    expect(second.disabled).toBe(true);
    expect(second.getAttribute("title")).toBe(BACKUP_ALREADY_RESTORED_TITLE);

    // The mount read carried no run query.
    expect(getJSON).toHaveBeenCalledWith("/api/rollback/checkpoints", undefined);
  });

  it("filters by kind with the shared Select and restores with All kinds", async () => {
    const { table } = await renderBackups();
    fireEvent.click(screen.getByRole("combobox", { name: "Kind" }));
    fireEvent.click(await screen.findByRole("option", { name: "skill.status" }));
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(2));
    expect(within(table).getByText("rb-def456")).toBeTruthy();
    expect(within(table).queryByText("rb-abc123")).toBeNull();

    fireEvent.click(screen.getByRole("combobox", { name: "Kind" }));
    fireEvent.click(await screen.findByRole("option", { name: "All kinds" }));
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(3));
    expect(within(table).getByText("rb-abc123")).toBeTruthy();
  });

  it("sends the trimmed run id on Refresh", async () => {
    await renderBackups();
    fireEvent.change(screen.getByLabelText(/Run ID/), { target: { value: "  run-1  " } });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/rollback/checkpoints", { run_id: "run-1" }),
    );
    // The button returns to its idle label once the read settles.
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy());
  });

  it("shows the empty state when the daemon keeps no checkpoints", async () => {
    getJSON.mockImplementation(backupsGet({ checkpoints: [], count: 0 }));
    render(<BackupsV2 />);
    await waitFor(() => expect(screen.getByText(BACKUP_EMPTY_TITLE)).toBeTruthy());
    expect(screen.getByText(BACKUP_EMPTY_HINT)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });

  it("walks the restore dialog: cancel, confirm, busy and refresh", async () => {
    await renderBackups();

    // Cancel leaves everything untouched.
    fireEvent.click(screen.getByRole("button", { name: "Restore checkpoint rb-abc123" }));
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: BACKUP_RESTORE_TITLE })).toBeTruthy();
    expect(
      within(dialog).getByText(new RegExp(BACKUP_IRREVERSIBLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();

    // Confirm: busy shows Restoring…, then the apply posts and the list reloads.
    let resolveApply!: (v: unknown) => void;
    postJSON.mockImplementationOnce(
      () =>
        new Promise<unknown>((r) => {
          resolveApply = r;
        }),
    );
    const readsBefore = getJSON.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Restore checkpoint rb-abc123" }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/rollback/apply", { id: "rb-abc123" }),
    );
    const busyBtn = within(dialog).getByRole("button", { name: new RegExp(BACKUP_RESTORING) }) as HTMLButtonElement;
    expect(busyBtn.disabled).toBe(true);
    expect((within(dialog).getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true);

    resolveApply({});
    await waitFor(() => expect(toast).toHaveBeenCalledWith(backupRestoredToast("rb-abc123"), "success"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getJSON.mock.calls.length).toBeGreaterThan(readsBefore);
  });

  it("keeps the dialog open and toasts when the restore fails", async () => {
    await renderBackups();
    postJSON.mockRejectedValueOnce(new Error("restore boom"));
    fireEvent.click(screen.getByRole("button", { name: "Restore checkpoint rb-abc123" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("restore boom", "error"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(
      (within(screen.getByRole("dialog")).getByRole("button", { name: "Restore" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("renders an ErrorState with a retry that re-reads", async () => {
    let fail = true;
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/rollback/checkpoints" && fail) {
        return Promise.reject(new Error("checkpoints down"));
      }
      return backupsGet()(path);
    });
    render(<BackupsV2 />);
    expect(await screen.findByText("checkpoints down")).toBeTruthy();
    const retry = screen.getByRole("button", { name: /Try again/ });

    fail = false;
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.getByRole("table", { name: BACKUP_LIST_LABEL })).toBeTruthy(),
    );
    expect(screen.queryByText("checkpoints down")).toBeNull();
    expect(screen.getByText("rb-abc123")).toBeTruthy();
  });

  it("shows the loading label on the first read", async () => {
    let resolveRows!: (v: unknown) => void;
    const pending = new Promise<unknown>((r) => {
      resolveRows = r;
    });
    getJSON.mockImplementation(() => pending);
    render(<BackupsV2 />);
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBeTruthy();
    expect(screen.getByText("Loading checkpoints…")).toBeTruthy();
    resolveRows(BACKUP_ROWS);
    await waitFor(() =>
      expect(screen.getByRole("table", { name: BACKUP_LIST_LABEL })).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });
});

// ═══════════════════════════ the shared dialogs ═════════════════════════════

describe("BackupRestoreDialog — written once, both shells", () => {
  it("names the restored file, the timestamp and the irreversibility, and fires its handlers", () => {
    const cp = checkpoint({ before: { abs_path: "/tmp/agentzt/config.yaml" } });
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<BackupRestoreDialog cp={cp} busy={false} onCancel={onCancel} onConfirm={onConfirm} />);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: BACKUP_RESTORE_TITLE })).toBeTruthy();
    expect(
      within(dialog).getByText(
        /^\/tmp\/agentzt\/config\.yaml will be restored to its state at .+\. This action can't be undone from this screen\.$/,
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    // The built dialog and the lib ask agree on every sentence.
    const ask = backupRestoreAsk(cp, "now");
    expect(ask.danger).toBe(true);
  });

  it("disables both actions while busy and ignores Escape while busy", () => {
    const cp = checkpoint();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const { rerender } = render(
      <BackupRestoreDialog cp={cp} busy onCancel={onCancel} onConfirm={onConfirm} />,
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: BACKUP_RESTORING })).toBeTruthy();
    expect(
      (within(dialog).getByRole("button", { name: BACKUP_RESTORING }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (within(dialog).getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();

    rerender(<BackupRestoreDialog cp={cp} busy={false} onCancel={onCancel} onConfirm={onConfirm} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("AgentRuntimeKeyDialog — written once, both shells", () => {
  it("saves the exact body, closes, resets the fields and keeps the rating", async () => {
    const onOpenChange = vi.fn();
    const onSaved = vi.fn().mockResolvedValue(undefined);
    render(
      <AgentRuntimeKeyDialog open onOpenChange={onOpenChange} onSaved={onSaved} toast={toast} />,
    );
    const dialog = screen.getByRole("dialog");
    const save = within(dialog).getByRole("button", {
      name: "Save agent config",
    }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    // Only one of key/value is not enough.
    fireEvent.change(within(dialog).getByLabelText("Agent config key"), {
      target: { value: "agent/planner/runtime" },
    });
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Agent config value"), {
      target: { value: "mode=plan" },
    });
    expect(save.disabled).toBe(false);

    const rating = within(dialog).getByRole("group", { name: "Agent config rating" });
    const buttons = within(rating).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["public", "internal", "restricted", "secret"]);
    expect(within(rating).getByRole("button", { name: "internal" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(within(rating).getByRole("button", { name: "restricted" }));
    expect(
      within(rating).getByRole("button", { name: "restricted" }).getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.change(within(dialog).getByLabelText("Allowed agents"), {
      target: { value: "planner, ops" },
    });
    fireEvent.change(within(dialog).getByLabelText("Denied agents"), {
      target: { value: "blocked" },
    });
    fireEvent.change(within(dialog).getByLabelText("Agent config description"), {
      target: { value: "plans" },
    });
    fireEvent.click(save);

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/configcenter/set", {
        key: "agent/planner/runtime",
        value: "mode=plan",
        rating: "restricted",
        description: "plans",
        allowed_agents: ["planner", "ops"],
        excluded_agents: ["blocked"],
      }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(toast).toHaveBeenCalledWith("Agent config saved", "success");

    // Everything except the rating resets; the rating survives the save.
    await waitFor(() =>
      expect((within(dialog).getByLabelText("Agent config key") as HTMLInputElement).value).toBe(""),
    );
    expect((within(dialog).getByLabelText("Agent config value") as HTMLInputElement).value).toBe("");
    expect((within(dialog).getByLabelText("Allowed agents") as HTMLInputElement).value).toBe("");
    expect((within(dialog).getByLabelText("Denied agents") as HTMLInputElement).value).toBe("");
    expect(
      (within(dialog).getByLabelText("Agent config description") as HTMLInputElement).value,
    ).toBe("");
    expect(
      within(dialog).getByRole("button", { name: "restricted" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("toasts the failure and keeps the form open", async () => {
    const onOpenChange = vi.fn();
    const onSaved = vi.fn().mockResolvedValue(undefined);
    postJSON.mockRejectedValueOnce(new Error("store locked"));
    render(
      <AgentRuntimeKeyDialog open onOpenChange={onOpenChange} onSaved={onSaved} toast={toast} />,
    );
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Agent config key"), {
      target: { value: "agent/ops/runtime" },
    });
    fireEvent.change(within(dialog).getByLabelText("Agent config value"), {
      target: { value: "v" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save agent config" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("store locked", "error"));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect((within(dialog).getByLabelText("Agent config key") as HTMLInputElement).value).toBe(
      "agent/ops/runtime",
    );
  });

  it("closes on Cancel without touching the store", () => {
    const onOpenChange = vi.fn();
    render(
      <AgentRuntimeKeyDialog
        open
        onOpenChange={onOpenChange}
        onSaved={vi.fn()}
        toast={toast}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(postJSON).not.toHaveBeenCalled();
  });
});

describe("QuickConfigDialog — written once, both shells", () => {
  const values: Record<string, ValueEntry> = {
    AGEZT_PROVIDER: { env: "AGEZT_PROVIDER", secret: false, env_pinned: false, set: false, value: "" },
    AGEZT_MODEL: { env: "AGEZT_MODEL", secret: false, env_pinned: false, set: true, value: "deepseek-chat" },
  };

  it("renders the action's rows and closes from the footer or Escape", () => {
    const action = buildQuickConfigActions(CC_SCHEMA.sections, values).find(
      (a) => a.id === "provider",
    )!;
    const onSaved = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <QuickConfigDialog
        action={action}
        values={values}
        onSaved={onSaved}
        toast={toast}
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Brain route" })).toBeTruthy();
    expect(within(dialog).getByText("Provider, default model, fallback chain")).toBeTruthy();
    expect(within(dialog).getByText("PROVIDER")).toBeTruthy();
    expect(within(dialog).getByText("MODEL")).toBeTruthy();
    expect(within(dialog).getByText("deepseek-chat")).toBeTruthy();
    expect(within(dialog).getByText("not set")).toBeTruthy();

    const closes = within(dialog).getAllByRole("button", { name: "Close" });
    fireEvent.click(closes.find((b) => b.textContent === "Close")!);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

// ═════════════════════ the wiring and the one copy ══════════════════════════

describe("V2-3h — the wiring and the one copy of the rules", () => {
  it("wires SetupV2, ConfigCenterV2 and BackupsV2 into the App's V2 dispatch and the overlay", () => {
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
    expect(app).toMatch(/v2 && active === "setup" \? \(\s*<SetupV2 \/>\s*\) :/);
    expect(app).toMatch(/v2 && active === "configcenter" \? \(\s*<ConfigCenterV2 \/>\s*\) :/);
    expect(app).toMatch(/v2 && active === "backup" \? \(\s*<BackupsV2 \/>\s*\) :/);
    expect(app).toContain("v2AdminView ?");
    expect(app).toMatch(/\{v2 \? \(\s*<SetupV2\s+overlay/);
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
      "export function configFieldStatusText",
      "export function configSaveBody",
      "export function configSaveToast",
      "export function agentConfigScopeLabel",
      "export function summarizeAgentConfigEntries",
      "export function agentConfigRuntimeSummary",
      "export function agentConfigFormBody",
      "export function agentConfigDeleteAsk",
      "export function agentConfigAccessLines",
    ]) {
      expect(cc).toContain(fn);
    }
    const backup = readFileSync("src/lib/backup.ts", "utf8");
    for (const fn of [
      "export type BackupCheckpoint",
      "export function backupRestoredPath",
      "export function backupSubjectLabel",
      "export function backupAlreadyApplied",
      "export function backupRunQuery",
      "export function backupKinds",
      "export function backupFilter",
      "export function backupRestoreTarget",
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
    expect(cc).toContain("agentConfigRuntimeSummary(");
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

    const page = readFileSync("src/components/configcenter/page.tsx", "utf8");
    expect(page).toContain('from "@/components/v2/admin/configcenter-field"');
    expect(page).toContain("FieldRow");
    expect(page).toContain('from "@/components/v2/admin/configcenter-dialogs"');
    expect(page).toContain("QuickConfigDialog");
    expect(page).toContain("AgentRuntimeKeyDialog");
    expect(page).toContain('from "@/lib/configcenter"');
    expect(page).toContain("export type { Section };");
    expect(page).not.toContain("ConfigModal");
    expect(page).not.toContain('role="dialog"');
    expect(page).not.toContain('from "./types"');
    expect(page).not.toContain("AgentConfigRatingPicker");
    expect(page).not.toContain("splitCSV");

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
    expect(dialogs).toContain("BACKUP_RESTORING");

    const surface = readFileSync("src/components/v2/admin/backup.tsx", "utf8");
    expect(surface).toContain('from "./backup-dialogs"');
    expect(surface).toContain("BackupRestoreDialog");

    const legacy = readFileSync("src/features/admin/components/Backups.tsx", "utf8");
    expect(legacy).toContain('from "@/components/v2/admin/backup-dialogs"');
    expect(legacy).toContain("BackupRestoreDialog");
    expect(legacy).toContain('from "@/lib/backup"');
    expect(legacy).toContain("backupFilter(");
    expect(legacy).toContain("backupKinds(");
    expect(legacy).toContain("backupRunQuery(");
    expect(legacy).toContain("backupRestoredToast(");
    expect(legacy).not.toContain("function Confirm");
    expect(legacy).not.toContain('role="dialog"');
  });

  it("points the barrels and the ratchets at the lib files and deletes types.ts and the old setup lib", () => {
    const setupBarrel = readFileSync("src/features/setup/components/Setup.tsx", "utf8");
    expect(setupBarrel).toMatch(/export \{\s*Setup,?\s*\} from "\.\/page";/);
    expect(setupBarrel).toContain('from "@/lib/setup"');
    expect(setupBarrel).not.toContain("./lib/setup");
    expect(existsSync("src/features/setup/lib/setup.ts")).toBe(false);

    const ccBarrel = readFileSync("src/components/configcenter/ConfigCenter.tsx", "utf8");
    expect(ccBarrel).toContain('export { ConfigCenter } from "./page"');
    expect(ccBarrel).toContain('from "@/lib/configcenter"');
    expect(ccBarrel).toContain(
      'export { FieldRow } from "@/components/v2/admin/configcenter-field"',
    );
    expect(ccBarrel).not.toContain("./types");
    expect(existsSync("src/components/configcenter/types.ts")).toBe(false);

    const payload = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(payload).toContain('import type { Section } from "@/lib/configcenter"');
    expect(payload).toContain("// @pin lib/configcenter.ts:Section |");
    expect(payload).toContain("// @own lib/configcenter.ts:QuickConfigAction |");
    expect(payload).not.toContain("@own components/configcenter/page.tsx");
    expect(payload).not.toContain("@pin components/configcenter/page.tsx");

    const view = readFileSync("src/app/api/viewtypes.ratchet.test.ts", "utf8");
    expect(view).toContain('from "@/lib/setup"');
    expect(view).not.toContain("features/setup/lib/setup");
  });

  it("reads the shared copy in the legacy Config Center and Setup pages too", () => {
    const cc = readFileSync("src/components/configcenter/page.tsx", "utf8");
    expect(cc).toContain("configFilterSections(");
    expect(cc).toContain("configGroupSections(");
    expect(cc).toContain("buildQuickConfigActions(");
    expect(cc).toContain("configSetCount(values)");
    expect(cc).toContain("reloadBoundariesFromSections(");
    expect(cc).toContain("summarizeReloadBoundaries(");
    expect(cc).toContain("agentConfigRuntimeSummary(entries !== null, summary)");
    expect(cc).toContain("agentConfigDeleteAsk(entry)");
    expect(cc).toContain("configSectionSetCount(");

    const setup = readFileSync("src/features/setup/components/page.tsx", "utf8");
    expect(setup).toContain('from "@/lib/setup"');
    expect(setup).not.toContain("features/setup/lib");
    for (const fn of [
      "setupProviderConfigBody(",
      "setupKeyAddBody(",
      "setupKeyProblem(",
      "setupModelConfigBody(",
      "setupPasswordProblem(",
      "setupPasswordConfigBody(",
      "setupTelegramProblem(",
      "setupTelegramAccountBodies(",
      "setupRoutingProblem(",
      "setupRoutingPlan(",
      "setupPreviousStep(",
    ]) {
      expect(setup).toContain(fn);
    }
  });

  it("covers components/v2/admin/ in the ds.v2 MIGRATED list and pays the Config Center ledger entry", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).toContain('"components/v2/admin/"');
    expect(ds).not.toMatch(/^\s*"components\/configcenter\/page\.tsx":\s*\d/m);
  });
});
