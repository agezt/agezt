// The Config Center rules — moved UP from `components/configcenter/types.ts`
// and `components/configcenter/page.tsx` in V2-3h so BOTH shells (the V2
// surface, the shared field/dialog layer and the legacy page) read the same
// copy. The surface tests are in `src/v2admin.test.tsx` and
// `src/components/configcenter/ConfigCenter.test.tsx`; a second copy of these
// rules would be a second place where a setting is derived, posted and
// announced.
import { describe, expect, it } from "vitest";
import {
  Bot,
  Cpu,
  Globe2,
  KeyRound,
  MessageSquare,
  Puzzle,
  Send,
  SlidersHorizontal,
  Route,
} from "lucide-react";
import {
  AGENT_CONFIG_RATINGS,
  CATEGORY_ORDER,
  CONFIG_AGENT_ADD_LABEL,
  CONFIG_AGENT_ALL_ELIGIBLE,
  CONFIG_AGENT_DELETED_TOAST,
  CONFIG_AGENT_DIALOG_TITLE,
  CONFIG_AGENT_EMPTY,
  CONFIG_AGENT_LOADING,
  CONFIG_AGENT_LOADING_SUMMARY,
  CONFIG_AGENT_MASKED,
  CONFIG_AGENT_NONE_SUMMARY,
  CONFIG_AGENT_PANEL_TITLE,
  CONFIG_AGENT_SAVED_TOAST,
  CONFIG_BOUNDARIES_TITLE,
  CONFIG_EFFECTIVE_SUMMARY,
  CONFIG_EMPTY_TITLE,
  CONFIG_REFRESH_LABEL,
  CONFIG_SEARCH_LABEL,
  CONFIG_SEARCH_PLACEHOLDER,
  CONFIG_TITLE,
  SECTION_ICONS,
  agentConfigAccessLines,
  agentConfigDeleteAsk,
  agentConfigFormBody,
  agentConfigRatingTone,
  agentConfigRuntimeSummary,
  agentConfigSaveReady,
  agentConfigScopeLabel,
  buildQuickConfigActions,
  categoryOf,
  configAgentLoadFailed,
  configClearedToast,
  configEmptyHint,
  configFieldDirty,
  configFieldLocked,
  configFieldManaged,
  configFieldOriginal,
  configFieldShortEnv,
  configFieldStatusText,
  configFilterSections,
  configGroupSections,
  configSaveBody,
  configSaveToast,
  configSectionSetCount,
  configSetCount,
  envPreview,
  iconFor,
  isRegistered,
  reloadBoundariesFromSections,
  sectionDomID,
  splitCSV,
  summarizeAgentConfigEntries,
  summarizeReloadBoundaries,
  type AgentConfigEntry,
  type Field,
  type Section,
  type ValueEntry,
} from "@/lib/configcenter";

function field(env: string, over: Partial<Field> = {}): Field {
  return {
    env,
    label: env.replace(/^AGEZT_/, ""),
    type: "text",
    secret: false,
    required: false,
    apply: "live",
    ...over,
  };
}

function section(id: string, fields: Field[], over: Partial<Section> = {}): Section {
  return { id, name: id, source: "builtin", fields, ...over };
}

function value(env: string, over: Partial<ValueEntry> = {}): ValueEntry {
  return { env, secret: false, env_pinned: false, set: false, value: "", ...over };
}

const SCHEMA: Section[] = [
  section("provider", [
    field("AGEZT_PROVIDER", { apply: "live", label: "Provider" }),
    field("AGEZT_MODEL", { apply: "live", label: "Model" }),
  ]),
  section("telegram", [
    field("AGEZT_TELEGRAM_TOKEN", { type: "password", secret: true, apply: "restart", label: "Bot token" }),
    field("AGEZT_TELEGRAM_CHAT_ID", { type: "csv", apply: "restart", label: "Allowed chat IDs" }),
  ]),
  section("limits", [field("AGEZT_MAX_ITERS", { apply: "restart", label: "Iteration limit" })]),
  section("security", [field("AGEZT_ALLOW_ALL", { type: "bool", apply: "restart", label: "Allow all" })]),
  section("autonomy", [field("AGEZT_AUTONOMY", { type: "bool", apply: "restart", label: "Autonomy" })]),
  section("weather-skill", [field("AGEZT_X_WEATHER_UNITS", { label: "Units" })], {
    name: "Weather Skill",
    source: "weather-skill",
  }),
];

