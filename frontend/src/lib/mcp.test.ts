// The MCP rules — moved UP from `features/mcp/components/page.tsx` in V2-3g-4
// so BOTH shells (the V2 surface and the legacy page) read the same copy.
//
// The pure rule tests used to live in `Mcp.test.tsx`; they moved here with the
// rules. The surface tests are in `src/v2integrations.test.tsx` and
// `src/features/mcp/components/Mcp.test.tsx`; a second copy of these rules
// would be a second place where a server is validated, posted and announced.
import { describe, expect, it } from "vitest";
import {
  CATALOG,
  CATEGORY_LABELS,
  MCP_BADGE_AUTO_ATTACH,
  MCP_BADGE_LAZY,
  MCP_BADGE_REGISTERED,
  MCP_CATALOG_ADDED_BADGE,
  MCP_CATALOG_BUTTON,
  MCP_CATALOG_REMOTE_BADGE,
  MCP_CATALOG_USE,
  MCP_DESCRIPTION,
  MCP_EMPTY_HINT,
  MCP_EMPTY_TITLE,
  MCP_FORM_ADVANCED_LABEL,
  MCP_FORM_CANCEL_LABEL,
  MCP_FORM_DIALOG_DESCRIPTION,
  MCP_FORM_DIALOG_FALLBACK_TITLE,
  MCP_FORM_ENV_LABEL,
  MCP_FORM_HEADERS_LABEL,
  MCP_FORM_LAZY_LABEL,
  MCP_FORM_NAME_LABEL,
  MCP_FORM_REMOTE_LABEL,
  MCP_FORM_STDIO_LABEL,
  MCP_FORM_TOOL_ALLOW_LABEL,
  MCP_FORM_TRANSPORT_LABEL,
  MCP_FORM_URL_LABEL,
  MCP_HOW_ATTACH_TITLE,
  MCP_LIST_LABEL,
  MCP_REGISTER_BUTTON,
  MCP_TITLE,
  filterCatalog,
  mcpAdvancedConfigured,
  mcpAdvancedSummary,
  mcpAriaAttach,
  mcpAriaDetach,
  mcpAriaEnable,
  mcpAriaRemove,
  mcpAttachConfirm,
  mcpAttachToast,
  mcpAttachedBadge,
  mcpCatalogCats,
  mcpCatalogEmpty,
  mcpCatalogPrefill,
  mcpCensus,
  mcpCommandLine,
  mcpCreatedToast,
  mcpDetachConfirm,
  mcpDetachToast,
  mcpEnableTitle,
  mcpEnableToast,
  mcpFormLazy,
  mcpFormRemote,
  mcpFormSecretCount,
  mcpFormToolCount,
  mcpFormValid,
  mcpRegisterPayload,
  mcpRegisterTitle,
  mcpRemoveConfirm,
  mcpRemoveToast,
  parseEnv,
  parseHeaders,
  serverNameOk,
  splitArgs,
  splitTools,
  transportOf,
  urlOk,
  type CatalogCategory,
  type CatalogEntry,
  type MCPServer,
} from "@/lib/mcp";

describe("serverNameOk", () => {
  it("mirrors the kernel mcp name rule (no underscore/dash — the toolmap parses the prefix)", () => {
    for (const s of ["everything", "a", "fake9", "x".repeat(16)]) expect(serverNameOk(s)).toBe(true);
    for (const s of ["", "Fake", "my_server", "my-server", "9fake", "x".repeat(17)])
      expect(serverNameOk(s)).toBe(false);
  });
});

describe("splitArgs", () => {
  it("splits the one-line args field on whitespace, dropping blanks", () => {
    expect(splitArgs("-y  @modelcontextprotocol/server-everything ")).toEqual([
      "-y",
      "@modelcontextprotocol/server-everything",
    ]);
    expect(splitArgs("one\ttwo")).toEqual(["one", "two"]);
    expect(splitArgs("")).toEqual([]);
  });
});

describe("splitTools", () => {
  it("splits the allowlist on whitespace and commas, dropping blanks", () => {
    expect(splitTools("create_issue, search_code  get_file")).toEqual([
      "create_issue",
      "search_code",
      "get_file",
    ]);
    expect(splitTools("")).toEqual([]);
  });
});

describe("parseEnv", () => {
  it("parses KEY=value lines, keeps later '=' in the value, drops blanks/comments", () => {
    expect(parseEnv("GITHUB_TOKEN=ghp_x\n# a note\n\nB64=aGk=\nbad line\n")).toEqual({
      GITHUB_TOKEN: "ghp_x",
      B64: "aGk=",
    });
    expect(parseEnv("")).toEqual({});
  });
});

