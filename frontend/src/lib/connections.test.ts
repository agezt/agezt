// The Connections rules — moved UP from
// `features/connections/components/page.tsx` in V2-3g-4 so BOTH shells (the V2
// surface and the legacy page) read the same copy. The surface tests are in
// `src/v2integrations.test.tsx` and
// `src/features/connections/components/Connections.test.tsx`; a second copy of
// these rules would be a second place where a key is validated, posted and
// announced.
import { describe, expect, it } from "vitest";
import {
  CONNECTIONS_API_KEY_PLACEHOLDER,
  CONNECTIONS_CUSTOM_COMPAT_LABEL,
  CONNECTIONS_CUSTOM_CONNECT_ARIA,
  CONNECTIONS_CUSTOM_DEFAULT_BRAIN_ARIA,
  CONNECTIONS_CUSTOM_ENV_LABEL,
  CONNECTIONS_CUSTOM_FAMILY_ANTHROPIC,
  CONNECTIONS_CUSTOM_FAMILY_OPENAI,
  CONNECTIONS_CUSTOM_KEY_LABEL,
  CONNECTIONS_CUSTOM_MODEL_LABEL,
  CONNECTIONS_CUSTOM_NAME_LABEL,
  CONNECTIONS_CUSTOM_SUBTITLE,
  CONNECTIONS_CUSTOM_TITLE,
  CONNECTIONS_CUSTOM_URL_LABEL,
  CONNECTIONS_DEFAULT_BRAIN_LABEL,
  CONNECTIONS_DEFAULT_MODEL_LABEL,
  CONNECTIONS_DESCRIPTION,
  CONNECTIONS_ENV_LABEL,
  CONNECTIONS_FILTER_LABEL,
  CONNECTIONS_FILTER_PLACEHOLDER,
  CONNECTIONS_KEYED_BADGE,
  CONNECTIONS_KEYS_PREAMBLE,
  CONNECTIONS_KEY_LABEL,
  CONNECTIONS_KEYLESS_CONNECT,
  CONNECTIONS_KEYLESS_RECONNECT,
  CONNECTIONS_KEY_SAVE,
  CONNECTIONS_KEY_REPLACE,
  CONNECTIONS_LABEL_ATTACHED,
  CONNECTIONS_LABEL_KEYED,
  CONNECTIONS_LABEL_LIVE,
  CONNECTIONS_LABEL_REACHABLE,
  CONNECTIONS_MODEL_COUNT_SUFFIX,
  CONNECTIONS_MODEL_PLACEHOLDER,
  CONNECTIONS_REFRESH_LABEL,
  CONNECTIONS_RUNTIME_KEYLESS,
  CONNECTIONS_SECTION_CHANNELS,
  CONNECTIONS_SECTION_CUSTOM,
  CONNECTIONS_SECTION_KEYED,
  CONNECTIONS_SECTION_KEYLESS,
  CONNECTIONS_SECTION_MCP,
  CONNECTIONS_SECTION_NODES,
  CONNECTIONS_SECTION_PROVIDERS,
  CONNECTIONS_TABS_LABEL,
  CONNECTIONS_TAB_KEYS,
  CONNECTIONS_TAB_STATUS,
  CONNECTIONS_TITLE,
  CONNECTIONS_VISIBLE_ITEMS,
  connectionAttachPayload,
  connectionAttachProblem,
  connectionAttached,
  connectionConnectedToast,
  connectionCustomConnectPayload,
  connectionCustomEnv,
  connectionCustomId,
  connectionCustomKeyPayload,
  connectionCustomProblem,
  connectionCustomSeed,
  connectionDefaultForm,
  connectionDefaultModelBody,
  connectionDefaultProviderBody,
  connectionEnabledOnly,
  connectionEnvLabel,
  connectionErrorToast,
  connectionFilter,
  connectionHasMore,
  connectionKeyButtonLabel,
  connectionKeyButtonTitle,
  connectionKeyed,
  connectionKeyedProviders,
  connectionKeyedToast,
  connectionKeylessLabel,
  connectionKeylessPayload,
  connectionKeylessProviders,
  connectionLive,
  connectionMoreLabel,
  connectionNpm,
  connectionReachable,
  connectionRestartOnly,
  connectionRuntimeLine,
  connectionSections,
  connectionStripCounts,
  connectionUnreachable,
  connectionVisibleItems,
  type ConnectionChannel,
  type ConnectionCustomState,
  type ConnectionMcp,
  type ConnectionNode,
  type ConnectionProvider,
} from "@/lib/connections";