describe("Config Center — the copy", () => {
  it("keeps the titles, labels and sentences in one place", () => {
    expect(CONFIG_TITLE).toBe("Config Center");
    expect(CONFIG_SEARCH_LABEL).toBe("Search settings");
    expect(CONFIG_SEARCH_PLACEHOLDER).toBe("Search settings…");
    expect(CONFIG_REFRESH_LABEL).toBe("Refresh");
    expect(CONFIG_EMPTY_TITLE).toBe("No settings match");
    expect(configEmptyHint("weather")).toBe(
      "Nothing matches “weather”. Clear the search to see all sections.",
    );
    expect(CONFIG_BOUNDARIES_TITLE).toBe("Reload boundaries");
    expect(CONFIG_EFFECTIVE_SUMMARY).toBe(
      "Effective configuration — every AGEZT_* value the daemon sees",
    );
    expect(CONFIG_AGENT_PANEL_TITLE).toBe("Agent Runtime Config");
    expect(CONFIG_AGENT_ADD_LABEL).toBe("Add runtime key");
    expect(CONFIG_AGENT_DIALOG_TITLE).toBe("Agent runtime key");
    expect(CONFIG_AGENT_ALL_ELIGIBLE).toBe("all eligible agents");
    expect(CONFIG_AGENT_MASKED).toBe("********");
    expect(CONFIG_AGENT_SAVED_TOAST).toBe("Agent config saved");
    expect(CONFIG_AGENT_DELETED_TOAST).toBe("Agent config deleted");
    expect(CONFIG_AGENT_EMPTY).toBe("No agent runtime config entries yet.");
    expect(CONFIG_AGENT_LOADING).toBe("Loading agent config…");
    expect(CONFIG_AGENT_NONE_SUMMARY).toBe("no runtime keys yet");
    expect(CONFIG_AGENT_LOADING_SUMMARY).toBe("loading…");
    expect(configAgentLoadFailed("boom")).toBe("Agent config load failed: boom");
    expect(AGENT_CONFIG_RATINGS).toEqual(["public", "internal", "restricted", "secret"]);
  });
});

describe("categories, provenance and icons", () => {
  it("treats builtin and source-less sections as built in, anything else as registered", () => {
    expect(isRegistered(section("provider", []))).toBe(false);
    expect(isRegistered({ id: "x", name: "X", fields: [] })).toBe(false);
    expect(isRegistered(section("weather-skill", [], { source: "weather-skill" }))).toBe(true);
  });

  it("groups into Core, Channels and Skills & Plugins in a fixed order", () => {
    expect(CATEGORY_ORDER).toEqual(["Core", "Channels", "Skills & Plugins"]);
    expect(categoryOf(section("provider", []))).toBe("Core");
    expect(categoryOf(section("telegram", []))).toBe("Channels");
    expect(categoryOf(section("email", []))).toBe("Channels");
    expect(categoryOf(section("slack", []))).toBe("Channels");
    expect(categoryOf(section("discord", []))).toBe("Channels");
    expect(categoryOf(section("limits", []))).toBe("Core");
    expect(categoryOf(section("weather-skill", [], { source: "weather-skill" }))).toBe(
      "Skills & Plugins",
    );
    // A registered channel is still a plugin, not a channel.
    expect(categoryOf(section("telegram", [], { source: "my-ext" }))).toBe("Skills & Plugins");
  });

  it("picks an icon per known section and a puzzle for registered ones", () => {
    expect(iconFor(section("provider", []))).toBe(Cpu);
    expect(iconFor(section("telegram", []))).toBe(Send);
    expect(iconFor(section("slack", []))).toBe(MessageSquare);
    expect(iconFor(section("discord", []))).toBe(MessageSquare);
    expect(iconFor(section("tunnel", []))).toBe(Globe2);
    expect(iconFor(section("unknown", []))).toBe(SlidersHorizontal);
    expect(iconFor(section("weather-skill", [], { source: "weather-skill" }))).toBe(Puzzle);
    expect(Object.keys(SECTION_ICONS)).toHaveLength(9);
  });

  it("builds the section anchor id", () => {
    expect(sectionDomID("provider")).toBe("cfg-section-provider");
  });
});

