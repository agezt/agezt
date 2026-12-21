// MCP servers — the Connect › Integrations › MCP Servers view's rules, view
// types and preset catalogue (V2-3g-4).
//
// WHY THIS FILE EXISTS
//
// The MCP page carried every rule inline: the server-name rule, the args /
// tool-list / env / header parsers, the URL check, the preset catalogue and
// its filter, the census, the attach / detach / remove asks, the register
// form's payload and every toast. The V2 layer may not import a feature (R2),
// so those rules move UP here and BOTH shells read the same copy: the V2
// surface (`components/v2/connect/mcp.tsx`), the shared register dialog
// (`components/v2/connect/mcp-dialogs.tsx`) and the legacy page
// (`features/mcp/components/page.tsx`).
//
// The view types move up with the rules from `features/mcp/components/types.ts`
// (which is gone). `MCPServer` narrows the daemon's `/api/mcp` row to the
// fields the console reads — it is NOT a second contract (the payloadtypes and
// viewtypes ratchets pin them to the generated catalog).
//
// This module is pure (no fetch, no DOM): every sentence and decision below is
// unit-testable.
import type {
  McpAddRequest,
  McpListResponseServersItem,
} from "@/app/api/types.generated";

// ── the daemon's rows, narrowed to what the console reads ──────────────────

export interface MCPServer {
  id: McpListResponseServersItem["id"];
  name: McpListResponseServersItem["name"];
  command?: McpListResponseServersItem["command"];
  args?: McpListResponseServersItem["args"];
  // url + transport: remote (Streamable HTTP) servers (M904). transport is
  // "stdio" | "http"; url is set only for http.
  url?: McpListResponseServersItem["url"];
  transport?: McpListResponseServersItem["transport"];
  enabled?: McpListResponseServersItem["enabled"];
  description?: McpListResponseServersItem["description"];
  attached?: McpListResponseServersItem["attached"];
  tool_count?: McpListResponseServersItem["tool_count"];
  // env values are redacted by the backend; only the key names come back (M898).
  env_keys?: McpListResponseServersItem["env_keys"];
  // header values are redacted too; only the names come back for remote servers (M904).
  header_keys?: McpListResponseServersItem["header_keys"];
  // tool_allow: optional per-server allowlist of tool names to expose (M899).
  tool_allow?: McpListResponseServersItem["tool_allow"];
  // lazy: collapse this server's tools into one mcp_<name> dispatcher (M906).
  lazy?: McpListResponseServersItem["lazy"];
}

// CatalogCategory groups the (now ~40-entry) gallery so the operator can browse
// by intent instead of scrolling one flat grid (M912).

export type CatalogCategory = "core" | "web" | "data" | "dev" | "apps";

export interface CatalogEntry {
  name: string;
  category: CatalogCategory;
  // command/args: a stdio preset. url/headers: a remote (http) preset (M904).
  // Exactly one shape is set per entry.
  command?: string;
  args?: string;
  url?: string;
  description: string;
  needs?: string;
  // env: names of environment variables this server needs — prefilled (with
  // blank values) into the register form's env field for the operator to fill.
  env?: string[];
  // headers: names of HTTP headers a remote preset needs — prefilled (with blank
  // values, "Name: ") into the register form's headers field.
  headers?: string[];
}

export const CATEGORY_LABELS: Record<CatalogCategory, string> = {
  core: "Core",
  web: "Web & search",
  data: "Databases",
  dev: "Dev & cloud",
  apps: "Apps & docs",
};

// ── the rules (moved verbatim from features/mcp/components/page.tsx) ───────

// serverNameOk mirrors the kernel's mcp name rule: lowercase letter first,
// then letters/digits, ≤16 — deliberately NO underscore/dash, because the
// name is parsed out of mcp_<name>_<tool> by the policy mapper. Pure +
// unit-tested.
export function serverNameOk(s: string): boolean {
  return /^[a-z][a-z0-9]{0,15}$/.test(s);
}

// splitArgs turns the form's one-line args field into the wire list:
// whitespace-separated, blanks dropped. Pure + unit-tested.
export function splitArgs(s: string): string[] {
  return s.split(/\s+/).filter(Boolean);
}

// splitTools turns the form's tool-allowlist field into the wire list:
// split on whitespace or commas, blanks dropped. Pure + unit-tested (M899).
export function splitTools(s: string): string[] {
  return (s || "").split(/[\s,]+/).filter(Boolean);
}

