// The rules of the Connections page: what counts as connected, the bodies that store a key
// or connect a service, and the sentences around them. No reading and no drawing here, so
// each rule can be tested alone.
import type {
  CatalogListResponseProvidersItem,
  ChannelListResponseChannelsItem,
  ConfigSetRequest,
  McpListResponseServersItem,
  NodeRegistryResponseNodesItem,
  ProviderConnectRequest,
  ProviderKeyAddRequest,
} from "@/app/api/types.generated";
import { MODELS_WELL_KNOWN } from "@/lib/models";

// ── the daemon's rows, narrowed to what the console reads ──────────────────

export interface ConnectionProvider {
  id: CatalogListResponseProvidersItem["id"];
  name?: CatalogListResponseProvidersItem["name"];
  credentialed?: CatalogListResponseProvidersItem["credentialed"];
  env?: CatalogListResponseProvidersItem["env"];
  family?: CatalogListResponseProvidersItem["family"];
  api?: CatalogListResponseProvidersItem["api"];
  models?: CatalogListResponseProvidersItem["models"];
  model_count?: CatalogListResponseProvidersItem["model_count"];
}

export interface ConnectionChannel {
  kind: ChannelListResponseChannelsItem["kind"];
  display?: ChannelListResponseChannelsItem["display"];
  live?: ChannelListResponseChannelsItem["live"];
  configured?: ChannelListResponseChannelsItem["configured"];
}

export interface ConnectionMcp {
  name: McpListResponseServersItem["name"];
  enabled?: McpListResponseServersItem["enabled"];
  attached?: McpListResponseServersItem["attached"];
}

export interface ConnectionNode {
  id?: NodeRegistryResponseNodesItem["id"];
  name: NodeRegistryResponseNodesItem["name"];
  local?: NodeRegistryResponseNodesItem["local"];
  reachable?: NodeRegistryResponseNodesItem["reachable"];
  url?: NodeRegistryResponseNodesItem["url"];
  version?: NodeRegistryResponseNodesItem["version"];
  status?: NodeRegistryResponseNodesItem["status"];
}

// ── the copy ───────────────────────────────────────────────────────────────

export const CONNECTIONS_TITLE = "Connections";
export const CONNECTIONS_DESCRIPTION = "What AGEZT is connected to right now.";

// ── what is connected ──────────────────────────────────────────────────────

/** One named thing: a provider, a channel, a server, a computer. */
export interface ConnectionItem {
  key: string;
  label: string;
  /** What is wrong with it, as the end of a sentence that starts with its name. */
  problem?: string;
}

export interface ConnectionSection {
  id: "providers" | "channels" | "mcp" | "nodes";
  title: string;
  connected: number;
  items: ConnectionItem[];
  emptyHint: string;
  actionLabel: string;
  /** The view the action opens; "keys" is the other tab of this page. */
  target: "keys" | "channels" | "mcp" | "configcenter";
}

/** How many names stand in a row before the rest becomes a number. */
const CONNECTIONS_VISIBLE_ITEMS = 8;

/** The names of what works, as one line of text. Empty when nothing does. */
export function connectionNames(items: ConnectionItem[]): string {
  const names = items.filter((it) => !it.problem).map((it) => it.label);
  const rest = names.length - CONNECTIONS_VISIBLE_ITEMS;
  return rest > 0
    ? `${names.slice(0, CONNECTIONS_VISIBLE_ITEMS).join(", ")} and ${rest} more`
    : names.join(", ");
}

/** What does not work, one sentence for each. */
export function connectionProblems(items: ConnectionItem[]): { key: string; text: string }[] {
  return items.filter((it) => it.problem).map((it) => ({ key: it.key, text: `${it.label} ${it.problem}.` }));
}

/** The providers with a stored credential. */
export function connectionKeyed(providers: ConnectionProvider[]): ConnectionProvider[] {
  return providers.filter((p) => p.credentialed);
}

/** Channels that are live right now. */
export function connectionLive(rows: ConnectionChannel[]): ConnectionChannel[] {
  return rows.filter((c) => c.live);
}

/** Channels configured but not live until a restart. */
export function connectionRestartOnly(rows: ConnectionChannel[]): ConnectionChannel[] {
  return rows.filter((c) => c.configured && !c.live);
}

/** MCP servers attached right now. */
export function connectionAttached(servers: ConnectionMcp[]): ConnectionMcp[] {
  return servers.filter((s) => s.attached);
}

/** MCP servers set to auto-attach that are not attached this session. */
export function connectionEnabledOnly(servers: ConnectionMcp[]): ConnectionMcp[] {
  return servers.filter((s) => s.enabled && !s.attached);
}

/** Peer nodes answering right now. */
export function connectionReachable(nodes: ConnectionNode[]): ConnectionNode[] {
  return nodes.filter((n) => n.reachable);
}