describe("reload boundaries", () => {
  it("groups env names by apply mode, sorts them, dedupes and drops empty groups", () => {
    const boundaries = reloadBoundariesFromSections([
      {
        fields: [
          { env: "AGEZT_PROVIDER", apply: "live" },
          { env: "AGEZT_MODEL", apply: "live" },
          { env: "AGEZT_MODEL", apply: "live" },
        ],
      },
      {
        fields: [
          { env: "AGEZT_X_WEATHER_UNITS" },
          { env: "AGEZT_TELEGRAM_TOKEN", apply: "restart" },
        ],
      },
    ]);
    expect(boundaries).toEqual([
      { apply: "live", envs: ["AGEZT_MODEL", "AGEZT_PROVIDER"] },
      { apply: "restart", envs: ["AGEZT_TELEGRAM_TOKEN", "AGEZT_X_WEATHER_UNITS"] },
    ]);
    // Only the populated mode survives.
    expect(
      reloadBoundariesFromSections([{ fields: [{ env: "AGEZT_MODEL", apply: "live" }] }]),
    ).toEqual([{ apply: "live", envs: ["AGEZT_MODEL"] }]);
    expect(reloadBoundariesFromSections([])).toEqual([]);
  });

  it("counts the envs per mode and treats any unknown apply as restart", () => {
    expect(
      summarizeReloadBoundaries([
        { apply: "live", envs: ["A", "B"] },
        { apply: "restart", envs: ["C", "D", "E"] },
        { apply: "weird", envs: ["F"] },
      ]),
    ).toEqual({ live: 2, restart: 4 });
    expect(summarizeReloadBoundaries([])).toEqual({ live: 0, restart: 0 });
  });

  it("previews at most eight env names then a +N more suffix", () => {
    expect(envPreview([])).toBe("No settings");
    expect(envPreview(["A", "B", "C"])).toBe("A, B, C");
    const nine = ["A", "B", "C", "D", "E", "F", "G", "H", "I"];
    expect(envPreview(nine)).toBe("A, B, C, D, E, F, G, H, +1 more");
    expect(envPreview(nine.slice(0, 8))).toBe("A, B, C, D, E, F, G, H");
  });
});

describe("the searchable, grouped sections", () => {
  it("filters by env or label, case-insensitively, dropping empty sections", () => {
    expect(configFilterSections(SCHEMA, "")).toBe(SCHEMA);
    expect(configFilterSections(SCHEMA, "   ")).toBe(SCHEMA);
    const telegram = configFilterSections(SCHEMA, "telegram");
    expect(telegram.map((s) => s.id)).toEqual(["telegram"]);
    expect(telegram[0].fields.map((f) => f.env)).toEqual([
      "AGEZT_TELEGRAM_TOKEN",
      "AGEZT_TELEGRAM_CHAT_ID",
    ]);
    const label = configFilterSections(SCHEMA, "ALLOWED chat");
    expect(label.map((s) => s.id)).toEqual(["telegram"]);
    expect(label[0].fields.map((f) => f.env)).toEqual(["AGEZT_TELEGRAM_CHAT_ID"]);
    expect(configFilterSections(SCHEMA, "zzz-nomatch")).toEqual([]);
  });

  it("groups sections by category", () => {
    const grouped = configGroupSections(SCHEMA);
    expect(grouped.Core.map((s) => s.id)).toEqual(["provider", "limits", "security", "autonomy"]);
    expect(grouped.Channels.map((s) => s.id)).toEqual(["telegram"]);
    expect(grouped["Skills & Plugins"].map((s) => s.id)).toEqual(["weather-skill"]);
    expect(configGroupSections([])).toEqual({});
  });

  it("counts configured values overall and per section", () => {
    const values = {
      AGEZT_PROVIDER: value("AGEZT_PROVIDER", { set: true, value: "minimax" }),
      AGEZT_MODEL: value("AGEZT_MODEL", { set: true, value: "MiniMax-M2" }),
      AGEZT_TELEGRAM_TOKEN: value("AGEZT_TELEGRAM_TOKEN", { secret: true, set: true }),
      AGEZT_X_WEATHER_UNITS: value("AGEZT_X_WEATHER_UNITS", { set: false }),
    };
    expect(configSetCount(values)).toBe(3);
    expect(configSetCount({})).toBe(0);
    const providerSection = SCHEMA[0];
    expect(configSectionSetCount(providerSection, values)).toBe(2);
    const weatherSection = SCHEMA[5];
    expect(configSectionSetCount(weatherSection, values)).toBe(0);
  });
});