// parseEnv turns the form's "KEY=value" lines into the wire env map (M898).
// Blank lines and lines without "=" are dropped; the value keeps any later "="
// (e.g. a base64 token). Pure + unit-tested.
export function parseEnv(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of (s || "").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq <= 0) continue;
    const key = t.slice(0, eq).trim();
    if (key) out[key] = t.slice(eq + 1).trim();
  }
  return out;
}

// parseHeaders turns the form's "Name: value" lines into the wire header map for
// a remote server (M904) — e.g. "Authorization: Bearer ...". Blank/"#" lines and
// lines without ":" are dropped; the value keeps any later ":". Pure + tested.
export function parseHeaders(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of (s || "").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const c = t.indexOf(":");
    if (c <= 0) continue;
    const key = t.slice(0, c).trim();
    if (key) out[key] = t.slice(c + 1).trim();
  }
  return out;
}

// urlOk is a light client-side check mirroring the kernel: http(s) with a host.
// The server re-validates; this just keeps the Register button honest. Pure.
export function urlOk(s: string): boolean {
  try {
    const u = new URL((s || "").trim());
    return (u.protocol === "http:" || u.protocol === "https:") && u.host !== "";
  } catch {
    return false;
  }
}

// transportOf reports a catalog entry's transport from its shape. Pure + tested.
export function transportOf(e: CatalogEntry): "stdio" | "http" {
  return e.url ? "http" : "stdio";
}

// filterCatalog narrows the gallery by category chip and a free-text query over
// name + description (M912). Pure + unit-tested.
export function filterCatalog(
  entries: CatalogEntry[],
  cat: CatalogCategory | "all",
  query: string,
): CatalogEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter(
    (e) =>
      (cat === "all" || e.category === cat) &&
      (q === "" || e.name.includes(q) || e.description.toLowerCase().includes(q)),
  );
}

// mcpCatalogCats is the category chip row: "All" first, then every category
// with its count. Pure + unit-tested.
export interface McpCatalogCat {
  id: CatalogCategory | "all";
  label: string;
  count: number;
}

export function mcpCatalogCats(entries: CatalogEntry[]): McpCatalogCat[] {
  return [
    { id: "all" as const, label: "All", count: entries.length },
    ...(Object.keys(CATEGORY_LABELS) as CatalogCategory[]).map((c) => ({
      id: c,
      label: CATEGORY_LABELS[c],
      count: entries.filter((e) => e.category === c).length,
    })),
  ];
}

// ── the copy ───────────────────────────────────────────────────────────────

export const MCP_TITLE = "MCP Servers";
export const MCP_DESCRIPTION = "self-install Model Context Protocol servers";
export const MCP_REFRESH_LABEL = "Refresh";
export const MCP_CATALOG_BUTTON = "Popular servers";
export const MCP_REGISTER_BUTTON = "Register server";
export const MCP_HOW_ATTACH_TITLE = "How MCP attach works";
export const MCP_HOW_ATTACH =
  "Attach a Model Context Protocol server and its tools go live for every run as mcp_<name>_<tool> — no restart. The spawned process gets a scrubbed environment (no secrets), calls are policy-gated, and detach is the kill switch. Enabled servers auto-attach when the daemon starts.";
export const MCP_EMPTY_TITLE = "No MCP servers yet";
export const MCP_EMPTY_HINT =
  'Register one here (e.g. command "npx", args "-y @modelcontextprotocol/server-everything"), or let an agent install its own with the mcp tool.';
export const MCP_CATALOG_HINT =
  "Popular MCP servers — pick one to prefill the form, then adjust any path or credential and register. Most run via npx/uvx (Node/Python must be installed).";
export const MCP_CATALOG_NOTE =
  "Note: servers marked “needs … (env)” get the secret injected only into that server’s process via the env field — the rest of the environment stays scrubbed. “Use” prefills the key names so you just paste the value.";
