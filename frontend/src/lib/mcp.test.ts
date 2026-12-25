// The rules of the MCP Servers page: checks, the body that is sent, and the sentences.
import { describe, expect, it } from "vitest";
import {
  CATALOG,
  CATEGORY_LABELS,
  filterCatalog,
  mcpAdvancedConfigured,
  mcpAttachConfirm,
  mcpAttachToast,
  mcpCatalogCats,
  mcpCatalogEmpty,
  mcpCatalogPrefill,
  mcpCommandLine,
  mcpCreatedToast,
  mcpDetachConfirm,
  mcpDetachToast,
  mcpEnableToast,
  mcpFormLazy,
  mcpFormRemote,
  mcpFormValid,
  mcpNeedsHint,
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
  mcpToolsLabel,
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
    expect(mcpCatalogEmpty("  nope  ")).toBe("No server matches “nope”.");
    expect(mcpCatalogEmpty("")).toBe("No server matches “”.");
  });
});

describe("the words of the known servers", () => {
  it("are plain: no dash asides, no names of environment variables", () => {
    for (const e of CATALOG) {
      expect(`${e.description} ${e.needs ?? ""}`, e.name).not.toMatch(/ — | · |\(env\)|_[A-Z]+_/);
      expect(e.description, e.name).toMatch(/\.$/);
    }
  });
  it("say what is needed for every server that asks for a key or a header", () => {
    for (const e of CATALOG) {
      if (e.env?.length || e.headers?.length) expect(e.needs, e.name).toBeTruthy();
    }
  });
});

describe("mcpNeedsHint", () => {
  const hint = (name: string) => mcpNeedsHint(CATALOG.find((e) => e.name === name));
  it("names the field for what is needed", () => {
    expect(hint("brave")).toBe("It needs a key. Fill that in under Keys and settings.");
    expect(hint("githubremote")).toBe("It needs an access token. Fill that in under Headers.");
    for (const name of ["filesystem", "postgres", "redis", "supabase", "neon", "stripe", "obsidian"]) {
      expect(hint(name), name).toMatch(/in place of the example/);
    }
    // Nothing in the form can hold a sign-in.
    expect(hint("linear")).toBe("It needs a sign-in in the browser the first time.");
    expect(hint("time")).toBeNull();
    expect(mcpNeedsHint(undefined)).toBeNull();
  });
});

describe("the row", () => {
  it("says how many tools a server gives, only while it is on and has said so", () => {
    expect(mcpToolsLabel({ attached: true, tool_count: 1 })).toBe("1 tool");
    expect(mcpToolsLabel({ attached: true, tool_count: 26 })).toBe("26 tools");
    expect(mcpToolsLabel({ attached: true, tool_count: 0 })).toBe("0 tools");
    expect(mcpToolsLabel({ attached: true })).toBeNull();
    expect(mcpToolsLabel({ attached: false, tool_count: 4 })).toBeNull();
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

  it("asks before turning on and names the exact program or address", () => {
    const program = mcpAttachConfirm(stdio);
    expect(program.title).toBe("Turn on fake?");
    expect(program.confirmLabel).toBe("Turn on");
    expect(program.message).toContain("starts the program “python” on this computer");
    expect(program.message).toContain("no keys but the ones you gave it");
    const service = mcpAttachConfirm(http);
    expect(service.title).toBe("Turn on remote?");
    expect(service.message).toContain("connects to “https://x.test/mcp”");
    expect(service.message).not.toContain("program");
    // A server with no command or address says so with an empty name, never "undefined".
    expect(mcpAttachConfirm({ id: "3", name: "bare" }).message).toContain("the program “” on");
    expect(mcpAttachConfirm({ id: "4", name: "barehttp", transport: "http" }).message).toContain("connects to “”");
  });

  it("asks before turning off and removing, as the dangerous pair", () => {
    expect(mcpDetachConfirm("fake")).toEqual({
      title: "Turn off fake?",
      message: "It stops, and your agents can no longer use its tools. You can turn it on again.",
      confirmLabel: "Turn off",
      danger: true,
    });
    expect(mcpRemoveConfirm("fake")).toEqual({
      title: "Remove fake?",
      message: "It stops if it is on, and its settings and keys are deleted. What it did stays in the log.",
      confirmLabel: "Remove",
      danger: true,
    });
  });

  it("counts the tools the answer names, and says it when there are none", () => {
    expect(mcpAttachToast("other", { tools: ["a", "b", "c"] })).toBe("other is on with 3 tools");
    expect(mcpAttachToast("other", { tools: ["a"] })).toBe("other is on with 1 tool");
    for (const none of [{ tools: [] }, {}, null, undefined]) {
      expect(mcpAttachToast("other", none)).toBe("other is on, but it has no tools");
    }
  });

  it("announces the other changes", () => {
    expect(mcpDetachToast("fake")).toBe("fake is off");
    expect(mcpRemoveToast("fake")).toBe("fake removed");
    expect(mcpEnableToast("fake", true)).toBe("fake turns on when AGEZT starts");
    expect(mcpEnableToast("fake", false)).toBe("fake stays off when AGEZT starts");
    expect(mcpCreatedToast("everything")).toBe("everything added. Turn it on to use its tools.");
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

  it("reads the one-tool switch", () => {
    expect(mcpFormLazy({ lazy: "true" })).toBe(true);
    expect(mcpFormLazy({ lazy: "" })).toBe(false);
    expect(mcpFormLazy({})).toBe(false);
  });

  it("opens More options only for what is behind it", () => {
    expect(mcpAdvancedConfigured({})).toBe(false);
    // Keys and headers are in plain sight, so they do not open it.
    expect(mcpAdvancedConfigured({ env: "A=1", headers: "X: 1" })).toBe(false);
    expect(mcpAdvancedConfigured({ tool_allow: "t" })).toBe(true);
    expect(mcpAdvancedConfigured({ lazy: "true" })).toBe(true);
  });

  it("titles the dialog with the preset's name or the fallback", () => {
    expect(mcpRegisterTitle({ name: "everything" })).toBe("Add everything");
    expect(mcpRegisterTitle({})).toBe("Add an MCP server");
    expect(mcpRegisterTitle(undefined)).toBe("Add an MCP server");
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