describe("buildQuickConfigActions", () => {
  it("returns one card per populated area with configured/total and a tone", () => {
    const values = {
      AGEZT_PROVIDER: value("AGEZT_PROVIDER", { set: true, value: "minimax" }),
      AGEZT_MODEL: value("AGEZT_MODEL", { set: true, value: "MiniMax-M2" }),
      AGEZT_MAX_ITERS: value("AGEZT_MAX_ITERS", { set: true, value: "12" }),
    };
    const actions = buildQuickConfigActions(SCHEMA, values);
    expect(actions.map((a) => a.id)).toEqual(["provider", "telegram", "agents", "plugins"]);
    const byId = Object.fromEntries(actions.map((a) => [a.id, a]));
    expect(byId.provider).toMatchObject({
      title: "Brain route",
      detail: "Provider, default model, fallback chain",
      configured: 2,
      total: 2,
      tone: "good",
      icon: Cpu,
    });
    expect(byId.telegram).toMatchObject({
      title: "Telegram ops",
      detail: "Bot token and allowed operator chat",
      configured: 0,
      total: 2,
      tone: "warn",
      icon: Send,
    });
    expect(byId.agents).toMatchObject({
      title: "Agent safety",
      detail: "Autonomy, guardrails, spend and tool policy",
      configured: 1,
      total: 3,
      tone: "accent",
      icon: Bot,
    });
    expect(byId.plugins).toMatchObject({
      title: "Extensions",
      detail: "Plugin and skill-provided settings",
      configured: 0,
      total: 1,
      tone: "warn",
      icon: Puzzle,
    });
  });

  it("includes the console, external and fallbacks cards when their envs exist", () => {
    const full = [
      ...SCHEMA,
      section("consoleish", [
        field("AGEZT_WEB_ADDR"),
        field("AGEZT_WEB_ALLOWED_HOSTS"),
        field("AGEZT_WEB_PASSWORD", { secret: true, type: "password" }),
        field("AGEZT_WEB_PASSWORD_DEFAULT"),
        field("AGEZT_WEB_PASSWORD_STRICT"),
        field("AGEZT_WEB_OPEN"),
        field("AGEZT_TUNNEL"),
        field("AGEZT_TUNNEL_TARGET"),
        field("AGEZT_TUNNEL_CMD"),
        field("AGEZT_TUNNEL_NOTES"),
        field("AGEZT_MODEL_CHAIN"),
        field("AGEZT_ROUTING_TASKS"),
        field("AGEZT_PROVIDER_OAUTH"),
        field("AGEZT_ROUTER"),
        field("AGEZT_RETRY_MAX"),
        field("AGEZT_REPAIR_MAX"),
        field("AGEZT_REPAIR_ENABLED"),
      ]),
    ];
    const actions = buildQuickConfigActions(full, {
      AGEZT_WEB_ADDR: value("AGEZT_WEB_ADDR", { set: true, value: "127.0.0.1:8765" }),
    });
    const byId = Object.fromEntries(actions.map((a) => [a.id, a]));
    expect(byId.console.title).toBe("Console access");
    expect(byId.console.detail).toBe("Password, bind address, allowed hosts");
    expect(byId.console.icon).toBe(KeyRound);
    expect(byId.console.total).toBe(6);
    expect(byId.console.configured).toBe(1);
    expect(byId.console.tone).toBe("accent");
    expect(byId.external.title).toBe("External access");
    expect(byId.external.detail).toBe("Cloudflare, ngrok, Tailscale tunnel");
    expect(byId.external.icon).toBe(Globe2);
    expect(byId.external.total).toBe(7);
    expect(byId.external.tone).toBe("warn");
    expect(byId.routing.title).toBe("Fallbacks");
    expect(byId.routing.detail).toBe("Routing, retry, and live reload boundaries");
    expect(byId.routing.icon).toBe(Route);
    expect(byId.routing.total).toBe(5);
    expect(byId.provider.total).toBe(5);
  });

  it("returns nothing when no section contributes a field", () => {
    expect(buildQuickConfigActions([], {})).toEqual([]);
    expect(buildQuickConfigActions([section("empty", [])], {})).toEqual([]);
  });
});