/** Peer nodes that are not answering. */
export function connectionUnreachable(nodes: ConnectionNode[]): ConnectionNode[] {
  return nodes.filter((n) => !n.reachable);
}

/** The rows of the page, from the four reads. */
export function connectionSections(input: {
  providers?: ConnectionProvider[] | null;
  channels?: ConnectionChannel[] | null;
  servers?: ConnectionMcp[] | null;
  nodes?: ConnectionNode[] | null;
}): ConnectionSection[] {
  const providers = input.providers || [];
  const channels = input.channels || [];
  const servers = input.servers || [];
  const nodes = input.nodes || [];
  const keyed = connectionKeyed(providers);
  const liveCh = connectionLive(channels);
  const restartCh = connectionRestartOnly(channels);
  const attached = connectionAttached(servers);
  const enabledOnly = connectionEnabledOnly(servers);
  const reachable = connectionReachable(nodes);
  const unreachable = connectionUnreachable(nodes);
  return [
    {
      id: "providers",
      title: "AI providers",
      connected: keyed.length,
      items: keyed.map((p) => ({ key: p.id, label: p.name || p.id })),
      emptyHint: "None is ready, so your agents cannot think yet.",
      actionLabel: "Add a provider",
      target: "keys",
    },
    {
      id: "channels",
      title: "Channels",
      connected: liveCh.length,
      items: [
        ...liveCh.map((c) => ({ key: c.kind, label: c.display || c.kind })),
        ...restartCh.map((c) => ({
          key: c.kind,
          label: c.display || c.kind,
          problem: "is set up, and works after AGEZT is started again",
        })),
      ],
      emptyHint: "None is connected.",
      actionLabel: "Open Channels",
      target: "channels",
    },
    {
      id: "mcp",
      title: "MCP servers",
      connected: attached.length,
      items: [
        ...attached.map((s) => ({ key: s.name, label: s.name })),
        ...enabledOnly.map((s) => ({
          key: s.name,
          label: s.name,
          problem: "turns on when AGEZT starts, but is off now",
        })),
      ],
      emptyHint: "None is on.",
      actionLabel: "Open MCP Servers",
      target: "mcp",
    },
    {
      id: "nodes",
      title: "Computers running AGEZT",
      connected: reachable.length,
      items: [
        ...reachable.map((n) => ({
          key: n.id || n.name,
          label: n.local ? `${n.name} (this one)` : n.name,
        })),
        ...unreachable.map((n) => ({ key: n.id || n.name, label: n.name, problem: "does not answer" })),
      ],
      emptyHint: "None is set up.",
      actionLabel: "Open Config Center",
      target: "configcenter",
    },
  ];
}

// ── adding a provider ──────────────────────────────────────────────────────

/** One provider row's form state. */
export interface ConnectionKeyFormState {
  env: string;
  key: string;
  model: string;
  makeDefault: boolean;
  saving: boolean;
}

/** The seed for a provider's form: its first env, its first model, nothing typed. */
export function connectionDefaultForm(p: ConnectionProvider): ConnectionKeyFormState {
  return {
    env: p.env?.[0] || "",
    key: "",
    model: p.models?.[0]?.id || "",
    makeDefault: false,
    saving: false,
  };
}

/** A toast the form decides to show before any request goes out. */
export interface ConnectionToast {
  message: string;
  kind: "info" | "error";
}

// connectionAttachProblem is the attach form's refusal: a keyless provider has
// nothing to attach, a missing env var is an error, and an empty key is never
// sent. Null means the form is ready to post.
export function connectionAttachProblem(
  p: ConnectionProvider,
  f: { env: string; key: string },
): ConnectionToast | null {
  const name = p.name || p.id;
  if (!p.env || p.env.length === 0) {
    return { message: `${name} needs no key`, kind: "info" };
  }
  if (!f.env) return { message: "Choose which key this is", kind: "error" };
  if (!f.key.trim()) return { message: "Paste the key first", kind: "error" };
  return null;
}

/** The exact `/api/provider/keys/add` body for a catalog provider's key. */
export function connectionAttachPayload(
  p: ConnectionProvider,
  env: string,
  key: string,
): ProviderKeyAddRequest {
  return { provider: p.id, env, label: "default", value: key.trim(), active: true };
}

/** The `/api/config/set` body that makes a provider the default. */
export function connectionDefaultProviderBody(providerId: string): ConfigSetRequest {
  return { name: "AGEZT_PROVIDER", value: providerId };
}

/** The `/api/config/set` body that makes a model the default. */
export function connectionDefaultModelBody(model: string): ConfigSetRequest {
  return { name: "AGEZT_MODEL", value: model };
}

/** The toast after a key attaches: as the default brain or not. */
export function connectionKeyedToast(name: string, asDefault: boolean): string {
  return asDefault ? `${name} is ready, and your agents use it by default` : `${name} is ready`;
}