const model = (id: string) => ({ id }) as NonNullable<ConnectionProvider["models"]>[number];

const providers: ConnectionProvider[] = [
  { id: "deepseek", name: "DeepSeek", credentialed: true, env: ["DEEPSEEK_API_KEY"], family: "openai-compatible", api: "https://api.deepseek.com", models: [model("deepseek-chat")], model_count: 1 },
  { id: "openai", name: "OpenAI", credentialed: false, env: ["OPENAI_API_KEY"], family: "openai", models: [model("gpt-4o"), model("gpt-4o-mini")], model_count: 2 },
  { id: "ollama", name: "Ollama", credentialed: false, env: [], family: "ollama", api: "http://localhost:11434/v1", models: [model("llama3.2")], model_count: 1 },
];
const channels: ConnectionChannel[] = [
  { kind: "telegram", display: "Telegram", live: true, configured: true },
  { kind: "irc", display: "IRC", live: false, configured: true },
  { kind: "slack", display: "", live: false, configured: false },
];
const servers: ConnectionMcp[] = [
  { name: "fetch", attached: true, enabled: true },
  { name: "git", attached: false, enabled: true },
  { name: "time", attached: false, enabled: false },
];
const nodes: ConnectionNode[] = [
  { id: "n1", name: "local", local: true, reachable: true },
  { id: "n2", name: "nodeB", reachable: true },
  { id: "n3", name: "nodeC", reachable: false, status: "offline" },
  { name: "nodeD", reachable: false },
];

describe("the copy constants", () => {
  it("carries the one-copy words both shells read", () => {
    expect(CONNECTIONS_TITLE).toBe("Connections");
    expect(CONNECTIONS_DESCRIPTION).toBe(
      "What's actually wired up — providers, channels, MCP servers, and peer nodes",
    );
    expect(CONNECTIONS_TABS_LABEL).toBe("Connections tabs");
    expect(CONNECTIONS_TAB_STATUS).toBe("Status");
    expect(CONNECTIONS_TAB_KEYS).toBe("Provider Keys");
    expect(CONNECTIONS_SECTION_PROVIDERS).toBe("AI Providers");
    expect(CONNECTIONS_SECTION_CHANNELS).toBe("Channels");
    expect(CONNECTIONS_SECTION_MCP).toBe("MCP Servers");
    expect(CONNECTIONS_SECTION_NODES).toBe("Nodes");
    expect(CONNECTIONS_LABEL_KEYED).toBe("keyed");
    expect(CONNECTIONS_LABEL_LIVE).toBe("live");
    expect(CONNECTIONS_LABEL_ATTACHED).toBe("attached");
    expect(CONNECTIONS_LABEL_REACHABLE).toBe("reachable");
    expect(CONNECTIONS_KEYS_PREAMBLE).toContain("models.dev");
    expect(CONNECTIONS_FILTER_LABEL).toBe("Filter providers");
    expect(CONNECTIONS_FILTER_PLACEHOLDER).toBe("Filter providers…");
    expect(CONNECTIONS_REFRESH_LABEL).toBe("Refresh");
    expect(CONNECTIONS_SECTION_KEYLESS).toBe("Keyless (local runtimes)");
    expect(CONNECTIONS_SECTION_KEYED).toBe("API-key providers");
    expect(CONNECTIONS_SECTION_CUSTOM).toBe("Anything else");
    expect(CONNECTIONS_RUNTIME_KEYLESS).toBe("local runtime · no key required");
    expect(CONNECTIONS_KEYED_BADGE).toBe("keyed");
    expect(CONNECTIONS_API_KEY_PLACEHOLDER).toBe("Paste API key");
    expect(CONNECTIONS_ENV_LABEL).toBe("Env var");
    expect(CONNECTIONS_KEY_LABEL).toBe("API key");
    expect(CONNECTIONS_MODEL_COUNT_SUFFIX).toBe(" models");
    expect(CONNECTIONS_DEFAULT_MODEL_LABEL).toBe("Default model");
    expect(CONNECTIONS_MODEL_PLACEHOLDER).toBe("model id");
    expect(CONNECTIONS_DEFAULT_BRAIN_LABEL).toBe("Set as default brain");
    expect(CONNECTIONS_CUSTOM_DEFAULT_BRAIN_ARIA).toBe("Set custom provider as default brain");
    expect(CONNECTIONS_KEYLESS_CONNECT).toBe("Connect");
    expect(CONNECTIONS_KEYLESS_RECONNECT).toBe("Reconnect");
    expect(CONNECTIONS_KEY_SAVE).toBe("Save key");
    expect(CONNECTIONS_KEY_REPLACE).toBe("Replace key");
    expect(CONNECTIONS_CUSTOM_TITLE).toBe("Custom provider");
    expect(CONNECTIONS_CUSTOM_SUBTITLE).toBe("Any OpenAI- or Anthropic-compatible API");
    expect(CONNECTIONS_CUSTOM_COMPAT_LABEL).toBe("Compatibility");
    expect(CONNECTIONS_CUSTOM_CONNECT_ARIA).toBe("Connect custom provider");
    expect(CONNECTIONS_CUSTOM_NAME_LABEL).toBe("Provider name");
    expect(CONNECTIONS_CUSTOM_URL_LABEL).toBe("Base URL");
    expect(CONNECTIONS_CUSTOM_ENV_LABEL).toBe("Env var");
    expect(CONNECTIONS_CUSTOM_MODEL_LABEL).toBe("Model");
    expect(CONNECTIONS_CUSTOM_KEY_LABEL).toBe("API key");
    expect(CONNECTIONS_CUSTOM_FAMILY_OPENAI).toBe("OpenAI");
    expect(CONNECTIONS_CUSTOM_FAMILY_ANTHROPIC).toBe("Anthropic");
  });
});

