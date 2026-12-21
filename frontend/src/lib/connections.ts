// Connections — the Connect › Integrations › Connections view's rules and
// view types (V2-3g-4).
//
// WHY THIS FILE EXISTS
//
// The Connections page ("what's actually wired up") carried its rules inline:
// the four section groupings and their item lists, the provider filter, the
// keyless / keyed split, the attach payloads and their validation, the custom
// provider's slug and env-name derivation and every toast. The V2 layer may
// not import a feature (R2), so those rules move UP here and BOTH shells read
// the same copy: the V2 surface (`components/v2/connect/connections.tsx`) and
// the legacy page (`features/connections/components/page.tsx`).
//
// The view types move up with the rules. They narrow the daemon's rows to the
// fields the console reads — they are NOT a second contract (the payloadtypes
// and viewtypes ratchets pin them to the generated catalog).
//
// This module is pure (no fetch, no DOM): every sentence and decision below is
// unit-testable.
import type {
  CatalogListResponseProvidersItem,
  ChannelListResponseChannelsItem,
  ConfigSetRequest,
  McpListResponseServersItem,
  NodeRegistryResponseNodesItem,
  ProviderConnectRequest,
  ProviderKeyAddRequest,
} from "@/app/api/types.generated";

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
export const CONNECTIONS_DESCRIPTION =
  "What's actually wired up — providers, channels, MCP servers, and peer nodes";
export const CONNECTIONS_TABS_LABEL = "Connections tabs";
export const CONNECTIONS_TAB_STATUS = "Status";
export const CONNECTIONS_TAB_KEYS = "Provider Keys";
export const CONNECTIONS_SECTION_PROVIDERS = "AI Providers";
export const CONNECTIONS_SECTION_CHANNELS = "Channels";
export const CONNECTIONS_SECTION_MCP = "MCP Servers";
export const CONNECTIONS_SECTION_NODES = "Nodes";
export const CONNECTIONS_LABEL_KEYED = "keyed";
export const CONNECTIONS_LABEL_LIVE = "live";
export const CONNECTIONS_LABEL_ATTACHED = "attached";
export const CONNECTIONS_LABEL_REACHABLE = "reachable";
export const CONNECTIONS_KEYS_PREAMBLE =
  "Env var names are taken from the catalog (models.dev sync) — they are the same vars the Governor's credential lookup uses, so a key attached here is a key the daemon can actually serve. Existing catalog entries are never overwritten.";
export const CONNECTIONS_FILTER_LABEL = "Filter providers";
export const CONNECTIONS_FILTER_PLACEHOLDER = "Filter providers…";
export const CONNECTIONS_REFRESH_LABEL = "Refresh";
export const CONNECTIONS_SECTION_KEYLESS = "Keyless (local runtimes)";
export const CONNECTIONS_SECTION_KEYED = "API-key providers";
export const CONNECTIONS_SECTION_CUSTOM = "Anything else";
export const CONNECTIONS_RUNTIME_KEYLESS = "local runtime · no key required";
export const CONNECTIONS_KEYED_BADGE = "keyed";
export const CONNECTIONS_API_KEY_PLACEHOLDER = "Paste API key";
export const CONNECTIONS_ENV_LABEL = "Env var";
export const CONNECTIONS_KEY_LABEL = "API key";
export const CONNECTIONS_MODEL_COUNT_SUFFIX = " models";
export const CONNECTIONS_DEFAULT_MODEL_LABEL = "Default model";
export const CONNECTIONS_MODEL_PLACEHOLDER = "model id";
export const CONNECTIONS_DEFAULT_BRAIN_LABEL = "Set as default brain";
export const CONNECTIONS_CUSTOM_DEFAULT_BRAIN_ARIA = "Set custom provider as default brain";
export const CONNECTIONS_KEYLESS_CONNECT = "Connect";
export const CONNECTIONS_KEYLESS_RECONNECT = "Reconnect";
export const CONNECTIONS_KEY_SAVE = "Save key";
export const CONNECTIONS_KEY_REPLACE = "Replace key";
export const CONNECTIONS_CUSTOM_TITLE = "Custom provider";
export const CONNECTIONS_CUSTOM_SUBTITLE = "Any OpenAI- or Anthropic-compatible API";
export const CONNECTIONS_CUSTOM_COMPAT_LABEL = "Compatibility";
export const CONNECTIONS_CUSTOM_CONNECT_ARIA = "Connect custom provider";
export const CONNECTIONS_CUSTOM_NAME_LABEL = "Provider name";
export const CONNECTIONS_CUSTOM_URL_LABEL = "Base URL";
export const CONNECTIONS_CUSTOM_ENV_LABEL = "Env var";
export const CONNECTIONS_CUSTOM_MODEL_LABEL = "Model";
export const CONNECTIONS_CUSTOM_KEY_LABEL = "API key";
export const CONNECTIONS_CUSTOM_FAMILY_OPENAI = "OpenAI";
export const CONNECTIONS_CUSTOM_FAMILY_ANTHROPIC = "Anthropic";