describe("parseHeaders", () => {
  it("parses Name: value lines, keeps later ':' in the value, drops blanks/comments", () => {
    expect(parseHeaders("Authorization: Bearer ab:cd\n# note\n\nX-Trace: 1\nno-colon\n")).toEqual({
      Authorization: "Bearer ab:cd",
      "X-Trace": "1",
    });
    expect(parseHeaders("")).toEqual({});
  });
});

describe("urlOk", () => {
  it("accepts http(s) URLs with a host, rejects everything else", () => {
    for (const s of ["https://api.example.com/mcp", "http://localhost:8080/v1"]) expect(urlOk(s)).toBe(true);
    for (const s of ["", "ftp://x/y", "not a url", "https://"]) expect(urlOk(s)).toBe(false);
  });
});

describe("transportOf", () => {
  it("reads the transport from the entry's shape", () => {
    expect(transportOf({ name: "r", category: "dev", url: "https://x.test/mcp", description: "d" })).toBe("http");
    expect(transportOf({ name: "s", category: "core", command: "npx", description: "d" })).toBe("stdio");
  });
});

describe("CATALOG", () => {
  it("every preset has a kernel-valid name, a description, and exactly one transport shape", () => {
    expect(CATALOG.length).toBeGreaterThan(0);
    for (const e of CATALOG) {
      expect(serverNameOk(e.name)).toBe(true); // ≤16 lowercase alnum (tool-prefix rule)
      expect(e.description.trim()).not.toBe("");
      if (transportOf(e) === "http") {
        expect(urlOk(e.url!)).toBe(true);
        expect(e.command).toBeUndefined();
      } else {
        expect((e.command || "").trim()).not.toBe("");
        expect(splitArgs(e.args || "").length).toBeGreaterThan(0);
      }
    }
  });
  it("includes at least one remote (http) preset", () => {
    expect(CATALOG.some((e) => transportOf(e) === "http")).toBe(true);
  });
  it("preset names are unique", () => {
    const names = CATALOG.map((e) => e.name);
    expect(new Set(names).size).toBe(names.length);
  });
  it("every preset has a known category and every category is non-empty (M912)", () => {
    const cats = Object.keys(CATEGORY_LABELS);
    for (const e of CATALOG) expect(cats).toContain(e.category);
    for (const c of cats) expect(CATALOG.some((e) => e.category === c)).toBe(true);
  });
  it("is a real library, not a stub — 35+ presets spanning stdio and remote", () => {
    expect(CATALOG.length).toBeGreaterThanOrEqual(35);
  });
});

describe("filterCatalog", () => {
  it("narrows by category chip and matches name/description case-insensitively", () => {
    expect(filterCatalog(CATALOG, "all", "")).toHaveLength(CATALOG.length);
    for (const e of filterCatalog(CATALOG, "data", "")) expect(e.category).toBe("data");
    const byName = filterCatalog(CATALOG, "all", "FIRE");
    expect(byName.some((e) => e.name === "firecrawl")).toBe(true);
    const byDesc = filterCatalog(CATALOG, "web", "duckduckgo");
    expect(byDesc.some((e) => e.name === "duckduckgo")).toBe(true);
    expect(filterCatalog(CATALOG, "all", "  FIRE  ").some((e) => e.name === "firecrawl")).toBe(
      true,
    );
    expect(filterCatalog(CATALOG, "core", "firecrawl")).toHaveLength(0); // category AND query
    expect(filterCatalog(CATALOG, "all", "zzz-no-such-server")).toHaveLength(0);
  });
});

describe("mcpCatalogCats", () => {
  it("leads with All and counts every category", () => {
    const cats = mcpCatalogCats(CATALOG);
    expect(cats[0]).toEqual({ id: "all", label: "All", count: CATALOG.length });
    expect(cats.map((c) => c.id)).toEqual(["all", "core", "web", "data", "dev", "apps"]);
    for (const c of cats.slice(1)) {
      expect(c.label).toBe(CATEGORY_LABELS[c.id as CatalogCategory]);
      expect(c.count).toBe(CATALOG.filter((e) => e.category === c.id).length);
      expect(c.count).toBeGreaterThan(0);
    }
    expect(cats.slice(1).reduce((n, c) => n + c.count, 0)).toBe(CATALOG.length);
  });
});

describe("mcpCatalogEmpty", () => {
  it("names the trimmed query in the empty sentence", () => {
    expect(mcpCatalogEmpty("  nope  ")).toBe("No presets match “nope”.");
    expect(mcpCatalogEmpty("")).toBe("No presets match “”.");
  });
});