describe("the section predicates", () => {
  it("filters providers, channels, agents and nodes by their live predicate", () => {
    expect(connectionKeyed(providers).map((p) => p.id)).toEqual(["deepseek"]);
    expect(connectionLive(channels).map((c) => c.kind)).toEqual(["telegram"]);
    expect(connectionRestartOnly(channels).map((c) => c.kind)).toEqual(["irc"]);
    expect(connectionAttached(servers).map((s) => s.name)).toEqual(["fetch"]);
    expect(connectionEnabledOnly(servers).map((s) => s.name)).toEqual(["git"]);
    expect(connectionReachable(nodes).map((n) => n.name)).toEqual(["local", "nodeB"]);
    expect(connectionUnreachable(nodes).map((n) => n.name)).toEqual(["nodeC", "nodeD"]);
  });
});

describe("the capped item list", () => {
  it("shows at most 8 items, folds the rest behind +N more", () => {
    expect(CONNECTIONS_VISIBLE_ITEMS).toBe(8);
    const items = Array.from({ length: 10 }, (_, i) => ({
      key: `k${i}`,
      label: `item${i}`,
      tone: "good" as const,
    }));
    expect(connectionVisibleItems(items)).toHaveLength(8);
    expect(connectionVisibleItems(items)[7].label).toBe("item7");
    expect(connectionHasMore(items)).toBe(true);
    expect(connectionMoreLabel(items)).toBe("+2 more");
    expect(connectionHasMore(items.slice(0, 8))).toBe(false);
    expect(connectionVisibleItems(items.slice(0, 3))).toHaveLength(3);
  });
});