// ── the status tab: four sections, each a count and a capped item list ─────

type ConnectionItemTone = "good" | "warn";

/** One named thing in a section card — a provider, a channel, a server, a node. */
export interface ConnectionItem {
  key: string;
  label: string;
  tone: ConnectionItemTone;
}

/** The target a section card's action opens. */
type ConnectionSectionTarget = "keys" | "channels" | "mcp" | "config";

/** One of the four status cards. */
export interface ConnectionSection {
  id: "providers" | "channels" | "mcp" | "nodes";
  title: string;
  connected: number;
  total: number;
  connectedLabel: string;
  items: ConnectionItem[];
  emptyHint: string;
  actionLabel: string;
  target: ConnectionSectionTarget;
}

/** How many items a section card prints before it folds the rest behind a count. */
export const CONNECTIONS_VISIBLE_ITEMS = 8;

export function connectionVisibleItems(items: ConnectionItem[]): ConnectionItem[] {
  return items.slice(0, CONNECTIONS_VISIBLE_ITEMS);
}

export function connectionHasMore(items: ConnectionItem[]): boolean {
  return items.length > CONNECTIONS_VISIBLE_ITEMS;
}

export function connectionMoreLabel(items: ConnectionItem[]): string {
  return `+${items.length - CONNECTIONS_VISIBLE_ITEMS} more`;
}

/** The providers with a stored credential. Pure + unit-tested. */
export function connectionKeyed(providers: ConnectionProvider[]): ConnectionProvider[] {
  return providers.filter((p) => p.credentialed);
}

/** Channels that are live right now. Pure + unit-tested. */
export function connectionLive(rows: ConnectionChannel[]): ConnectionChannel[] {
  return rows.filter((c) => c.live);
}

/** Channels configured but not live until a restart. Pure + unit-tested. */
export function connectionRestartOnly(rows: ConnectionChannel[]): ConnectionChannel[] {
  return rows.filter((c) => c.configured && !c.live);
}

/** MCP servers attached right now. Pure + unit-tested. */
export function connectionAttached(servers: ConnectionMcp[]): ConnectionMcp[] {
  return servers.filter((s) => s.attached);
}

/** MCP servers set to auto-attach that are not attached this session. */
export function connectionEnabledOnly(servers: ConnectionMcp[]): ConnectionMcp[] {
  return servers.filter((s) => s.enabled && !s.attached);
}

/** Peer nodes answering right now. Pure + unit-tested. */
export function connectionReachable(nodes: ConnectionNode[]): ConnectionNode[] {
  return nodes.filter((n) => n.reachable);
}

/** Peer nodes that are not answering. Pure + unit-tested. */
export function connectionUnreachable(nodes: ConnectionNode[]): ConnectionNode[] {
  return nodes.filter((n) => !n.reachable);
}

// connectionSections builds the four card views from the four reads: the
// counts, the items (good = working now, warn = configured but not live), the
// empty sentence, the action label and where the action goes. The legacy page
// and the V2 surface both draw from this one list. Pure + unit-tested.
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
      title: CONNECTIONS_SECTION_PROVIDERS,
      connected: keyed.length,
      total: providers.length,
      connectedLabel: CONNECTIONS_LABEL_KEYED,
      items: keyed.map((p) => ({
        key: p.id,
        label: p.name || p.id,
        tone: "good" as const,
      })),
      emptyHint: "No provider connected",
      actionLabel: "Add provider",
      target: "keys",
    },
    {
      id: "channels",
      title: CONNECTIONS_SECTION_CHANNELS,
      connected: liveCh.length,
      total: channels.length,
      connectedLabel: CONNECTIONS_LABEL_LIVE,
      items: [
        ...liveCh.map((c) => ({
          key: c.kind,
          label: c.display || c.kind,
          tone: "good" as const,
        })),
        ...restartCh.map((c) => ({
          key: c.kind,
          label: `${c.display || c.kind} (restart to start)`,
          tone: "warn" as const,
        })),
      ],
      emptyHint: "No channel live",
      actionLabel: "Manage channels",
      target: "channels",
    },
    {
      id: "mcp",
      title: CONNECTIONS_SECTION_MCP,
      connected: attached.length,
      total: servers.length,
      connectedLabel: CONNECTIONS_LABEL_ATTACHED,
      items: [
        ...attached.map((s) => ({ key: s.name, label: s.name, tone: "good" as const })),
        ...enabledOnly.map((s) => ({
          key: s.name,
          label: `${s.name} (enabled)`,
          tone: "warn" as const,
        })),
      ],
      emptyHint: "No MCP server attached",
      actionLabel: "Manage MCP",
      target: "mcp",
    },
    {
      id: "nodes",
      title: CONNECTIONS_SECTION_NODES,
      connected: reachable.length,
      total: nodes.length,
      connectedLabel: CONNECTIONS_LABEL_REACHABLE,
      items: [
        ...reachable.map((n) => ({
          key: n.id || n.name,
          label: `${n.name}${n.local ? " (local)" : ""}`,
          tone: "good" as const,
        })),
        ...unreachable.map((n) => ({
          key: n.id || n.name,
          label: `${n.name} (${n.status || "unreachable"})`,
          tone: "warn" as const,
        })),
      ],
      emptyHint: "No peer nodes configured",
      actionLabel: "Manage nodes",
      target: "config",
    },
  ];
}

