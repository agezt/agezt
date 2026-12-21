// The Setup rules — moved UP from `features/setup/lib/setup.ts` and
// `features/setup/components/page.tsx` in V2-3h so BOTH shells (the V2 wizard
// and the legacy page) read the same copy. The surface tests are in
// `src/v2admin.test.tsx` and
// `src/features/setup/components/Setup.test.tsx`; a second copy of these
// rules would be a second place where a step is numbered, a key is checked and
// a payload is posted.
import { describe, expect, it } from "vitest";
import type {
  CatalogListResponseProvidersItem,
  CatalogListResponseProvidersItemModelsItem,
} from "@/app/api/types.generated";
import {
  DEFAULT_WEB_PASSWORD,
  SETUP_CHATGPT_READY_TEXT,
  SETUP_KEYLESS_READY_TEXT,
  SETUP_KEY_SAVED_READY_TEXT,
  SETUP_OVERLAY_DETAIL,
  SETUP_OVERLAY_HEADING,
  SETUP_READY_TEXT,
  SETUP_STEPS,
  SETUP_STEP_COUNT,
  SETUP_STEP_ORDER,
  SETUP_STORED_READY_TEXT,
  SETUP_TITLE,
  anyCredentialed,
  defaultSetupFallbacks,
  mergeSetupTaskRouting,
  providerKeyEnv,
  rankProviders,
  setupFallbackCandidates,
  setupKeyAddBody,
  setupKeyProblem,
  setupModelChain,
  setupModelConfigBody,
  setupPasswordConfigBody,
  setupPasswordProblem,
  setupPreviousStep,
  setupProviderBadge,
  setupProviderConfigBody,
  setupRoutingPlan,
  setupRoutingProblem,
  setupStepDetail,
  setupStepIndex,
  setupStepNumber,
  setupStepProgress,
  setupStepTitle,
  setupTaskSelection,
  setupTelegramAccountBodies,
  setupTelegramProblem,
  uniqueSetupChainName,
  type SetupProvider,
  type SetupStep,
} from "@/lib/setup";

function provider(over: Partial<SetupProvider> = {}): SetupProvider {
  return {
    id: "x",
    name: "",
    env: [],
    credentialed: false,
    model_count: 0,
    models: [],
    ...over,
  };
}