export const MCP_CATALOG_SEARCH_LABEL = "Search catalog";
export const MCP_CATALOG_SEARCH_PLACEHOLDER = "search servers…";
export const MCP_CATALOG_FILTER_LABEL = "Filter the MCP catalog by category";
export const MCP_TRANSPORT_STDIO = "stdio";
export const MCP_CATALOG_REMOTE_BADGE = "remote";
export const MCP_CATALOG_ADDED_BADGE = "added";
export const MCP_CATALOG_USE = "Use";
export const MCP_NEEDS_PREFIX = "needs: ";
export const MCP_DETAILS_LABEL = "Details";
export const MCP_BADGE_REGISTERED = "registered";
export const MCP_BADGE_AUTO_ATTACH = "auto-attach";
export const MCP_BADGE_LAZY = "lazy";
export const MCP_BADGE_LAZY_TITLE = "Tools collapsed into one mcp_<name> dispatcher";
export const MCP_ENV_PREFIX = "env: ";
export const MCP_HEADERS_PREFIX = "headers: ";
export const MCP_TOOLS_PREFIX = "tools: ";
export const MCP_TOOLS_TITLE = "Only these tools are exposed to runs";
export const MCP_LIST_LABEL = "MCP servers";

export function mcpCatalogEmpty(query: string): string {
  return `No presets match “${query.trim()}”.`;
}

// mcpCensus is the one-line page subtitle: servers registered and how many are
// attached right now. Pure + unit-tested.
export function mcpCensus(servers: MCPServer[]): string {
  const attached = servers.filter((s) => s.attached).length;
  return `${servers.length} server(s) · ${attached} attached`;
}

// mcpAttachedBadge is the attached badge's label; a missing tool count reads 0.
export function mcpAttachedBadge(toolCount?: number): string {
  return `attached · ${toolCount ?? 0} tools`;
}

// mcpCommandLine is the one-line launch line shown for a server: the URL for a
// remote server, the command + args for a stdio one. Pure + unit-tested.
export function mcpCommandLine(s: MCPServer): string {
  if (s.transport === "http") return s.url || "";
  const args = s.args || [];
  return `${s.command || ""}${args.length > 0 ? " " + args.join(" ") : ""}`;
}

// ── the actions: what each button is, what it asks and what it says ────────

export function mcpAriaAttach(name: string): string {
  return `Attach ${name}`;
}
export function mcpAriaDetach(name: string): string {
  return `Detach ${name}`;
}
export function mcpAriaRemove(name: string): string {
  return `Remove ${name}`;
}
export function mcpAriaEnable(name: string, enabled?: boolean): string {
  return enabled ? `Disable auto-attach for ${name}` : `Enable auto-attach for ${name}`;
}
export function mcpEnableTitle(enabled?: boolean): string {
  return enabled ? "Auto-attach at daemon start: ON" : "Auto-attach at daemon start: OFF";
}

export interface McpConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
}

// mcpAttachConfirm is the attach ask: the confirm names the exact process (or
// endpoint) the daemon will start and the tool prefix it exposes.
export function mcpAttachConfirm(s: MCPServer): McpConfirm {
  return {
    title: `Attach ${s.name}?`,
    message:
      s.transport === "http"
        ? `The daemon connects to "${s.url || ""}" now (Streamable HTTP); every run will be offered its tools as mcp_${s.name}_<tool>.`
        : `The daemon spawns "${s.command || ""}" now; every run will be offered its tools as mcp_${s.name}_<tool>. The process gets a scrubbed environment.`,
    confirmLabel: "Attach",
  };
}

export function mcpDetachConfirm(name: string): McpConfirm {
  return {
    title: `Detach ${name}?`,
    message:
      "The server process stops and its tools vanish from the next run. You can re-attach later.",
    confirmLabel: "Detach",
    danger: true,
  };
}

export function mcpRemoveConfirm(name: string): McpConfirm {
  return {
    title: `Remove server ${name}?`,
    message:
      "It is detached first if live, then the registration is deleted. Past activity stays in the journal.",
    confirmLabel: "Remove",
    danger: true,
  };
}

// mcpAttachToast counts the tools the attach answered with — the daemon's
// reply is the only honest source for the number.
export function mcpAttachToast(name: string, res: unknown): string {
  const tools = (res as { tools?: unknown[] } | null)?.tools || [];
  return `${name} attached — ${tools.length} tool(s) live`;
}

export function mcpDetachToast(name: string): string {
  return `${name} detached`;
}

export function mcpRemoveToast(name: string): string {
  return `${name} removed`;
}

export function mcpEnableToast(name: string, enabled: boolean): string {
  return enabled ? `${name} will auto-attach at start` : `${name} will not auto-attach at start`;
}

export function mcpCreatedToast(name: string): string {
  return `server ${name} registered — attach it to make its tools callable`;
}