describe("the copy constants", () => {
  it("carries the one-copy words both shells read", () => {
    expect(MCP_TITLE).toBe("MCP Servers");
    expect(MCP_DESCRIPTION).toBe("self-install Model Context Protocol servers");
    expect(MCP_CATALOG_BUTTON).toBe("Popular servers");
    expect(MCP_REGISTER_BUTTON).toBe("Register server");
    expect(MCP_HOW_ATTACH_TITLE).toBe("How MCP attach works");
    expect(MCP_EMPTY_TITLE).toBe("No MCP servers yet");
    expect(MCP_EMPTY_HINT).toContain("mcp tool");
    expect(MCP_LIST_LABEL).toBe("MCP servers");
    expect(MCP_BADGE_REGISTERED).toBe("registered");
    expect(MCP_BADGE_AUTO_ATTACH).toBe("auto-attach");
    expect(MCP_BADGE_LAZY).toBe("lazy");
    expect(MCP_CATALOG_REMOTE_BADGE).toBe("remote");
    expect(MCP_CATALOG_ADDED_BADGE).toBe("added");
    expect(MCP_CATALOG_USE).toBe("Use");
    expect(MCP_FORM_TRANSPORT_LABEL).toBe("Transport");
    expect(MCP_FORM_STDIO_LABEL).toBe("Local (stdio)");
    expect(MCP_FORM_REMOTE_LABEL).toBe("Remote (HTTP)");
    expect(MCP_FORM_NAME_LABEL).toBe("Server name");
    expect(MCP_FORM_URL_LABEL).toBe("Server URL");
    expect(MCP_FORM_ADVANCED_LABEL).toBe("Advanced guardrails");
    expect(MCP_FORM_ENV_LABEL).toBe("Server environment");
    expect(MCP_FORM_HEADERS_LABEL).toBe("Server headers");
    expect(MCP_FORM_TOOL_ALLOW_LABEL).toBe("Server tool allowlist");
    expect(MCP_FORM_LAZY_LABEL).toBe("Lazy dispatcher");
    expect(MCP_FORM_CANCEL_LABEL).toBe("Cancel");
    expect(MCP_FORM_DIALOG_FALLBACK_TITLE).toBe("Register MCP server");
    expect(MCP_FORM_DIALOG_DESCRIPTION).toContain("Model Context Protocol server");
  });
});

describe("the census and the row views", () => {
  it("counts servers and attached ones", () => {
    const servers: MCPServer[] = [
      { id: "1", name: "a", attached: true },
      { id: "2", name: "b", attached: true },
      { id: "3", name: "c", attached: false },
    ];
    expect(mcpCensus(servers)).toBe("3 server(s) · 2 attached");
    expect(mcpCensus([])).toBe("0 server(s) · 0 attached");
  });

  it("labels the attached badge with its tool count, 0 when absent", () => {
    expect(mcpAttachedBadge(2)).toBe("attached · 2 tools");
    expect(mcpAttachedBadge(undefined)).toBe("attached · 0 tools");
  });

  it("prints the launch line: the URL for http, command + args for stdio", () => {
    expect(
      mcpCommandLine({ id: "1", name: "r", transport: "http", url: "https://x.test/mcp" }),
    ).toBe("https://x.test/mcp");
    expect(
      mcpCommandLine({ id: "1", name: "s", command: "python", args: ["server.py"] }),
    ).toBe("python server.py");
    expect(mcpCommandLine({ id: "1", name: "s", command: "python" })).toBe("python");
    expect(mcpCommandLine({ id: "1", name: "s", command: "python", args: [] })).toBe("python");
  });
});