// connectionStripCounts is the one-line cockpit strip's four numbers. Pure.
export interface ConnectionStripCounts {
  providers: number;
  channels: number;
  mcp: number;
  nodes: number;
}

export function connectionStripCounts(
  cat: { providers?: ConnectionProvider[] | null },
  ch: { channels?: ConnectionChannel[] | null },
  mcp: { servers?: ConnectionMcp[] | null },
  nodeRes: { nodes?: ConnectionNode[] | null },
): ConnectionStripCounts {
  return {
    providers: (cat.providers || []).filter((p) => p.credentialed).length,
    channels: (ch.channels || []).filter((c) => c.live).length,
    mcp: (mcp.servers || []).filter((m) => m.attached).length,
    nodes: (nodeRes.nodes || []).filter((n) => n.reachable).length,
  };
}

// ── the Provider Keys tab ──────────────────────────────────────────────────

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
    return { message: `${name} is keyless — nothing to attach`, kind: "info" };
  }
  if (!f.env) return { message: "Pick an env var", kind: "error" };
  if (!f.key.trim()) return { message: "Paste a key first", kind: "error" };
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
  return asDefault ? `Keyed ${name} — now the default brain` : `Keyed ${name}`;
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
  return asDefault ? `Connected ${name} — now the default brain` : `Connected ${name}`;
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
  const q = filter.toLowerCase();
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

/** The line under a keyless provider's name: its API or the local-runtime note. */
export function connectionRuntimeLine(p: ConnectionProvider): string {
  return p.api ? p.api : CONNECTIONS_RUNTIME_KEYLESS;
}

/** The keyless row's button label: Connect, or Reconnect when already credentialed. */
export function connectionKeylessLabel(credentialed?: boolean): string {
  return credentialed ? CONNECTIONS_KEYLESS_RECONNECT : CONNECTIONS_KEYLESS_CONNECT;
}

/** The keyed row's button label: Save key, or Replace key when one is stored. */
export function connectionKeyButtonLabel(keyed?: boolean): string {
  return keyed ? CONNECTIONS_KEY_REPLACE : CONNECTIONS_KEY_SAVE;
}

/** The keyed row's button title. */
export function connectionKeyButtonTitle(name: string, keyed?: boolean): string {
  return `${keyed ? "Replace" : "Save"} ${name} key`;
}

/** The env-var label beside a key input. */
export function connectionEnvLabel(env: string): string {
  return env || "API_KEY";
}

// ── the custom provider card ───────────────────────────────────────────────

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

/** The blank custom-provider form. */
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
  return env.trim() || `${id.toUpperCase().replace(/-/g, "_")}_API_KEY`;
}

// connectionCustomProblem is the card's refusal before any request: four fields
// are required, and the env var must be UPPER_SNAKE. Null means ready to post.
export function connectionCustomProblem(state: ConnectionCustomState): string | null {
  if (!state.name.trim() || !state.api.trim() || !state.model.trim() || !state.key.trim()) {
    return "Fill name, URL, model and key";
  }
  const id = connectionCustomId(state.name);
  const env = connectionCustomEnv(id, state.env);
  if (!/^[A-Z][A-Z0-9_]*$/.test(env)) {
    return "Key env must be UPPER_SNAKE (e.g. MYPROV_API_KEY)";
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
