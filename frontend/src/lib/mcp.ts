// The rules of the MCP Servers page: how a server's name, address and settings are
// checked and sent, the sentences around turning one on or off, and the list of known
// servers. No reading and no drawing here, so each rule can be tested alone.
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
  // needs: what the person has to have at hand, in words; it follows "Needs ".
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

// ── the rules ───────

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
export const MCP_DESCRIPTION = "Programs and services that give your agents more tools.";
export const MCP_CATALOG_FILTER_LABEL = "Kind of server";
export const MCP_CATALOG_HINT =
  "Most of these are small programs that run on this computer, so Node or Python has to be installed. The others are services on the web.";

export function mcpCatalogEmpty(query: string): string {
  return `No server matches “${query.trim()}”.`;
}

/** What a server gives the agents; null while it is off or has not said how many tools it has. */
export function mcpToolsLabel(s: Pick<MCPServer, "attached" | "tool_count">): string | null {
  if (!s.attached || s.tool_count == null) return null;
  return `${s.tool_count} tool${s.tool_count === 1 ? "" : "s"}`;
}

// mcpCommandLine is the one-line launch line shown for a server: the URL for a
// remote server, the command + args for a stdio one. Pure + unit-tested.
export function mcpCommandLine(s: MCPServer): string {
  if (s.transport === "http") return s.url || "";
  const args = s.args || [];
  return `${s.command || ""}${args.length > 0 ? " " + args.join(" ") : ""}`;
}

// ── the actions: what each button is, what it asks and what it says ────────

export interface McpConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
}

// The question names the exact program or address, because that is what the person agrees to.
export function mcpAttachConfirm(s: MCPServer): McpConfirm {
  return {
    title: `Turn on ${s.name}?`,
    message:
      s.transport === "http"
        ? `AGEZT connects to “${s.url || ""}”, and your agents can use its tools from then on.`
        : `AGEZT starts the program “${s.command || ""}” on this computer, and your agents can use its tools from then on. The program sees no keys but the ones you gave it.`,
    confirmLabel: "Turn on",
  };
}

export function mcpDetachConfirm(name: string): McpConfirm {
  return {
    title: `Turn off ${name}?`,
    message: "It stops, and your agents can no longer use its tools. You can turn it on again.",
    confirmLabel: "Turn off",
    danger: true,
  };
}

export function mcpRemoveConfirm(name: string): McpConfirm {
  return {
    title: `Remove ${name}?`,
    message: "It stops if it is on, and its settings and keys are deleted. What it did stays in the log.",
    confirmLabel: "Remove",
    danger: true,
  };
}

// The number of tools comes from the answer: only the server knows what it has.
export function mcpAttachToast(name: string, res: unknown): string {
  const n = (res as { tools?: unknown[] } | null)?.tools?.length ?? 0;
  return n === 0 ? `${name} is on, but it has no tools` : `${name} is on with ${n} tool${n === 1 ? "" : "s"}`;
}

export function mcpDetachToast(name: string): string {
  return `${name} is off`;
}

export function mcpRemoveToast(name: string): string {
  return `${name} removed`;
}

export function mcpEnableToast(name: string, enabled: boolean): string {
  return enabled ? `${name} turns on when AGEZT starts` : `${name} stays off when AGEZT starts`;
}

export function mcpCreatedToast(name: string): string {
  return `${name} added. Turn it on to use its tools.`;
}

// ── the register form's rules ──────────────────────────────────────────────

export const MCP_FORM_NAME_HELP =
  "Up to 16 lower-case letters and digits, starting with a letter. It cannot be changed later.";
export const MCP_FORM_URL_HELP = "A full address, starting with https:// or http://.";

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

/** Whether all tools of the server are offered as one. */
export function mcpFormLazy(state: McpFormState): boolean {
  return state.lazy === "true";
}

/** Whether a field behind "More options" is filled in, so that it opens by itself. */
export function mcpAdvancedConfigured(state: McpFormState): boolean {
  return Boolean(state.tool_allow || state.lazy);
}

/** The dialog's title: the name of the known server it starts from, if any. */
export function mcpRegisterTitle(initial?: McpFormState): string {
  return initial?.name ? `Add ${initial.name}` : "Add an MCP server";
}

/** What a known server needs and the field it goes in; null when it needs nothing. Some take
 *  it as a setting, some as a header, and some inside their command, where an example stands. */