// ── the register form's rules ──────────────────────────────────────────────

export const MCP_FORM_TRANSPORT_LABEL = "Transport";
export const MCP_FORM_REMOTE_LABEL = "Remote (HTTP)";
export const MCP_FORM_STDIO_LABEL = "Local (stdio)";
export const MCP_FORM_NAME_LABEL = "Server name";
export const MCP_FORM_NAME_HELP =
  "Permanent handle (lowercase letters/digits); its tools appear as mcp_<name>_<tool>.";
export const MCP_FORM_NAME_PLACEHOLDER = "e.g. everything";
export const MCP_FORM_URL_LABEL = "Server URL";
export const MCP_FORM_URL_HELP = "The remote MCP endpoint (Streamable HTTP).";
export const MCP_FORM_URL_PLACEHOLDER = "https://api.example.com/mcp";
export const MCP_FORM_COMMAND_LABEL = "Server command";
export const MCP_FORM_COMMAND_HELP = "The stdio MCP server executable.";
export const MCP_FORM_COMMAND_PLACEHOLDER = "e.g. npx";
export const MCP_FORM_ARGS_LABEL = "Server arguments";
export const MCP_FORM_ARGS_HELP = "Space-separated.";
export const MCP_FORM_ARGS_PLACEHOLDER = "-y @modelcontextprotocol/server-everything";
export const MCP_FORM_DESCRIPTION_LABEL = "Server description";
export const MCP_FORM_DESCRIPTION_HELP = "Optional.";
export const MCP_FORM_DESCRIPTION_PLACEHOLDER = "what this server provides";
export const MCP_FORM_ADVANCED_LABEL = "Advanced guardrails";
export const MCP_FORM_HEADERS_LABEL = "Server headers";
export const MCP_FORM_HEADERS_HELP = "Name: value lines, e.g. Authorization: Bearer ...";
export const MCP_FORM_HEADERS_PLACEHOLDER = "Authorization: Bearer ...";
export const MCP_FORM_ENV_LABEL = "Server environment";
export const MCP_FORM_ENV_HELP = "KEY=value lines; the secret enters only this server's process.";
export const MCP_FORM_ENV_PLACEHOLDER = "GITHUB_PERSONAL_ACCESS_TOKEN=ghp_...";
export const MCP_FORM_TOOL_ALLOW_LABEL = "Server tool allowlist";
export const MCP_FORM_TOOL_ALLOW_HELP = "Only these tools are exposed to runs.";
export const MCP_FORM_TOOL_ALLOW_PLACEHOLDER = "create_issue search_code";
export const MCP_FORM_LAZY_LABEL = "Lazy dispatcher";
export const MCP_FORM_CANCEL_LABEL = "Cancel";
export const MCP_FORM_DIALOG_DESCRIPTION =
  "Register a Model Context Protocol server — attach it afterwards to make its tools callable.";
export const MCP_FORM_DIALOG_FALLBACK_TITLE = "Register MCP server";

/** The form's state: every field is a string the operator typed. */
export type McpFormState = Record<string, string>;

/** mcpFormRemote reads the transport toggle; anything but "http" is stdio. */
export function mcpFormRemote(state: McpFormState): boolean {
  return (state.transport || "stdio") === "http";
}

// mcpFormValid mirrors the kernel's rule: a valid name and either a valid URL
// (remote) or a non-empty command (stdio). The server re-validates either way.
export function mcpFormValid(state: McpFormState): boolean {
  const name = (state.name || "").trim();
  return (
    serverNameOk(name) &&
    (mcpFormRemote(state) ? urlOk(state.url || "") : (state.command || "").trim() !== "")
  );
}

/** How many secrets the advanced block would send (headers for remote, env for stdio). */
export function mcpFormSecretCount(state: McpFormState): number {
  return mcpFormRemote(state)
    ? Object.keys(parseHeaders(state.headers || "")).length
    : Object.keys(parseEnv(state.env || "")).length;
}

/** How many tools the allowlist names. */
export function mcpFormToolCount(state: McpFormState): number {
  return splitTools(state.tool_allow || "").length;
}

/** Whether the lazy dispatcher is on. */
export function mcpFormLazy(state: McpFormState): boolean {
  return state.lazy === "true";
}

/** Whether any advanced field carries something — opens the disclosure. */
export function mcpAdvancedConfigured(state: McpFormState): boolean {
  return Boolean(state.env || state.headers || state.tool_allow || state.lazy);
}