describe("connectionSections", () => {
  it("builds the four cards from the four reads", () => {
    const [prov, chan, mcp, node] = connectionSections({ providers, channels, servers, nodes });
    expect(prov).toEqual({
      id: "providers",
      title: "AI Providers",
      connected: 1,
      total: 3,
      connectedLabel: "keyed",
      items: [{ key: "deepseek", label: "DeepSeek", tone: "good" }],
      emptyHint: "No provider connected",
      actionLabel: "Add provider",
      target: "keys",
    });
    expect(chan.connected).toBe(1);
    expect(chan.total).toBe(3);
    expect(chan.connectedLabel).toBe("live");
    expect(chan.items).toEqual([
      { key: "telegram", label: "Telegram", tone: "good" },
      { key: "irc", label: "IRC (restart to start)", tone: "warn" },
    ]);
    expect(chan.emptyHint).toBe("No channel live");
    expect(chan.actionLabel).toBe("Manage channels");
    expect(chan.target).toBe("channels");

    expect(mcp.connected).toBe(1);
    expect(mcp.total).toBe(3);
    expect(mcp.connectedLabel).toBe("attached");
    expect(mcp.items).toEqual([
      { key: "fetch", label: "fetch", tone: "good" },
      { key: "git", label: "git (enabled)", tone: "warn" },
    ]);
    expect(mcp.emptyHint).toBe("No MCP server attached");
    expect(mcp.actionLabel).toBe("Manage MCP");
    expect(mcp.target).toBe("mcp");

    expect(node.connected).toBe(2);
    expect(node.total).toBe(4);
    expect(node.connectedLabel).toBe("reachable");
    expect(node.items).toEqual([
      { key: "n1", label: "local (local)", tone: "good" },
      { key: "n2", label: "nodeB", tone: "good" },
      { key: "n3", label: "nodeC (offline)", tone: "warn" },
      { key: "nodeD", label: "nodeD (unreachable)", tone: "warn" },
    ]);
    expect(node.emptyHint).toBe("No peer nodes configured");
    expect(node.actionLabel).toBe("Manage nodes");
    expect(node.target).toBe("config");
  });

  it("falls back to the id when a provider has no name and treats missing input as empty", () => {
    const [prov, chan, mcp, node] = connectionSections({
      providers: [{ id: "bare", credentialed: true }],
      channels: [{ kind: "irc", configured: true }],
      servers: [{ name: "s", attached: true }],
      nodes: [{ name: "only" }],
    });
    expect(prov.items).toEqual([{ key: "bare", label: "bare", tone: "good" }]);
    expect(prov.total).toBe(1);
    expect(prov.connected).toBe(1);
    // the channel item falls back to the kind in the label
    expect(chan.items).toEqual([{ key: "irc", label: "irc (restart to start)", tone: "warn" }]);
    expect(chan.connected).toBe(0);
    expect(chan.total).toBe(1);
    expect(mcp.items).toEqual([{ key: "s", label: "s", tone: "good" }]);
    expect(node.items).toEqual([{ key: "only", label: "only (unreachable)", tone: "warn" }]);

    const empty = connectionSections({});
    expect(empty.map((s) => [s.connected, s.total, s.items.length])).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]);
    expect(empty.map((s) => s.emptyHint)).toEqual([
      "No provider connected",
      "No channel live",
      "No MCP server attached",
      "No peer nodes configured",
    ]);
  });
});

describe("connectionStripCounts", () => {
  it("counts the cockpit strip's four live numbers", () => {
    expect(connectionStripCounts({ providers }, { channels }, { servers }, { nodes })).toEqual({
      providers: 1,
      channels: 1,
      mcp: 1,
      nodes: 2,
    });
    expect(connectionStripCounts({}, {}, {}, {})).toEqual({
      providers: 0,
      channels: 0,
      mcp: 0,
      nodes: 0,
    });
  });
});

