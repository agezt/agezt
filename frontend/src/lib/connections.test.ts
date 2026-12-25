// The rules of the Connections page: what counts as connected, the bodies that are sent, and
// the sentences. The page itself is tested in src/v2integrations.test.tsx.
import { describe, expect, it } from "vitest";
import {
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
  connectionErrorToast,
  connectionFilter,
  connectionKeyed,
  connectionKeyedProviders,
  connectionKeyedToast,
  connectionKeylessPayload,
  connectionKeylessProviders,
  connectionLive,
  connectionNpm,
  connectionReachable,
  connectionRestartOnly,
  connectionSections,
  connectionUnreachable,
  type ConnectionChannel,
  type ConnectionCustomState,
  type ConnectionMcp,
  type ConnectionNode,
  type ConnectionProvider,
  connectionNames,
  connectionProblems,
  connectionOrder,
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

describe("the lines of a row", () => {
  it("names what works, and turns the rest into a number after eight", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, label: `item${i}` }));
    expect(connectionNames(items)).toBe("item0, item1, item2, item3, item4, item5, item6, item7 and 2 more");
    expect(connectionNames(items.slice(0, 8))).not.toContain("more");
    expect(connectionNames([])).toBe("");
  });

  it("keeps what does not work out of the names and says it in a sentence", () => {
    const items = [{ key: "a", label: "Telegram" }, { key: "b", label: "IRC", problem: "does not answer" }];
    expect(connectionNames(items)).toBe("Telegram");
    expect(connectionProblems(items)).toEqual([{ key: "b", text: "IRC does not answer." }]);
  });
});

describe("connectionSections", () => {
  it("builds the four rows from the four reads", () => {
    const [prov, chan, mcp, node] = connectionSections({ providers, channels, servers, nodes });
    expect([prov.connected, chan.connected, mcp.connected, node.connected]).toEqual([1, 1, 1, 2]);
    expect(prov.items).toEqual([{ key: "deepseek", label: "DeepSeek" }]);
    expect(chan.items).toEqual([
      { key: "telegram", label: "Telegram" },
      { key: "irc", label: "IRC", problem: "is set up, and works after AGEZT is started again" },
    ]);
    expect(mcp.items).toEqual([
      { key: "fetch", label: "fetch" },
      { key: "git", label: "git", problem: "turns on when AGEZT starts, but is off now" },
    ]);
    expect(node.items).toEqual([
      { key: "n1", label: "local (this one)" },
      { key: "n2", label: "nodeB" },
      { key: "n3", label: "nodeC", problem: "does not answer" },
      { key: "nodeD", label: "nodeD", problem: "does not answer" },
    ]);
    expect([prov, chan, mcp, node].map((s) => s.target)).toEqual(["keys", "channels", "mcp", "configcenter"]);
  });

  it("falls back to the id when there is no name, and treats missing input as empty", () => {
    const [prov, chan] = connectionSections({
      providers: [{ id: "bare", credentialed: true }],
      channels: [{ kind: "irc", configured: true }],
    });
    expect(prov.items).toEqual([{ key: "bare", label: "bare" }]);
    expect(chan.items[0].label).toBe("irc");
    expect(chan.connected).toBe(0);
    for (const s of connectionSections({})) {
      expect([s.connected, s.items.length]).toEqual([0, 0]);
      expect(s.emptyHint).toMatch(/\.$/);
    }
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
      message: "Ollama needs no key",
      kind: "info",
    });
    expect(connectionAttachProblem({ id: "bare" }, { env: "", key: "x" })).toEqual({
      message: "bare needs no key",
      kind: "info",
    });
    expect(connectionAttachProblem(providers[1], { env: "", key: "x" })).toEqual({
      message: "Choose which key this is",
      kind: "error",
    });
    expect(connectionAttachProblem(providers[1], { env: "OPENAI_API_KEY", key: "   " })).toEqual({
      message: "Paste the key first",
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
    expect(connectionKeyedToast("DeepSeek", true)).toBe("DeepSeek is ready, and your agents use it by default");
    expect(connectionKeyedToast("DeepSeek", false)).toBe("DeepSeek is ready");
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
    expect(connectionConnectedToast("Ollama", false)).toBe("Ollama is ready");
    expect(connectionConnectedToast("Ollama", true)).toBe("Ollama is ready, and your agents use it by default");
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

  it("lists what has a key first, then the well-known ones, then the rest by name", () => {
    const list = ["zeta", "openai", "abc", "mine"].map((id) => ({ id, credentialed: id === "mine" }));
    expect(connectionOrder(list).map((p) => p.id)).toEqual(["mine", "openai", "abc", "zeta"]);
    // The list it was given stays as it was.
    expect(list[0].id).toBe("zeta");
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
    expect(connectionCustomProblem(connectionCustomSeed())).toBe("Fill in the name, the address, the model and the key");
    expect(connectionCustomProblem({ ...ready, name: "  " })).toBe("Fill in the name, the address, the model and the key");
    expect(connectionCustomProblem({ ...ready, api: "" })).toBe("Fill in the name, the address, the model and the key");
    expect(connectionCustomProblem({ ...ready, model: "" })).toBe("Fill in the name, the address, the model and the key");
    expect(connectionCustomProblem({ ...ready, key: "" })).toBe("Fill in the name, the address, the model and the key");
    expect(connectionCustomProblem({ ...ready, env: "lower" })).toBe(
      "The name of the key takes only capital letters, digits and underscores, for example MYPROV_API_KEY",
    );
    expect(connectionCustomProblem({ ...ready, env: "Bad-Env" })).toBe(
      "The name of the key takes only capital letters, digits and underscores, for example MYPROV_API_KEY",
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