/** The advanced disclosure's one-line summary. */
export function mcpAdvancedSummary(state: McpFormState): string {
  return `${mcpFormSecretCount(state)} secret · ${mcpFormToolCount(state)} tools · lazy ${
    mcpFormLazy(state) ? "on" : "off"
  }`;
}

/** The dialog's title: the preset's name while a catalog entry seeds it. */
export function mcpRegisterTitle(initial?: McpFormState): string {
  return initial?.name ? `Register ${initial.name}` : MCP_FORM_DIALOG_FALLBACK_TITLE;
}

// mcpRegisterPayload builds the exact `/api/mcp/add` body: one shape per
// transport — the http shape never carries a command, the stdio shape never a
// url — plus the advanced fields only when they say something.
export function mcpRegisterPayload(state: McpFormState): McpAddRequest {
  const name = (state.name || "").trim();
  const server: Record<string, unknown> = {
    name,
    description: (state.description || "").trim(),
  };
  if (mcpFormRemote(state)) {
    server.url = (state.url || "").trim();
    const headers = parseHeaders(state.headers || "");
    if (Object.keys(headers).length > 0) server.headers = headers;
  } else {
    server.command = (state.command || "").trim();
    const args = splitArgs(state.args || "");
    if (args.length > 0) server.args = args;
    const env = parseEnv(state.env || "");
    if (Object.keys(env).length > 0) server.env = env;
  }
  const toolAllow = splitTools(state.tool_allow || "");
  if (toolAllow.length > 0) server.tool_allow = toolAllow;
  if (mcpFormLazy(state)) server.lazy = true;
  return { server };
}

// mcpCatalogPrefill turns a catalog entry into the register form's initial
// state: the entry's shape plus a blank "KEY=" / "Name: " line per secret so
// the operator only pastes the value.
export function mcpCatalogPrefill(e: CatalogEntry): McpFormState {
  return {
    name: e.name,
    transport: transportOf(e),
    command: e.command || "",
    args: e.args || "",
    url: e.url || "",
    description: e.description,
    env: (e.env || []).map((k) => `${k}=`).join("\n"),
    headers: (e.headers || []).map((k) => `${k}: `).join("\n"),
  };
}

// ── the preset catalogue ───────────────────────────────────────────────────