describe("the key form and its payloads", () => {
  it("seeds the form from the provider's first env and first model", () => {
    expect(connectionDefaultForm(providers[1])).toEqual({
      env: "OPENAI_API_KEY",
      key: "",
      model: "gpt-4o",
      makeDefault: false,
      saving: false,
    });
    expect(connectionDefaultForm({ id: "bare" })).toEqual({
      env: "",
      key: "",
      model: "",
      makeDefault: false,
      saving: false,
    });
  });

  it("refuses a keyless provider, a missing env, and an empty key", () => {
    expect(connectionAttachProblem(providers[2], { env: "", key: "x" })).toEqual({
      message: "Ollama is keyless — nothing to attach",
      kind: "info",
    });
    expect(connectionAttachProblem({ id: "bare" }, { env: "", key: "x" })).toEqual({
      message: "bare is keyless — nothing to attach",
      kind: "info",
    });
    expect(connectionAttachProblem(providers[1], { env: "", key: "x" })).toEqual({
      message: "Pick an env var",
      kind: "error",
    });
    expect(connectionAttachProblem(providers[1], { env: "OPENAI_API_KEY", key: "   " })).toEqual({
      message: "Paste a key first",
      kind: "error",
    });
    expect(connectionAttachProblem(providers[1], { env: "OPENAI_API_KEY", key: " sk-test " })).toBeNull();
  });

  it("builds the exact keys/add payload and the default-config bodies", () => {
    expect(connectionAttachPayload(providers[1], "OPENAI_API_KEY", "  sk-test  ")).toEqual({
      provider: "openai",
      env: "OPENAI_API_KEY",
      label: "default",
      value: "sk-test",
      active: true,
    });
    expect(connectionDefaultProviderBody("openai")).toEqual({ name: "AGEZT_PROVIDER", value: "openai" });
    expect(connectionDefaultModelBody("gpt-4o-mini")).toEqual({ name: "AGEZT_MODEL", value: "gpt-4o-mini" });
  });

  it("announces a keyed provider as default or not", () => {
    expect(connectionKeyedToast("DeepSeek", true)).toBe("Keyed DeepSeek — now the default brain");
    expect(connectionKeyedToast("DeepSeek", false)).toBe("Keyed DeepSeek");
  });

  it("builds the keyless connect payload from the provider's catalog row", () => {
    expect(connectionKeylessPayload(providers[2])).toEqual({
      id: "ollama",
      name: "Ollama",
      api: "http://localhost:11434/v1",
      env: "",
      model: "llama3.2",
      npm: "@ai-sdk/openai-compatible",
    });
    expect(
      connectionKeylessPayload({ id: "local", family: "anthropic", models: [model("claude")] }),
    ).toEqual({
      id: "local",
      name: "local",
      api: "",
      env: "",
      model: "claude",
      npm: "@ai-sdk/anthropic",
    });
    expect(connectionKeylessPayload({ id: "local" }).model).toBe("default");
  });

  it("announces connect success or failure with the provider's name", () => {
    expect(connectionConnectedToast("Ollama", false)).toBe("Connected Ollama");
    expect(connectionConnectedToast("Ollama", true)).toBe("Connected Ollama — now the default brain");
    expect(connectionErrorToast("Ollama", "boom")).toBe("Ollama: boom");
  });
});

describe("the provider filter and split", () => {
  it("narrows by name or id, case-insensitively, and ignores blank filters", () => {
    expect(connectionFilter(providers, "")).toHaveLength(3);
    expect(connectionFilter(providers, "   ")).toHaveLength(3);
    expect(connectionFilter(null, "")).toEqual([]);
    expect(connectionFilter(providers, "OPEN").map((p) => p.id)).toEqual(["openai"]);
    expect(connectionFilter(providers, "deepseek").map((p) => p.id)).toEqual(["deepseek"]);
    expect(connectionFilter(providers, "oll").map((p) => p.id)).toEqual(["ollama"]);
    expect(connectionFilter([{ id: "weird-name", name: "Nice" }], "nice")).toHaveLength(1);
    expect(connectionFilter([{ id: "weird-name", name: "Nice" }], "weird")).toHaveLength(1);
  });

  it("splits keyless from keyed by whether env carries a name", () => {
    expect(connectionKeylessProviders(providers).map((p) => p.id)).toEqual(["ollama"]);
    expect(connectionKeyedProviders(providers).map((p) => p.id)).toEqual(["deepseek", "openai"]);
    expect(connectionKeylessProviders([{ id: "none" }]).map((p) => p.id)).toEqual(["none"]);
  });

  it("prints the runtime line, the labels and the titles", () => {
    expect(connectionRuntimeLine(providers[2])).toBe("http://localhost:11434/v1");
    expect(connectionRuntimeLine({ id: "x" })).toBe("local runtime · no key required");
    expect(connectionKeylessLabel(false)).toBe("Connect");
    expect(connectionKeylessLabel(true)).toBe("Reconnect");
    expect(connectionKeylessLabel(undefined)).toBe("Connect");
    expect(connectionKeyButtonLabel(false)).toBe("Save key");
    expect(connectionKeyButtonLabel(true)).toBe("Replace key");
    expect(connectionKeyButtonLabel(undefined)).toBe("Save key");
    expect(connectionKeyButtonTitle("OpenAI", false)).toBe("Save OpenAI key");
    expect(connectionKeyButtonTitle("OpenAI", true)).toBe("Replace OpenAI key");
    expect(connectionEnvLabel("OPENAI_API_KEY")).toBe("OPENAI_API_KEY");
    expect(connectionEnvLabel("")).toBe("API_KEY");
  });
});