/** The `/api/provider/connect` body for a keyless local runtime. */
export function connectionKeylessPayload(p: ConnectionProvider): ProviderConnectRequest {
  return {
    id: p.id,
    name: p.name || p.id,
    api: p.api || "",
    env: "",
    model: p.models?.[0]?.id || "default",
    npm: connectionNpm(p.family),
  };
}

/** The connected toast — shared by the keyless row and the custom provider card. */
export function connectionConnectedToast(name: string, asDefault: boolean): string {
  return asDefault ? `${name} is ready, and your agents use it by default` : `${name} is ready`;
}

/** The failure toast: the provider's name, then the daemon's own sentence. */
export function connectionErrorToast(name: string, message: string): string {
  return `${name}: ${message}`;
}

// connectionFilter narrows the provider list by name or id. Pure + unit-tested.
export function connectionFilter(
  providers: ConnectionProvider[] | null,
  filter: string,
): ConnectionProvider[] {
  const list = providers || [];
  if (!filter.trim()) return list;
  const q = filter.trim().toLowerCase();
  return list.filter(
    (p) => (p.name || p.id).toLowerCase().includes(q) || p.id.toLowerCase().includes(q),
  );
}

/** Keyless providers — an empty env list means "no credentials required". */
export function connectionKeylessProviders(visible: ConnectionProvider[]): ConnectionProvider[] {
  return visible.filter((p) => !p.env || p.env.length === 0);
}

/** API-key providers — an env list means a key is needed. */
export function connectionKeyedProviders(visible: ConnectionProvider[]): ConnectionProvider[] {
  return visible.filter((p) => p.env && p.env.length > 0);
}

/** The providers with a key as the page lists them: what has a key, then the well-known
 *  ones, then the rest by name. */
export function connectionOrder(providers: ConnectionProvider[]): ConnectionProvider[] {
  const place = (p: ConnectionProvider) => {
    if (p.credentialed) return -1;
    const at = MODELS_WELL_KNOWN.indexOf(p.id);
    return at < 0 ? MODELS_WELL_KNOWN.length : at;
  };
  return [...providers].sort(
    (a, b) => place(a) - place(b) || (a.name || a.id).localeCompare(b.name || b.id),
  );
}

// ── a service that is not in the list ─────────────────────────────────────────

type ConnectionFamily = "openai-compatible" | "anthropic";

export interface ConnectionCustomState {
  name: string;
  api: string;
  env: string;
  model: string;
  key: string;
  family: ConnectionFamily;
  makeDefault: boolean;
}

/** The empty form. */
export function connectionCustomSeed(): ConnectionCustomState {
  return {
    name: "",
    api: "",
    env: "",
    model: "",
    key: "",
    family: "openai-compatible",
    makeDefault: false,
  };
}

/** The SDK package a family maps to. */
export function connectionNpm(family?: string): string {
  return family === "anthropic" ? "@ai-sdk/anthropic" : "@ai-sdk/openai-compatible";
}

/** The provider id a custom name derives: lowercase, dashes, never empty. */
export function connectionCustomId(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "custom-provider"
  );
}

/** The key's env-var name: the operator's, or derived from the id. */
export function connectionCustomEnv(id: string, env: string): string {
  const prefix = /^\d/.test(id) ? "PROVIDER_" : "";
  return env.trim() || `${prefix}${id.toUpperCase().replace(/-/g, "_")}_API_KEY`;
}

// connectionCustomProblem is the form's refusal before any request: four fields
// are required, and the env var must be UPPER_SNAKE. Null means ready to post.
export function connectionCustomProblem(state: ConnectionCustomState): string | null {
  if (!state.name.trim() || !state.api.trim() || !state.model.trim() || !state.key.trim()) {
    return "Fill in the name, the address, the model and the key";
  }
  const id = connectionCustomId(state.name);
  const env = connectionCustomEnv(id, state.env);
  if (!/^[A-Z][A-Z0-9_]*$/.test(env)) {
    return "The name of the key takes only capital letters, digits and underscores, for example MYPROV_API_KEY";
  }
  return null;
}

/** The `/api/provider/connect` body for a custom provider. */
export function connectionCustomConnectPayload(state: ConnectionCustomState): ProviderConnectRequest {
  const id = connectionCustomId(state.name);
  const env = connectionCustomEnv(id, state.env);
  return {
    id,
    name: state.name.trim(),
    npm: connectionNpm(state.family),
    api: state.api.trim(),
    env,
    model: state.model.trim(),
  };
}

/** The `/api/provider/keys/add` body for a custom provider's key. */
export function connectionCustomKeyPayload(state: ConnectionCustomState): ProviderKeyAddRequest {
  const id = connectionCustomId(state.name);
  const env = connectionCustomEnv(id, state.env);
  return { provider: id, env, label: "default", value: state.key.trim(), active: true };
}
