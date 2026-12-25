// The rules of the Config Center: groups, search, what one setting says, and what is sent.
import { describe, expect, it } from "vitest";
import {
  AGENT_CONFIG_RATINGS,
  CATEGORY_ORDER,
  agentConfigDeleteAsk,
  agentConfigFormBody,
  agentConfigRating,
  agentConfigReaders,
  agentConfigSaveReady,
  buildQuickConfigActions,
  categoryOf,
  configClearedToast,
  configFieldDirty,
  configFieldEffect,
  configFieldLocked,
  configFieldManaged,
  configFieldManagedReason,
  configFieldOriginal,
  configFieldValue,
  configFilterSections,
  configGroupSections,
  configNoMatch,
  configSaveBody,
  configSaveToast,
  configWindow,
  isRegistered,
  reloadBoundariesFromSections,
  reloadBoundariesSentence,
  splitCSV,
  summarizeReloadBoundaries,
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

describe("the groups", () => {
  it("treats builtin and source-less sections as built in, anything else as registered", () => {
    expect(isRegistered(section("provider", []))).toBe(false);
    expect(isRegistered({ id: "x", name: "X", fields: [] })).toBe(false);
    expect(isRegistered(section("weather-skill", [], { source: "weather-skill" }))).toBe(true);
  });

  it("knows the general settings, the channels and what was installed", () => {
    expect(CATEGORY_ORDER).toEqual(["General", "Channels", "Plugins and skills"]);
    expect(categoryOf(section("provider", []))).toBe("General");
    expect(categoryOf(section("telegram", []))).toBe("Channels");
    expect(categoryOf(section("email", []))).toBe("Channels");
    expect(categoryOf(section("slack", []))).toBe("Channels");
    expect(categoryOf(section("discord", []))).toBe("Channels");
    expect(categoryOf(section("whatsapp", []))).toBe("Channels");
    expect(categoryOf(section("irc", []))).toBe("Channels");
    expect(categoryOf(section("limits", []))).toBe("General");
    expect(categoryOf(section("weather-skill", [], { source: "weather-skill" }))).toBe(
      "Plugins and skills",
    );
    // A registered channel is still a plugin, not a channel.
    expect(categoryOf(section("telegram", [], { source: "my-ext" }))).toBe("Plugins and skills");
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

  it("says it in one sentence", () => {
    const b = (live: number, restart: number) => [
      { apply: "live", envs: Array.from({ length: live }, (_, i) => `L${i}`) },
      { apply: "restart", envs: Array.from({ length: restart }, (_, i) => `R${i}`) },
    ];
    expect(reloadBoundariesSentence(b(2, 3))).toBe(
      "A change to 2 settings takes effect at once. The other 3 need AGEZT to be started again.",
    );
    expect(reloadBoundariesSentence(b(1, 1))).toBe(
      "A change to 1 setting takes effect at once. The other 1 needs AGEZT to be started again.",
    );
    expect(reloadBoundariesSentence(b(2, 0))).toBe("A change to any setting takes effect at once.");
    expect(reloadBoundariesSentence(b(0, 2))).toBe("A change to any setting takes effect after AGEZT is started again.");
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
    expect(configNoMatch(" zzz ")).toBe("No setting matches “zzz”.");
  });

  it("groups sections by category", () => {
    const grouped = configGroupSections(SCHEMA);
    expect(grouped.General.map((s) => s.id)).toEqual(["provider", "limits", "security", "autonomy"]);
    expect(grouped.Channels.map((s) => s.id)).toEqual(["telegram"]);
    expect(grouped["Plugins and skills"].map((s) => s.id)).toEqual(["weather-skill"]);
    expect(configGroupSections([])).toEqual({});
  });

  it("keeps a section whole when its own name matches, and looks in the help too", () => {
    const list = [
      section("a", [field("AGEZT_ONE"), field("AGEZT_TWO", { help: "How long it waits" })], { name: "Alpha" }),
      section("b", [field("AGEZT_THREE")], { name: "Beta" }),
    ];
    expect(configFilterSections(list, "alpha")[0].fields).toHaveLength(2);
    expect(configFilterSections(list, "waits").map((s) => s.fields.map((f) => f.env))).toEqual([["AGEZT_TWO"]]);
  });

  it("cuts a long result by settings, not by sections", () => {
    const list = [section("a", [field("A1"), field("A2")]), section("b", [field("B1"), field("B2")])];
    const cut = configWindow(list, 3);
    expect(cut.shown.map((s) => s.fields.map((f) => f.env))).toEqual([["A1", "A2"], ["B1"]]);
    expect(cut.hidden).toBe(1);
    expect(configWindow(list, 2).shown).toHaveLength(1);
    expect(configWindow(list, 10)).toEqual({ shown: list, hidden: 0 });
  });
});

describe("buildQuickConfigActions", () => {
  it("offers a task only when there is a setting for it", () => {
    const actions = buildQuickConfigActions(SCHEMA);
    expect(actions.map((a) => a.id)).toEqual(["provider", "telegram", "agents", "plugins"]);
    const byId = Object.fromEntries(actions.map((a) => [a.id, a.fields.map((f) => f.env)]));
    expect(byId.provider).toEqual(["AGEZT_PROVIDER", "AGEZT_MODEL"]);
    expect(byId.telegram).toEqual(["AGEZT_TELEGRAM_TOKEN", "AGEZT_TELEGRAM_CHAT_ID"]);
    // Three sections under one task.
    expect(byId.agents).toHaveLength(3);
    expect(byId.plugins).toEqual(["AGEZT_X_WEATHER_UNITS"]);
    expect(buildQuickConfigActions([])).toEqual([]);
    expect(buildQuickConfigActions([section("empty", [])])).toEqual([]);
  });

  it("collects settings of one task from any section, and one setting can serve two", () => {
    const full = [
      ...SCHEMA,
      section("consoleish", [field("AGEZT_WEB_ADDR"), field("AGEZT_WEB_PASSWORD"), field("AGEZT_TUNNEL"), field("AGEZT_RETRY_MAX")]),
    ];
    const byId = Object.fromEntries(buildQuickConfigActions(full).map((a) => [a.id, a.fields.map((f) => f.env)]));
    expect(byId.console).toEqual(["AGEZT_WEB_ADDR", "AGEZT_WEB_PASSWORD"]);
    expect(byId.external).toEqual(["AGEZT_TUNNEL", "AGEZT_WEB_PASSWORD"]);
    expect(byId.routing).toEqual(["AGEZT_RETRY_MAX"]);
  });
});

describe("one setting", () => {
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

  it("says what it is set to, and never what a secret is", () => {
    expect(configFieldValue(plain, value("AGEZT_MODEL", { set: true, value: "deepseek-chat" }))).toBe("deepseek-chat");
    expect(configFieldValue(plain, value("AGEZT_MODEL"))).toBe("Not set");
    expect(configFieldValue(plain)).toBe("Not set");
    expect(configFieldValue(secret, value("AGEZT_TOKEN", { set: true, value: "leaked" }))).toBe("Stored");
    expect(configFieldValue(secret)).toBe("Not set");
  });

  it("says why it cannot be changed here", () => {
    expect(configFieldManagedReason(plain, value("AGEZT_MODEL", { env_pinned: true }))).toBe("Set in the environment of AGEZT");
    expect(configFieldManagedReason({ ...plain, read_only: true })).toBe("Set by AGEZT itself");
    expect(configFieldManagedReason(plain)).toBeNull();
  });

  it("says when a change takes effect; an unknown answer counts as after a restart", () => {
    expect(configFieldEffect({ apply: "live" })).toBe("Takes effect at once.");
    expect(configFieldEffect({ apply: "restart" })).toMatch(/after AGEZT is started again/);
    expect(configFieldEffect({ apply: "" })).toMatch(/after AGEZT is started again/);
  });

  it("builds the config set body and the cleared toast", () => {
    expect(configSaveBody("AGEZT_MODEL", "deepseek-chat")).toEqual({
      name: "AGEZT_MODEL",
      value: "deepseek-chat",
    });
    expect(configClearedToast("Bot token")).toEqual({ text: "Bot token removed", kind: "success" });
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
      text: "Model is saved, but the environment of AGEZT sets another value, and that one counts",
      kind: "info",
    });
    expect(
      configSaveToast("Model", {
        env: "AGEZT_MODEL",
        saved: true,
        applied: "live",
        reload_error: "bad value",
      }),
    ).toEqual({ text: "Model is saved, but it could not take effect: bad value", kind: "error" });
    expect(
      configSaveToast("Model", { env: "AGEZT_MODEL", saved: true, applied: "live" }),
    ).toEqual({ text: "Model is saved and in effect", kind: "success" });
    expect(
      configSaveToast("Bot token", { env: "AGEZT_TELEGRAM_TOKEN", saved: true, applied: "restart" }),
    ).toEqual({ text: "Bot token is saved. Start AGEZT again for it to take effect.", kind: "success" });
  });
});

describe("values agents can read", () => {
  it("splits CSV on commas and whitespace, trimming and dropping blanks", () => {
    expect(splitCSV("planner,ops")).toEqual(["planner", "ops"]);
    expect(splitCSV(" planner , ops  blocked ")).toEqual(["planner", "ops", "blocked"]);
    expect(splitCSV("")).toEqual([]);
    expect(splitCSV(" , , ")).toEqual([]);
  });

  it("says which agents may ask for a value", () => {
    expect(agentConfigReaders({})).toBe("All agents");
    expect(agentConfigReaders({ allowed_agents: ["ops", "planner"] })).toBe("Only ops, planner");
    expect(agentConfigReaders({ excluded_agents: ["guest"] })).toBe("All agents but not guest");
    expect(agentConfigReaders({ allowed_agents: ["ops"], excluded_agents: ["guest"] })).toBe("Only ops but not guest");
  });

  it("knows the four kinds of value; none given counts as internal", () => {
    expect(AGENT_CONFIG_RATINGS.map((r) => r.id)).toEqual(["public", "internal", "restricted", "secret"]);
    expect(agentConfigRating("restricted").label).toBe("Ask me");
    expect(agentConfigRating(undefined).id).toBe("internal");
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

  it("asks before a value is removed and says that it is gone", () => {
    const ask = agentConfigDeleteAsk({ key: "shared/token" });
    expect(ask.title).toBe("Remove shared/token?");
    expect(ask.message).toMatch(/cannot be brought back/);
    expect(ask.danger).toBe(true);
  });
});