describe("the custom provider card's rules", () => {
  const ready: ConnectionCustomState = {
    name: " My Prov ",
    api: " https://api.myprov.test/v1 ",
    env: "",
    model: " my-model ",
    key: " sk-custom ",
    family: "openai-compatible",
    makeDefault: false,
  };

  it("seeds a blank form", () => {
    expect(connectionCustomSeed()).toEqual({
      name: "",
      api: "",
      env: "",
      model: "",
      key: "",
      family: "openai-compatible",
      makeDefault: false,
    });
  });

  it("maps the family to the SDK package", () => {
    expect(connectionNpm("anthropic")).toBe("@ai-sdk/anthropic");
    expect(connectionNpm("openai-compatible")).toBe("@ai-sdk/openai-compatible");
    expect(connectionNpm(undefined)).toBe("@ai-sdk/openai-compatible");
  });

  it("derives the id slug and never returns empty", () => {
    expect(connectionCustomId("My Prov")).toBe("my-prov");
    expect(connectionCustomId("  --Weird__Name!! ")).toBe("weird-name");
    expect(connectionCustomId("")).toBe("custom-provider");
    expect(connectionCustomId("!!!")).toBe("custom-provider");
  });

  it("derives the env var name: the operator's or ID_API_KEY", () => {
    expect(connectionCustomEnv("my-prov", "")).toBe("MY_PROV_API_KEY");
    expect(connectionCustomEnv("my-prov", "   ")).toBe("MY_PROV_API_KEY");
    expect(connectionCustomEnv("my-prov", "  CUSTOM_KEY  ")).toBe("CUSTOM_KEY");
  });

  it("names the first missing field, then an invalid env var, then null", () => {
    expect(connectionCustomProblem(connectionCustomSeed())).toBe("Fill name, URL, model and key");
    expect(connectionCustomProblem({ ...ready, name: "  " })).toBe("Fill name, URL, model and key");
    expect(connectionCustomProblem({ ...ready, api: "" })).toBe("Fill name, URL, model and key");
    expect(connectionCustomProblem({ ...ready, model: "" })).toBe("Fill name, URL, model and key");
    expect(connectionCustomProblem({ ...ready, key: "" })).toBe("Fill name, URL, model and key");
    expect(connectionCustomProblem({ ...ready, env: "lower" })).toBe(
      "Key env must be UPPER_SNAKE (e.g. MYPROV_API_KEY)",
    );
    expect(connectionCustomProblem({ ...ready, env: "Bad-Env" })).toBe(
      "Key env must be UPPER_SNAKE (e.g. MYPROV_API_KEY)",
    );
    expect(connectionCustomProblem(ready)).toBeNull();
    expect(connectionCustomProblem({ ...ready, env: " CUSTOM_KEY " })).toBeNull();
  });

  it("builds the exact connect and keys/add payloads, trimmed, derived env", () => {
    expect(connectionCustomConnectPayload(ready)).toEqual({
      id: "my-prov",
      name: "My Prov",
      npm: "@ai-sdk/openai-compatible",
      api: "https://api.myprov.test/v1",
      env: "MY_PROV_API_KEY",
      model: "my-model",
    });
    expect(connectionCustomKeyPayload(ready)).toEqual({
      provider: "my-prov",
      env: "MY_PROV_API_KEY",
      label: "default",
      value: "sk-custom",
      active: true,
    });
    expect(connectionCustomConnectPayload({ ...ready, family: "anthropic", env: "X_KEY" })).toEqual({
      id: "my-prov",
      name: "My Prov",
      npm: "@ai-sdk/anthropic",
      api: "https://api.myprov.test/v1",
      env: "X_KEY",
      model: "my-model",
    });
  });
});