// CATALOG: popular Model Context Protocol servers, offered as one-click examples.
// Picking one prefills the register form so the operator can review/adjust the
// path or note the credential before adding. Sourced from the maintained official
// reference servers, first-party vendor servers, and widely-used community
// servers (package names verified against npm/PyPI, 2026-06). Archived reference
// servers that still install fine (postgres, gdrive, google-maps, github stdio)
// stay listed; dead/never-published ones don't.
export const CATALOG: CatalogEntry[] = [
  // ── Core: the maintained official reference servers ──────────────────────
  { name: "everything", category: "core", command: "npx", args: "-y @modelcontextprotocol/server-everything", description: "Reference server exercising every MCP feature — ideal for a first test." },
  { name: "filesystem", category: "core", command: "npx", args: "-y @modelcontextprotocol/server-filesystem /path/to/dir", description: "Read and write files within an allowed directory.", needs: "set the directory path in args" },
  { name: "fetch", category: "core", command: "uvx", args: "mcp-server-fetch", description: "Fetch a URL and return its content as clean markdown." },
  { name: "memory", category: "core", command: "npx", args: "-y @modelcontextprotocol/server-memory", description: "Persistent knowledge-graph memory the model can read and write." },
  { name: "git", category: "core", command: "uvx", args: "mcp-server-git --repository /path/to/repo", description: "Inspect and operate a local Git repository.", needs: "set the repo path in args" },
  { name: "time", category: "core", command: "uvx", args: "mcp-server-time", description: "Current time and timezone conversions." },
  { name: "thinking", category: "core", command: "npx", args: "-y @modelcontextprotocol/server-sequential-thinking", description: "A structured step-by-step reasoning scratchpad." },
  // ── Web, search & browsing ────────────────────────────────────────────────
  { name: "playwright", category: "web", command: "npx", args: "-y @playwright/mcp@latest", description: "Browser automation via Playwright — navigate, click, fill forms, screenshot (official Microsoft)." },
  { name: "duckduckgo", category: "web", command: "uvx", args: "duckduckgo-mcp-server", description: "Free web search via DuckDuckGo — no API key required." },
  { name: "brave", category: "web", command: "npx", args: "-y @brave/brave-search-mcp-server", description: "Web, image, news and local search via the Brave Search API (official).", needs: "BRAVE_API_KEY (env)", env: ["BRAVE_API_KEY"] },
  { name: "tavily", category: "web", command: "npx", args: "-y tavily-mcp@latest", description: "AI-grade web search and page extraction via the Tavily API.", needs: "TAVILY_API_KEY (env)", env: ["TAVILY_API_KEY"] },
  { name: "exa", category: "web", command: "npx", args: "-y exa-mcp-server", description: "Neural web search built for agents — web, code, company and paper search.", needs: "EXA_API_KEY (env)", env: ["EXA_API_KEY"] },
  { name: "firecrawl", category: "web", command: "npx", args: "-y firecrawl-mcp", description: "Scrape, crawl and extract whole websites as clean markdown.", needs: "FIRECRAWL_API_KEY (env)", env: ["FIRECRAWL_API_KEY"] },
  { name: "googlemaps", category: "web", command: "npx", args: "-y @modelcontextprotocol/server-google-maps", description: "Geocoding, directions and place details via Google Maps.", needs: "GOOGLE_MAPS_API_KEY (env)", env: ["GOOGLE_MAPS_API_KEY"] },
  { name: "youtube", category: "web", command: "npx", args: "-y @kimtaeyoon83/mcp-server-youtube-transcript", description: "Fetch YouTube video transcripts/subtitles for summarizing." },
  // ── Databases & vector stores ─────────────────────────────────────────────
  { name: "postgres", category: "data", command: "npx", args: "-y @modelcontextprotocol/server-postgres postgresql://user:pass@host/db", description: "Read-only SQL queries against a PostgreSQL database.", needs: "set the connection string in args" },
  { name: "sqlite", category: "data", command: "uvx", args: "mcp-server-sqlite --db-path /path/to.db", description: "Query a local SQLite database file.", needs: "set the db path in args" },
  { name: "mongodb", category: "data", command: "npx", args: "-y mongodb-mcp-server", description: "MongoDB & Atlas — query collections, inspect schemas, run aggregations (official).", needs: "MDB_MCP_CONNECTION_STRING (env)", env: ["MDB_MCP_CONNECTION_STRING"] },
  { name: "redis", category: "data", command: "uvx", args: "--from redis-mcp-server@latest redis-mcp-server --url redis://localhost:6379/0", description: "Manage and search data in Redis (official).", needs: "set the redis url in args" },
  { name: "supabase", category: "data", command: "npx", args: "-y @supabase/mcp-server-supabase@latest --access-token sbp_YOUR_TOKEN", description: "Manage Supabase projects — SQL, migrations, logs, types (official).", needs: "Supabase personal access token in args" },
  { name: "neon", category: "data", command: "npx", args: "-y @neondatabase/mcp-server-neon start napi_YOUR_KEY", description: "Neon serverless Postgres — projects, branches, SQL (official).", needs: "Neon API key in args" },
  { name: "qdrant", category: "data", command: "uvx", args: "mcp-server-qdrant", description: "Semantic memory on the Qdrant vector database (official).", needs: "QDRANT_URL + COLLECTION_NAME (env)", env: ["QDRANT_URL", "COLLECTION_NAME"] },
  { name: "chroma", category: "data", command: "uvx", args: "chroma-mcp --client-type persistent --data-dir /path/to/data", description: "Chroma vector database — collections, embeddings, semantic search (official).", needs: "set the data dir in args" },
  { name: "pinecone", category: "data", command: "npx", args: "-y @pinecone-database/mcp", description: "Pinecone vector database — search docs, manage indexes (official).", needs: "PINECONE_API_KEY (env)", env: ["PINECONE_API_KEY"] },
  // ── Dev & cloud ───────────────────────────────────────────────────────────
  { name: "github", category: "dev", command: "npx", args: "-y @modelcontextprotocol/server-github", description: "GitHub API — issues, pull requests, repos, code search.", needs: "GITHUB_PERSONAL_ACCESS_TOKEN (env)", env: ["GITHUB_PERSONAL_ACCESS_TOKEN"] },
  { name: "githubremote", category: "dev", url: "https://api.githubcopilot.com/mcp/", description: "GitHub's hosted MCP endpoint — issues, PRs, repos, code search (no local install).", needs: "Authorization: Bearer <GitHub PAT>", headers: ["Authorization"] },
  { name: "kubernetes", category: "dev", command: "npx", args: "-y mcp-server-kubernetes", description: "Manage a Kubernetes cluster — kubectl and Helm tools over your local kubeconfig." },
  { name: "awsdocs", category: "dev", command: "uvx", args: "awslabs.aws-documentation-mcp-server@latest", description: "Search and read AWS documentation (official AWS Labs)." },
  { name: "azure", category: "dev", command: "npx", args: "-y @azure/mcp@latest server start", description: "Azure resources — storage, Cosmos DB, CLI and more (official Microsoft).", needs: "Azure credentials (az login on this machine)" },
  { name: "sentry", category: "dev", command: "npx", args: "-y @sentry/mcp-server@latest", description: "Sentry issues, stack traces and error analysis (official).", needs: "SENTRY_ACCESS_TOKEN (env)", env: ["SENTRY_ACCESS_TOKEN"] },
  { name: "deepwiki", category: "dev", url: "https://mcp.deepwiki.com/mcp", description: "Ask questions about any public GitHub repo's docs via DeepWiki (hosted, no auth)." },
  { name: "context7", category: "dev", url: "https://mcp.context7.com/mcp", description: "Up-to-date library/framework docs for coding questions (hosted by Upstash).", needs: "Authorization: Bearer <Context7 API key> (optional)", headers: ["Authorization"] },
  { name: "huggingface", category: "dev", url: "https://huggingface.co/mcp", description: "Hugging Face Hub — search models, datasets, papers and Spaces (official, hosted).", needs: "Authorization: Bearer <HF token>", headers: ["Authorization"] },
  // ── Apps, docs & productivity ─────────────────────────────────────────────
  { name: "notion", category: "apps", command: "npx", args: "-y @notionhq/notion-mcp-server", description: "Notion pages and databases — read, search, create, update (official).", needs: "NOTION_TOKEN (env)", env: ["NOTION_TOKEN"] },
  { name: "linear", category: "apps", command: "npx", args: "-y mcp-remote https://mcp.linear.app/mcp", description: "Linear issues and projects via the hosted endpoint (bridged with mcp-remote).", needs: "browser OAuth login on first attach" },
  { name: "atlassian", category: "apps", command: "uvx", args: "mcp-atlassian", description: "Jira and Confluence — issues, sprints, pages; set CONFLUENCE_* env too if you use it.", needs: "JIRA_URL + JIRA_USERNAME + JIRA_API_TOKEN (env)", env: ["JIRA_URL", "JIRA_USERNAME", "JIRA_API_TOKEN"] },
  { name: "slack", category: "apps", command: "npx", args: "-y slack-mcp-server@latest --transport stdio", description: "Slack channels, DMs and history — no workspace app approval needed.", needs: "SLACK_MCP_XOXC_TOKEN + SLACK_MCP_XOXD_TOKEN (env)", env: ["SLACK_MCP_XOXC_TOKEN", "SLACK_MCP_XOXD_TOKEN"] },
  { name: "gdrive", category: "apps", command: "npx", args: "-y @modelcontextprotocol/server-gdrive", description: "Search and read files in Google Drive.", needs: "OAuth credentials (env)" },
  { name: "airtable", category: "apps", command: "npx", args: "-y airtable-mcp-server", description: "Read and write Airtable bases, tables and records.", needs: "AIRTABLE_API_KEY (env)", env: ["AIRTABLE_API_KEY"] },
  { name: "stripe", category: "apps", command: "npx", args: "-y @stripe/mcp --tools=all --api-key=sk_YOUR_KEY", description: "Stripe — customers, products, payment links, invoices (official).", needs: "Stripe secret key in args" },
  { name: "obsidian", category: "apps", command: "npx", args: "-y mcp-obsidian /path/to/vault", description: "Read and search an Obsidian vault (markdown notes).", needs: "set the vault path in args" },
  { name: "excel", category: "apps", command: "uvx", args: "excel-mcp-server stdio", description: "Create and edit Excel workbooks — formulas, charts, pivots (no Excel install needed)." },
  { name: "arxiv", category: "apps", command: "uvx", args: "arxiv-mcp-server", description: "Search, download and read arXiv papers." },
];