describe("field derivations and save rules", () => {
  const plain = field("AGEZT_MODEL", { label: "Model" });
  const secret = field("AGEZT_TOKEN", { label: "Token", secret: true, type: "password" });

  it("marks env-pinned or read-only fields as managed, locked only when locked", () => {
    expect(configFieldManaged(plain, value("AGEZT_MODEL", { set: true, value: "m" }))).toBe(false);
    expect(configFieldManaged(plain, value("AGEZT_MODEL", { env_pinned: true, set: true }))).toBe(true);
    expect(configFieldManaged({ ...plain, read_only: true })).toBe(true);
    expect(configFieldLocked({ ...plain, locked: true })).toBe(true);
    expect(configFieldLocked(plain)).toBe(false);
  });

  it("treats a secret as having no original draft but keeps a plain original", () => {
    const entry = value("AGEZT_MODEL", { set: true, value: "deepseek-chat" });
    expect(configFieldOriginal(plain, entry)).toBe("deepseek-chat");
    expect(configFieldOriginal(plain)).toBe("");
    expect(configFieldOriginal(secret, value("AGEZT_TOKEN", { set: true, value: "leaked" }))).toBe("");
  });

  it("marks a plain field dirty on any change and a secret only when typed into", () => {
    const entry = value("AGEZT_MODEL", { set: true, value: "deepseek-chat" });
    expect(configFieldDirty(plain, "deepseek-chat", entry)).toBe(false);
    expect(configFieldDirty(plain, "deepseek-reasoner", entry)).toBe(true);
    expect(configFieldDirty(plain, "", entry)).toBe(true);
    const secretEntry = value("AGEZT_TOKEN", { secret: true, set: true });
    expect(configFieldDirty(secret, "", secretEntry)).toBe(false);
    expect(configFieldDirty(secret, "   ", secretEntry)).toBe(false);
    expect(configFieldDirty(secret, "new-value", secretEntry)).toBe(true);
  });

  it("drops the AGEZT_ prefix for the short env label", () => {
    expect(configFieldShortEnv("AGEZT_MODEL")).toBe("MODEL");
    expect(configFieldShortEnv("OTHER_MODEL")).toBe("OTHER_MODEL");
  });

  it("derives the status text: external, read-only, set/not set, the value", () => {
    expect(configFieldStatusText(plain, value("AGEZT_MODEL", { env_pinned: true, set: true, value: "x" }))).toBe(
      "external",
    );
    expect(configFieldStatusText({ ...plain, read_only: true }, value("AGEZT_MODEL", { set: true, value: "x" }))).toBe(
      "read-only",
    );
    expect(configFieldStatusText(secret, value("AGEZT_TOKEN", { secret: true, set: true }))).toBe("set");
    expect(configFieldStatusText(secret, value("AGEZT_TOKEN", { secret: true, set: false }))).toBe(
      "not set",
    );
    expect(configFieldStatusText(secret)).toBe("not set");
    expect(configFieldStatusText(plain, value("AGEZT_MODEL", { set: true, value: "deepseek-chat" }))).toBe(
      "deepseek-chat",
    );
    expect(configFieldStatusText(plain, value("AGEZT_MODEL", { set: false, value: "" }))).toBe(
      "not set",
    );
    expect(configFieldStatusText(plain)).toBe("not set");
  });

  it("builds the config set body and the cleared toast", () => {
    expect(configSaveBody("AGEZT_MODEL", "deepseek-chat")).toEqual({
      name: "AGEZT_MODEL",
      value: "deepseek-chat",
    });
    expect(configClearedToast("Bot token")).toEqual({ text: "Bot token cleared", kind: "success" });
  });

  it("picks the save toast by pinned, reload-error, live or restart", () => {
    expect(
      configSaveToast("Model", {
        env: "AGEZT_MODEL",
        saved: true,
        applied: "restart",
        env_pinned: true,
      }),
    ).toEqual({
      text: "Model saved, but an external startup value overrides it — restart without that override to apply",
      kind: "info",
    });
    expect(
      configSaveToast("Model", {
        env: "AGEZT_MODEL",
        saved: true,
        applied: "live",
        reload_error: "bad value",
      }),
    ).toEqual({ text: "Model saved; live reload failed: bad value", kind: "error" });
    expect(
      configSaveToast("Model", { env: "AGEZT_MODEL", saved: true, applied: "live" }),
    ).toEqual({ text: "Model applied live", kind: "success" });
    expect(
      configSaveToast("Bot token", { env: "AGEZT_TELEGRAM_TOKEN", saved: true, applied: "restart" }),
    ).toEqual({ text: "Bot token saved — restart to apply", kind: "success" });
  });
});