export function mcpNeedsHint(e?: CatalogEntry): string | null {
  if (!e?.needs) return null;
  const where = e.headers?.length
    ? "Fill that in under Headers."
    : e.env?.length
      ? "Fill that in under Keys and settings."
      : /path|YOUR_|user:pass|localhost/.test(e.args ?? "")
        ? "Put it in place of the example in the line that follows the command."
        : "";
  return `It needs ${e.needs}. ${where}`.trim();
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
  { name: "everything", category: "core", command: "npx", args: "-y @modelcontextprotocol/server-everything", description: "A server that shows every feature of MCP. Good for a first test." },
  { name: "filesystem", category: "core", command: "npx", args: "-y @modelcontextprotocol/server-filesystem /path/to/dir", description: "Read and write files within an allowed directory.", needs: "a folder it may use" },
  { name: "fetch", category: "core", command: "uvx", args: "mcp-server-fetch", description: "Fetch a URL and return its content as clean markdown." },
  { name: "memory", category: "core", command: "npx", args: "-y @modelcontextprotocol/server-memory", description: "A memory of facts and how they belong together, which the model reads and writes." },
  { name: "git", category: "core", command: "uvx", args: "mcp-server-git --repository /path/to/repo", description: "Inspect and operate a local Git repository.", needs: "the folder of the repository" },
  { name: "time", category: "core", command: "uvx", args: "mcp-server-time", description: "Current time and timezone conversions." },
  { name: "thinking", category: "core", command: "npx", args: "-y @modelcontextprotocol/server-sequential-thinking", description: "A place to think in steps before answering." },
  // ── Web, search & browsing ────────────────────────────────────────────────
  { name: "playwright", category: "web", command: "npx", args: "-y @playwright/mcp@latest", description: "Uses a web browser: opens pages, clicks, fills in forms, takes screenshots (by Microsoft)." },
  { name: "duckduckgo", category: "web", command: "uvx", args: "duckduckgo-mcp-server", description: "Searches the web with DuckDuckGo. No key needed." },
  { name: "brave", category: "web", command: "npx", args: "-y @brave/brave-search-mcp-server", description: "Web, image, news and local search via the Brave Search API (official).", needs: "a key", env: ["BRAVE_API_KEY"] },
  { name: "tavily", category: "web", command: "npx", args: "-y tavily-mcp@latest", description: "Web search and page reading with Tavily.", needs: "a key", env: ["TAVILY_API_KEY"] },
  { name: "exa", category: "web", command: "npx", args: "-y exa-mcp-server", description: "Web search made for agents: web, code, companies and papers.", needs: "a key", env: ["EXA_API_KEY"] },
  { name: "firecrawl", category: "web", command: "npx", args: "-y firecrawl-mcp", description: "Scrape, crawl and extract whole websites as clean markdown.", needs: "a key", env: ["FIRECRAWL_API_KEY"] },
  { name: "googlemaps", category: "web", command: "npx", args: "-y @modelcontextprotocol/server-google-maps", description: "Geocoding, directions and place details via Google Maps.", needs: "a key", env: ["GOOGLE_MAPS_API_KEY"] },
  { name: "youtube", category: "web", command: "npx", args: "-y @kimtaeyoon83/mcp-server-youtube-transcript", description: "Reads the transcript of a YouTube video, for example to summarize it." },
  // ── Databases & vector stores ─────────────────────────────────────────────
  { name: "postgres", category: "data", command: "npx", args: "-y @modelcontextprotocol/server-postgres postgresql://user:pass@host/db", description: "Read-only SQL queries against a PostgreSQL database.", needs: "the address of the database" },
  { name: "sqlite", category: "data", command: "uvx", args: "mcp-server-sqlite --db-path /path/to.db", description: "Query a local SQLite database file.", needs: "the database file" },
  { name: "mongodb", category: "data", command: "npx", args: "-y mongodb-mcp-server", description: "MongoDB and Atlas: query collections, look at schemas, run aggregations (official).", needs: "the address of the database", env: ["MDB_MCP_CONNECTION_STRING"] },
  { name: "redis", category: "data", command: "uvx", args: "--from redis-mcp-server@latest redis-mcp-server --url redis://localhost:6379/0", description: "Manage and search data in Redis (official).", needs: "the address of your Redis" },
  { name: "supabase", category: "data", command: "npx", args: "-y @supabase/mcp-server-supabase@latest --access-token sbp_YOUR_TOKEN", description: "Manage Supabase projects: SQL, migrations, logs, types (official).", needs: "an access token" },
  { name: "neon", category: "data", command: "npx", args: "-y @neondatabase/mcp-server-neon start napi_YOUR_KEY", description: "Neon serverless Postgres: projects, branches, SQL (official).", needs: "a key" },
  { name: "qdrant", category: "data", command: "uvx", args: "mcp-server-qdrant", description: "Semantic memory on the Qdrant vector database (official).", needs: "an address and a collection name", env: ["QDRANT_URL", "COLLECTION_NAME"] },
  { name: "chroma", category: "data", command: "uvx", args: "chroma-mcp --client-type persistent --data-dir /path/to/data", description: "Chroma vector database: collections, embeddings, semantic search (official).", needs: "a folder for its data" },
  { name: "pinecone", category: "data", command: "npx", args: "-y @pinecone-database/mcp", description: "Pinecone vector database: search docs, manage indexes (official).", needs: "a key", env: ["PINECONE_API_KEY"] },
  // ── Dev & cloud ───────────────────────────────────────────────────────────
  { name: "github", category: "dev", command: "npx", args: "-y @modelcontextprotocol/server-github", description: "GitHub: issues, pull requests, repositories, code search.", needs: "an access token", env: ["GITHUB_PERSONAL_ACCESS_TOKEN"] },
  { name: "githubremote", category: "dev", url: "https://api.githubcopilot.com/mcp/", description: "GitHub as a hosted service: issues, pull requests, code search. Nothing to install.", needs: "an access token", headers: ["Authorization"] },
  { name: "kubernetes", category: "dev", command: "npx", args: "-y mcp-server-kubernetes", description: "Manages a Kubernetes cluster with kubectl and Helm, using the settings of this computer." },
  { name: "awsdocs", category: "dev", command: "uvx", args: "awslabs.aws-documentation-mcp-server@latest", description: "Search and read AWS documentation (by AWS)." },
  { name: "azure", category: "dev", command: "npx", args: "-y @azure/mcp@latest server start", description: "Azure resources: storage, Cosmos DB, CLI and more (by Microsoft).", needs: "a sign-in with az login on this computer" },
  { name: "sentry", category: "dev", command: "npx", args: "-y @sentry/mcp-server@latest", description: "Sentry issues, stack traces and error analysis (official).", needs: "an access token", env: ["SENTRY_ACCESS_TOKEN"] },
  { name: "deepwiki", category: "dev", url: "https://mcp.deepwiki.com/mcp", description: "Answers questions about the docs of any public GitHub repository. No key needed." },
  { name: "context7", category: "dev", url: "https://mcp.context7.com/mcp", description: "Current docs of libraries and frameworks, for coding questions.", needs: "a key, which is optional", headers: ["Authorization"] },
  { name: "huggingface", category: "dev", url: "https://huggingface.co/mcp", description: "Hugging Face Hub: search models, datasets, papers and Spaces (official).", needs: "an access token", headers: ["Authorization"] },
  // ── Apps, docs & productivity ─────────────────────────────────────────────
  { name: "notion", category: "apps", command: "npx", args: "-y @notionhq/notion-mcp-server", description: "Notion pages and databases: read, search, create, update (official).", needs: "an access token", env: ["NOTION_TOKEN"] },
  { name: "linear", category: "apps", command: "npx", args: "-y mcp-remote https://mcp.linear.app/mcp", description: "Linear issues and projects.", needs: "a sign-in in the browser the first time" },
  { name: "atlassian", category: "apps", command: "uvx", args: "mcp-atlassian", description: "Jira and Confluence: issues, sprints and pages. Add the CONFLUENCE_ settings too if you use it.", needs: "your address, user name and an access token", env: ["JIRA_URL", "JIRA_USERNAME", "JIRA_API_TOKEN"] },
  { name: "slack", category: "apps", command: "npx", args: "-y slack-mcp-server@latest --transport stdio", description: "Slack channels, direct messages and history. No app has to be approved in the workspace.", needs: "two access tokens", env: ["SLACK_MCP_XOXC_TOKEN", "SLACK_MCP_XOXD_TOKEN"] },
  { name: "gdrive", category: "apps", command: "npx", args: "-y @modelcontextprotocol/server-gdrive", description: "Search and read files in Google Drive.", needs: "a Google sign-in of your own" },
  { name: "airtable", category: "apps", command: "npx", args: "-y airtable-mcp-server", description: "Read and write Airtable bases, tables and records.", needs: "a key", env: ["AIRTABLE_API_KEY"] },
  { name: "stripe", category: "apps", command: "npx", args: "-y @stripe/mcp --tools=all --api-key=sk_YOUR_KEY", description: "Stripe: customers, products, payment links, invoices (official).", needs: "a secret key" },
  { name: "obsidian", category: "apps", command: "npx", args: "-y mcp-obsidian /path/to/vault", description: "Read and search an Obsidian vault (markdown notes).", needs: "the folder of your notes" },
  { name: "excel", category: "apps", command: "uvx", args: "excel-mcp-server stdio", description: "Creates and edits Excel workbooks: formulas, charts, pivots. Excel does not have to be installed." },
  { name: "arxiv", category: "apps", command: "uvx", args: "arxiv-mcp-server", description: "Search, download and read arXiv papers." },
];