describe("the action rules", () => {
  const stdio: MCPServer = { id: "1", name: "fake", command: "python", args: ["server.py"], attached: false };
  const http: MCPServer = { id: "2", name: "remote", transport: "http", url: "https://x.test/mcp", attached: false };

  it("names each action's aria label from the server", () => {
    expect(mcpAriaAttach("fake")).toBe("Attach fake");
    expect(mcpAriaDetach("fake")).toBe("Detach fake");
    expect(mcpAriaRemove("fake")).toBe("Remove fake");
    expect(mcpAriaEnable("fake", true)).toBe("Disable auto-attach for fake");
    expect(mcpAriaEnable("fake", false)).toBe("Enable auto-attach for fake");
    expect(mcpAriaEnable("fake", undefined)).toBe("Enable auto-attach for fake");
  });

  it("titles the auto-attach toggle by its current state", () => {
    expect(mcpEnableTitle(true)).toBe("Auto-attach at daemon start: ON");
    expect(mcpEnableTitle(false)).toBe("Auto-attach at daemon start: OFF");
    expect(mcpEnableTitle(undefined)).toBe("Auto-attach at daemon start: OFF");
  });

  it("asks before attaching and names the exact process or endpoint", () => {
    expect(mcpAttachConfirm(stdio)).toEqual({
      title: "Attach fake?",
      message:
        'The daemon spawns "python" now; every run will be offered its tools as mcp_fake_<tool>. The process gets a scrubbed environment.',
      confirmLabel: "Attach",
    });
    expect(mcpAttachConfirm(http)).toEqual({
      title: "Attach remote?",
      message:
        'The daemon connects to "https://x.test/mcp" now (Streamable HTTP); every run will be offered its tools as mcp_remote_<tool>.',
      confirmLabel: "Attach",
    });
    // A server with no command/url still names the empty string rather than undefined.
    expect(mcpAttachConfirm({ id: "3", name: "bare" }).message).toContain('The daemon spawns "" now');
    expect(mcpAttachConfirm({ id: "4", name: "barehttp", transport: "http" }).message).toContain(
      'The daemon connects to "" now',
    );
  });

  it("asks before detaching and removing, as the dangerous pair", () => {
    expect(mcpDetachConfirm("fake")).toEqual({
      title: "Detach fake?",
      message: "The server process stops and its tools vanish from the next run. You can re-attach later.",
      confirmLabel: "Detach",
      danger: true,
    });
    expect(mcpRemoveConfirm("fake")).toEqual({
      title: "Remove server fake?",
      message: "It is detached first if live, then the registration is deleted. Past activity stays in the journal.",
      confirmLabel: "Remove",
      danger: true,
    });
  });

  it("counts the tools the attach answered with", () => {
    expect(mcpAttachToast("other", { tools: ["a", "b", "c"] })).toBe("other attached — 3 tool(s) live");
    expect(mcpAttachToast("other", { tools: [] })).toBe("other attached — 0 tool(s) live");
    expect(mcpAttachToast("other", {})).toBe("other attached — 0 tool(s) live");
    expect(mcpAttachToast("other", null)).toBe("other attached — 0 tool(s) live");
    expect(mcpAttachToast("other", undefined)).toBe("other attached — 0 tool(s) live");
  });

  it("announces detach, remove, enable and create", () => {
    expect(mcpDetachToast("fake")).toBe("fake detached");
    expect(mcpRemoveToast("fake")).toBe("fake removed");
    expect(mcpEnableToast("fake", true)).toBe("fake will auto-attach at start");
    expect(mcpEnableToast("fake", false)).toBe("fake will not auto-attach at start");
    expect(mcpCreatedToast("everything")).toBe(
      "server everything registered — attach it to make its tools callable",
    );
  });
});