// The daemon's full catalog rows — the moved helpers type their catalogue
// parameter as the generated row, so the moved-rules smoke check needs complete
// fixtures (the same rule as the legacy Setup.test).
function fullProvider(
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

function fullModel(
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

describe("Setup — the copy and the six steps", () => {
  it("names the wizard and its overlay in one place", () => {
    expect(SETUP_TITLE).toBe("Setup");
    expect(SETUP_OVERLAY_HEADING).toBe("AGEZT setup");
    expect(SETUP_OVERLAY_DETAIL).toBe("Access, provider, routing, Telegram.");
    expect(DEFAULT_WEB_PASSWORD).toBe("agezt");
  });

  it("keeps the ready lines distinct", () => {
    expect(SETUP_READY_TEXT).toBe("Provider ready");
    expect(SETUP_CHATGPT_READY_TEXT).toBe("ChatGPT signed in");
    expect(SETUP_STORED_READY_TEXT).toBe("Stored provider credential reused");
    expect(SETUP_KEY_SAVED_READY_TEXT).toBe("Provider API key saved");
    expect(SETUP_KEYLESS_READY_TEXT).toBe("Local/keyless provider selected");
  });

  it("defines six steps in a fixed order, followed by the closing card", () => {
    expect(SETUP_STEP_COUNT).toBe(6);
    expect(SETUP_STEPS.map((s) => s.id)).toEqual([
      "catalog",
      "access",
      "provider",
      "model",
      "routing",
      "telegram",
    ]);
    expect(SETUP_STEP_ORDER).toEqual([
      "catalog",
      "access",
      "provider",
      "model",
      "routing",
      "telegram",
      "done",
    ]);
    expect(SETUP_STEPS.map((s) => s.label)).toEqual([
      "Catalog",
      "Access",
      "Provider",
      "Model",
      "Routing",
      "Telegram",
    ]);
    expect(SETUP_STEPS.map((s) => s.detail)).toEqual([
      "models.dev sync",
      "console password",
      "scoped key",
      "primary brain",
      "fallback ladder",
      "operator channel",
    ]);
    for (const step of SETUP_STEPS) expect(step.icon).toBeTruthy();
  });
});

describe("setupProviderBadge", () => {
  it("says keyed when a credential is stored, local when keyless, null otherwise", () => {
    expect(setupProviderBadge(provider({ credentialed: true }))).toBe("keyed");
    expect(setupProviderBadge(provider({ credentialed: true, env: ["X_API_KEY"] }))).toBe("keyed");
    expect(setupProviderBadge(provider({ credentialed: false, env: [] }))).toBe("local");
    expect(setupProviderBadge(provider({ credentialed: false, env: null }))).toBe("local");
    expect(setupProviderBadge(provider({ credentialed: false, env: ["X_API_KEY"] }))).toBeNull();
    // Even a credentialed provider with no env is keyed — the stored credential wins.
    expect(setupProviderBadge(provider({ credentialed: true, env: [] }))).toBe("keyed");
  });
});

describe("the step arithmetic", () => {
  it("indexes the steps and puts done one past the last", () => {
    expect(setupStepIndex("catalog")).toBe(0);
    expect(setupStepIndex("access")).toBe(1);
    expect(setupStepIndex("provider")).toBe(2);
    expect(setupStepIndex("model")).toBe(3);
    expect(setupStepIndex("routing")).toBe(4);
    expect(setupStepIndex("telegram")).toBe(5);
    expect(setupStepIndex("done")).toBe(6);
    // An unknown step clamps to the first step rather than returning -1.
    expect(setupStepIndex("nope" as SetupStep)).toBe(0);
  });

  it("numbers the closing card as the last of the six, never a seventh", () => {
    expect(setupStepNumber("catalog")).toBe(1);
    expect(setupStepNumber("access")).toBe(2);
    expect(setupStepNumber("telegram")).toBe(6);
    expect(setupStepNumber("done")).toBe(6);
  });

  it("titles each step and the closing card", () => {
    expect(setupStepTitle("catalog")).toBe("Catalog");
    expect(setupStepTitle("provider")).toBe("Provider");
    expect(setupStepTitle("telegram")).toBe("Telegram");
    expect(setupStepTitle("done")).toBe("You're ready");
    expect(setupStepTitle("nope" as SetupStep)).toBe("Catalog");
  });

  it("details each step and the closing card", () => {
    expect(setupStepDetail("catalog")).toBe("models.dev sync");
    expect(setupStepDetail("routing")).toBe("fallback ladder");
    expect(setupStepDetail("done")).toBe("Ready");
    expect(setupStepDetail("nope" as SetupStep)).toBe("models.dev sync");
  });

  it("fills the progress bar in sixths and caps at 100%", () => {
    expect(setupStepProgress("catalog")).toBe(0);
    expect(setupStepProgress("access")).toBeCloseTo(100 / 6, 6);
    expect(setupStepProgress("provider")).toBeCloseTo(200 / 6, 6);
    expect(setupStepProgress("telegram")).toBeCloseTo(500 / 6, 6);
    expect(setupStepProgress("done")).toBe(100);
  });

  it("walks back one step and stops at the first", () => {
    expect(setupPreviousStep("catalog")).toBeNull();
    expect(setupPreviousStep("access")).toBe("catalog");
    expect(setupPreviousStep("provider")).toBe("access");
    expect(setupPreviousStep("model")).toBe("provider");
    expect(setupPreviousStep("routing")).toBe("model");
    expect(setupPreviousStep("telegram")).toBe("routing");
    expect(setupPreviousStep("done")).toBe("telegram");
    expect(setupPreviousStep("nope" as SetupStep)).toBeNull();
  });
});

describe("the input checks", () => {
  it("setupKeyProblem requires a pasted key", () => {
    expect(setupKeyProblem("")).toBe("paste the API key first");
    expect(setupKeyProblem("   ")).toBe("paste the API key first");
    expect(setupKeyProblem("sk-1")).toBeNull();
    expect(setupKeyProblem("  sk-1  ")).toBeNull();
  });

  it("setupPasswordProblem checks presence first and then the match", () => {
    expect(setupPasswordProblem("", "")).toBe("type a password first (or Skip)");
    expect(setupPasswordProblem("   ", "   ")).toBe("type a password first (or Skip)");
    expect(setupPasswordProblem("hunter2", "")).toBe("passwords don't match");
    expect(setupPasswordProblem("hunter2", "hunter3")).toBe("passwords don't match");
    expect(setupPasswordProblem(" hunter2 ", "hunter2")).toBeNull();
    expect(setupPasswordProblem("hunter2", " hunter2 ")).toBeNull();
  });

  it("setupTelegramProblem allows both blank, both filled, and flags exactly one", () => {
    expect(setupTelegramProblem("", "")).toBeNull();
    expect(setupTelegramProblem("  ", "  ")).toBeNull();
    expect(setupTelegramProblem("123:abc", "")).toBe(
      "Telegram bot token and chat id are both required",
    );
    expect(setupTelegramProblem("", "12345")).toBe(
      "Telegram bot token and chat id are both required",
    );
    expect(setupTelegramProblem("  ", "12345")).toBe(
      "Telegram bot token and chat id are both required",
    );
    expect(setupTelegramProblem("123:abc", "12345")).toBeNull();
  });

  it("setupRoutingProblem only blocks the task mode with no task types", () => {
    expect(setupRoutingProblem("simple", [])).toBeNull();
    expect(setupRoutingProblem("default", [])).toBeNull();
    expect(setupRoutingProblem("tasks", [])).toBe(
      "select at least one task type, or choose Simple",
    );
    expect(setupRoutingProblem("tasks", ["chat"])).toBeNull();
  });
});

describe("the submit payloads", () => {
  it("builds the three single-setting config bodies", () => {
    expect(setupProviderConfigBody("minimax")).toEqual({
      name: "AGEZT_PROVIDER",
      value: "minimax",
    });
    expect(setupProviderConfigBody("deepseek")).toEqual({
      name: "AGEZT_PROVIDER",
      value: "deepseek",
    });
    expect(setupModelConfigBody("MiniMax-M2")).toEqual({
      name: "AGEZT_MODEL",
      value: "MiniMax-M2",
    });
    expect(setupPasswordConfigBody("hunter2")).toEqual({
      name: "AGEZT_WEB_PASSWORD",
      value: "hunter2",
    });
  });

  it("builds the keyring add body with an active default label", () => {
    expect(setupKeyAddBody("minimax", "MINIMAX_API_KEY", "sk-1")).toEqual({
      provider: "minimax",
      env: "MINIMAX_API_KEY",
      label: "default",
      value: "sk-1",
      active: true,
    });
  });

  it("builds the two Telegram account bodies in a fixed order", () => {
    expect(setupTelegramAccountBodies("123:abc", "42,43")).toEqual([
      { kind: "telegram", label: "", name: "AGEZT_TELEGRAM_TOKEN", value: "123:abc" },
      { kind: "telegram", label: "", name: "AGEZT_TELEGRAM_CHAT_ID", value: "42,43" },
    ]);
  });
});

describe("setupRoutingPlan", () => {
  it("names a fresh chain, writes the task routing through it and leaves default empty", () => {
    const plan = setupRoutingPlan(null, null, "tasks", ["m1", "m2"], ["chat", "code"]);
    expect(plan.chainName).toBe("main");
    expect(plan.chainsBody).toEqual({
      chains: { main: ["m1", "m2"] },
      default: "",
    });
    expect(plan.routingBody).toEqual({
      chains: { chat: ["@main"], code: ["@main"] },
    });
  });

  it("picks the next free chain name and keeps existing chains and tasks", () => {
    const plan = setupRoutingPlan(
      { chains: { main: ["a"], "main-2": ["b"] }, default: "main-2" },
      { task_types: ["chat"], chains: { salience: ["cheap"], empty: null } },
      "tasks",
      ["m1"],
      ["chat", "code"],
    );
    expect(plan.chainName).toBe("main-3");
    expect(plan.chainsBody).toEqual({
      chains: { main: ["a"], "main-2": ["b"], "main-3": ["m1"] },
      default: "main-2",
    });
    // The daemon's null task entry is dropped rather than carried; the
    // existing concrete entry survives; the selected tasks point at @main-3.
    expect(plan.routingBody).toEqual({
      chains: { salience: ["cheap"], chat: ["@main-3"], code: ["@main-3"] },
    });
  });

  it("points the global default at the new chain in default mode and writes no routing", () => {
    const plan = setupRoutingPlan(
      { chains: { main: ["a"] }, default: "main" },
      { task_types: null, chains: { chat: ["@main"] } },
      "default",
      ["m1", "m2"],
      ["chat"],
    );
    expect(plan.chainName).toBe("main-2");
    expect(plan.chainsBody).toEqual({
      chains: { main: ["a"], "main-2": ["m1", "m2"] },
      default: "main-2",
    });
    expect(plan.routingBody).toBeNull();
  });

  it("uses an empty default when the daemon sent no chains at all", () => {
    const plan = setupRoutingPlan(
      { chains: null, default: "" },
      { task_types: null, chains: null },
      "tasks",
      ["only"],
      ["plan"],
    );
    expect(plan.chainName).toBe("main");
    expect(plan.chainsBody).toEqual({ chains: { main: ["only"] }, default: "" });
    expect(plan.routingBody).toEqual({ chains: { plan: ["@main"] } });
  });
});

// The moved rules keep a smoke check here too: the legacy page imports them
// through this module, and a regression in the shared copy must fail here.
describe("the moved rules still read the same", () => {
  it("providerKeyEnv, anyCredentialed and rankProviders", () => {
    expect(providerKeyEnv(provider({ env: ["X_BASE", "X_API_KEY"] }))).toBe("X_API_KEY");
    expect(providerKeyEnv(provider({ env: [] }))).toBeNull();
    expect(providerKeyEnv(provider({ env: null }))).toBeNull();
    expect(anyCredentialed({ providers: [fullProvider({ id: "a" })] })).toBe(false);
    expect(anyCredentialed({ providers: [fullProvider({ id: "a", credentialed: true })] })).toBe(true);
    expect(anyCredentialed(null)).toBe(false);
    const ranked = rankProviders(
      [
        provider({ id: "local", env: [] }),
        provider({ id: "openai", env: ["OPENAI_API_KEY"] }),
        provider({ id: "minimax", env: ["MINIMAX_API_KEY"], credentialed: true }),
      ],
      "",
    );
    expect(ranked.map((p) => p.id)).toEqual(["minimax", "openai", "local"]);
  });

  it("setupModelChain, fallback candidates, unique chain names and task routing", () => {
    expect(setupModelChain("m1", ["m2", "m1", " ", "m3"])).toEqual(["m1", "m2", "m3"]);
    const cat = {
      providers: [
        fullProvider({
          id: "minimax",
          env: ["MINIMAX_API_KEY"],
          models: [
            fullModel({ id: "primary", name: "Primary" }),
            fullModel({ id: "local-fallback", name: "Local fallback" }),
          ],
        }),
        fullProvider({
          id: "openai",
          env: ["OPENAI_API_KEY"],
          credentialed: true,
          models: [fullModel({ id: "remote-fallback", name: "Remote fallback" })],
        }),
      ],
      provider_count: 2,
    };
    const candidates = setupFallbackCandidates(cat, "minimax", "primary");
    expect(candidates.map((c) => c.id)).toEqual(["local-fallback", "remote-fallback"]);
    expect(defaultSetupFallbacks(candidates, 1)).toEqual(["local-fallback"]);
    expect(uniqueSetupChainName({ main: ["m"], "main-2": ["n"] })).toBe("main-3");
    expect(setupTaskSelection(["chat", "salience", "code"])).toEqual(["chat", "code"]);
    expect(setupTaskSelection(null)).toEqual(["chat", "plan", "code", "delegate", "verify"]);
    expect(mergeSetupTaskRouting({ salience: ["cheap"] }, ["chat"], "@main")).toEqual({
      salience: ["cheap"],
      chat: ["@main"],
    });
  });
});