describe("the agent runtime config store", () => {
  it("splits CSV on commas and whitespace, trimming and dropping blanks", () => {
    expect(splitCSV("planner,ops")).toEqual(["planner", "ops"]);
    expect(splitCSV(" planner , ops  blocked ")).toEqual(["planner", "ops", "blocked"]);
    expect(splitCSV("")).toEqual([]);
    expect(splitCSV(" , , ")).toEqual([]);
  });

  it("labels a key's scope: identity-bound, denylisted, agent namespace or shared", () => {
    expect(agentConfigScopeLabel({ key: "agent/ops/runtime", allowed_agents: ["ops"] })).toBe(
      "identity-bound",
    );
    expect(agentConfigScopeLabel({ key: "shared/api-key", excluded_agents: ["ops"] })).toBe(
      "shared with denylist",
    );
    expect(agentConfigScopeLabel({ key: "agent/ops/runtime" })).toBe("agent namespace");
    expect(agentConfigScopeLabel({ key: "global/runtime" })).toBe("shared");
    // An allow list wins over a deny list.
    expect(
      agentConfigScopeLabel({ key: "k", allowed_agents: ["a"], excluded_agents: ["b"] }),
    ).toBe("identity-bound");
  });

  it("summarizes entries by scope and rating", () => {
    const entries: AgentConfigEntry[] = [
      { key: "agent/ops/runtime", allowed_agents: ["ops"], rating: "internal" },
      { key: "shared/api-key", rating: "secret" },
      { key: "shared/api-key-2", rating: "secret" },
      { key: "agent/planner/runtime", rating: "restricted" },
      { key: "agent/planner/runtime-2", rating: "restricted" },
      { key: "x", excluded_agents: ["y"], rating: "public" },
    ];
    expect(summarizeAgentConfigEntries(entries)).toEqual({
      total: 6,
      identityBound: 1,
      shared: 5,
      restricted: 2,
      secret: 2,
    });
    expect(summarizeAgentConfigEntries([])).toEqual({
      total: 0,
      identityBound: 0,
      shared: 0,
      restricted: 0,
      secret: 0,
    });
  });

  it("writes the calm one-line panel summary", () => {
    expect(
      agentConfigRuntimeSummary(false, summarizeAgentConfigEntries([])),
    ).toBe(CONFIG_AGENT_LOADING_SUMMARY);
    expect(agentConfigRuntimeSummary(true, summarizeAgentConfigEntries([]))).toBe(
      CONFIG_AGENT_NONE_SUMMARY,
    );
    expect(
      agentConfigRuntimeSummary(true, {
        total: 1,
        identityBound: 0,
        shared: 1,
        restricted: 0,
        secret: 0,
      }),
    ).toBe("1 runtime key");
    expect(
      agentConfigRuntimeSummary(true, {
        total: 2,
        identityBound: 1,
        shared: 1,
        restricted: 1,
        secret: 0,
      }),
    ).toBe("2 runtime keys");
    expect(
      agentConfigRuntimeSummary(true, {
        total: 3,
        identityBound: 1,
        shared: 2,
        restricted: 1,
        secret: 2,
      }),
    ).toBe("3 runtime keys · 2 secret");
  });

  it("requires both a non-blank key and value before saving", () => {
    expect(agentConfigSaveReady("agent/ops", "value")).toBe(true);
    expect(agentConfigSaveReady("", "value")).toBe(false);
    expect(agentConfigSaveReady("  ", "value")).toBe(false);
    expect(agentConfigSaveReady("agent/ops", "")).toBe(false);
    expect(agentConfigSaveReady("agent/ops", "   ")).toBe(false);
  });

  it("builds the set body with a trimmed key and description and split access lists", () => {
    expect(
      agentConfigFormBody(" agent/planner/runtime ", "mode=plan", "restricted", " plan ", "planner,ops", "blocked"),
    ).toEqual({
      key: "agent/planner/runtime",
      value: "mode=plan",
      rating: "restricted",
      description: "plan",
      allowed_agents: ["planner", "ops"],
      excluded_agents: ["blocked"],
    });
    // The value is stored verbatim; only the key and description are trimmed.
    expect(agentConfigFormBody(" k ", " v ", "internal", "", "", "")).toEqual({
      key: "k",
      value: " v ",
      rating: "internal",
      description: "",
      allowed_agents: [],
      excluded_agents: [],
    });
  });

  it("builds the delete confirmation naming the key, its rating, its scope and recovery", () => {
    const ask = agentConfigDeleteAsk({
      key: "shared/provider-token",
      rating: "secret",
      allowed_agents: ["ops"],
    });
    expect(ask).toEqual({
      title: "Delete runtime key shared/provider-token?",
      message: "Remove this value from the agent runtime configuration store.",
      target: "shared/provider-token",
      impact:
        "Deletes the stored secret value and its identity-bound access metadata.",
      recovery:
        "There is no automatic undo. Recreate the key and its access rules manually; secret values cannot be recovered from this UI.",
      confirmLabel: "Delete runtime key",
      danger: true,
    });
    // A rating-less entry falls back to internal and reads its scope.
    const fallback = agentConfigDeleteAsk({ key: "global/x" });
    expect(fallback.impact).toBe(
      "Deletes the stored internal value and its shared access metadata.",
    );
  });

  it("tones a rating: secret bad, restricted warn, public good, internal accent", () => {
    expect(agentConfigRatingTone("secret")).toBe("bad");
    expect(agentConfigRatingTone("restricted")).toBe("warn");
    expect(agentConfigRatingTone("public")).toBe("good");
    expect(agentConfigRatingTone("internal")).toBe("accent");
    expect(agentConfigRatingTone(undefined)).toBe("accent");
  });

  it("renders access lines and flags all-eligible when neither list exists", () => {
    expect(
      agentConfigAccessLines({
        key: "k",
        allowed_agents: ["ops", "planner"],
        excluded_agents: ["blocked"],
      }),
    ).toEqual({
      allow: "allow: ops, planner",
      deny: "deny: blocked",
      allEligible: false,
    });
    expect(agentConfigAccessLines({ key: "k", allowed_agents: ["ops"] })).toEqual({
      allow: "allow: ops",
      deny: null,
      allEligible: false,
    });
    expect(agentConfigAccessLines({ key: "k", excluded_agents: ["blocked"] })).toEqual({
      allow: null,
      deny: "deny: blocked",
      allEligible: false,
    });
    expect(agentConfigAccessLines({ key: "k" })).toEqual({
      allow: null,
      deny: null,
      allEligible: true,
    });
    expect(agentConfigAccessLines({ key: "k", allowed_agents: [], excluded_agents: [] })).toEqual({
      allow: null,
      deny: null,
      allEligible: true,
    });
  });
});