describe("the register form's rules", () => {
  it("reads the transport toggle — only 'http' is remote", () => {
    expect(mcpFormRemote({})).toBe(false);
    expect(mcpFormRemote({ transport: "stdio" })).toBe(false);
    expect(mcpFormRemote({ transport: "http" })).toBe(true);
  });

  it("is valid only with a valid name and a command (stdio) or URL (http)", () => {
    expect(mcpFormValid({ name: "everything", command: "npx" })).toBe(true);
    expect(mcpFormValid({ name: "everything", transport: "stdio", command: "npx" })).toBe(true);
    expect(mcpFormValid({ name: "my_server", command: "npx" })).toBe(false);
    expect(mcpFormValid({ name: "everything", command: "   " })).toBe(false);
    expect(mcpFormValid({ name: "   ", command: "npx" })).toBe(false);
    expect(mcpFormValid({ name: "githubremote", transport: "http", url: "https://api.example.com/mcp" })).toBe(true);
    expect(mcpFormValid({ name: "githubremote", transport: "http", url: "not a url" })).toBe(false);
    expect(mcpFormValid({ name: "githubremote", transport: "http", command: "npx" })).toBe(false);
  });

  it("counts secrets and tools and reads the lazy flag", () => {
    expect(mcpFormSecretCount({ env: "A=1\nB=2\n# x\nbad" })).toBe(2);
    expect(mcpFormSecretCount({ transport: "http", headers: "Authorization: Bearer x\nX: 1" })).toBe(2);
    expect(mcpFormSecretCount({})).toBe(0);
    expect(mcpFormToolCount({ tool_allow: "create_issue, search_code  get_file" })).toBe(3);
    expect(mcpFormToolCount({})).toBe(0);
    expect(mcpFormLazy({ lazy: "true" })).toBe(true);
    expect(mcpFormLazy({ lazy: "" })).toBe(false);
    expect(mcpFormLazy({})).toBe(false);
  });

  it("opens the advanced block only when a field is configured, and summarises it", () => {
    expect(mcpAdvancedConfigured({})).toBe(false);
    expect(mcpAdvancedConfigured({ env: "A=1" })).toBe(true);
    expect(mcpAdvancedConfigured({ headers: "X: 1" })).toBe(true);
    expect(mcpAdvancedConfigured({ tool_allow: "t" })).toBe(true);
    expect(mcpAdvancedConfigured({ lazy: "true" })).toBe(true);
    expect(mcpAdvancedSummary({ env: "A=1", tool_allow: "a b", lazy: "true" })).toBe(
      "1 secret · 2 tools · lazy on",
    );
    expect(mcpAdvancedSummary({ transport: "http", headers: "A: 1\nB: 2" })).toBe(
      "2 secret · 0 tools · lazy off",
    );
  });

  it("titles the dialog with the preset's name or the fallback", () => {
    expect(mcpRegisterTitle({ name: "everything" })).toBe("Register everything");
    expect(mcpRegisterTitle({})).toBe("Register MCP server");
    expect(mcpRegisterTitle(undefined)).toBe("Register MCP server");
  });

  it("builds the stdio payload: command, args, env, allowlist, lazy — no url", () => {
    const payload = mcpRegisterPayload({
      name: " everything ",
      transport: "stdio",
      command: " npx ",
      args: "-y  @modelcontextprotocol/server-everything ",
      description: "  a test server ",
      env: "GITHUB_TOKEN=ghp_x\n# note\n\nB64=aGk=",
      tool_allow: "create_issue, search_code",
      lazy: "true",
      url: "https://ignored.test/mcp",
    });
    expect(payload).toEqual({
      server: {
        name: "everything",
        description: "a test server",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-everything"],
        env: { GITHUB_TOKEN: "ghp_x", B64: "aGk=" },
        tool_allow: ["create_issue", "search_code"],
        lazy: true,
      },
    });
    const s = payload.server as Record<string, unknown>;
    expect(s.url).toBeUndefined();
    expect(s.headers).toBeUndefined();
  });

  it("builds the http payload: url + headers — no command, args or env", () => {
    const payload = mcpRegisterPayload({
      name: "githubremote",
      transport: "http",
      url: " https://api.example.com/mcp ",
      description: "",
      headers: "Authorization: Bearer ghp_x\n# note\nX-Trace: 1",
      command: "npx",
      args: "-y",
      env: "A=1",
    });
    expect(payload).toEqual({
      server: {
        name: "githubremote",
        description: "",
        url: "https://api.example.com/mcp",
        headers: { Authorization: "Bearer ghp_x", "X-Trace": "1" },
      },
    });
    const s = payload.server as Record<string, unknown>;
    expect(s.command).toBeUndefined();
    expect(s.args).toBeUndefined();
    expect(s.env).toBeUndefined();
  });

  it("omits empty advanced fields and an unset lazy flag", () => {
    expect(mcpRegisterPayload({ name: "git", command: "uvx" })).toEqual({
      server: { name: "git", description: "", command: "uvx" },
    });
    expect(mcpRegisterPayload({ name: "r", transport: "http", url: "https://x.test/mcp" })).toEqual({
      server: { name: "r", description: "", url: "https://x.test/mcp" },
    });
  });

  it("prefills the form from a catalog entry, blank secrets per key", () => {
    const http: CatalogEntry = {
      name: "githubremote",
      category: "dev",
      url: "https://api.githubcopilot.com/mcp/",
      description: "GitHub's hosted MCP endpoint",
      needs: "Authorization: Bearer <GitHub PAT>",
      headers: ["Authorization"],
    };
    expect(mcpCatalogPrefill(http)).toEqual({
      name: "githubremote",
      transport: "http",
      command: "",
      args: "",
      url: "https://api.githubcopilot.com/mcp/",
      description: "GitHub's hosted MCP endpoint",
      env: "",
      headers: "Authorization: ",
    });
    const stdio: CatalogEntry = {
      name: "multi",
      category: "core",
      command: "npx",
      args: "-y multi",
      description: "d",
      env: ["A_KEY", "B_KEY"],
    };
    expect(mcpCatalogPrefill(stdio)).toEqual({
      name: "multi",
      transport: "stdio",
      command: "npx",
      args: "-y multi",
      url: "",
      description: "d",
      env: "A_KEY=\nB_KEY=",
      headers: "",
    });
  });
});
