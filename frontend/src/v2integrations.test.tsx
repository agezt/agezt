// @vitest-environment jsdom
// The V2 Integrations rows — Connect › Integrations (V2-3g-4): MCP Servers,
// ACP Agents and Connections, the shared MCP register dialog the legacy page
// opens too, and the rules moved up to `lib/{mcp,acp,connections}.ts`.
//
// WHAT THIS FILE IS
//
// V2-3g-4 is the last slice of the Connect section. It moves three surfaces
// (`components/v2/connect/mcp.tsx`, `acp.tsx`, `connections.tsx`) onto the V2
// layer, moves the MCP register form out of the hand-rolled `McpModal` +
// inline `NewServerForm` into the shared Radix dialog (`mcp-dialogs.tsx`) that
// BOTH shells open, and moves the three pages' rules, view types and payload
// builders UP into `lib/mcp.ts`, `lib/acp.ts` and `lib/connections.ts` (R2:
// the V2 layer may not import a feature). This file pins:
//
//   - MCP: the table (census subtitle, state badges, transport, launch line,
//     actions), the four actions with their confirms/toasts (attach, detach,
//     enable, remove), the failure toast, the expanding details row, the three
//     states (loading, error + retry, empty), the preset catalogue (chips,
//     search, added badge, Use prefill, empty sentence) and the shared register
//     dialog (validation, stdio/http payloads, advanced guardrails, lazy
//     toggle, prefill, cancel, error);
//   - ACP: the three stat tiles, each agent card (badges, default star,
//     version, launch/install copy + toasts, usage hints, docs link), the host
//     accordion with and without a default, refresh, and the three states;
//   - Connections: the Status cards (counts, items, +N more, the four actions
//     and their targets), the error-with-retry the legacy page never had, the
//     loading state and Refresh; the Provider Keys tab (preamble, filter,
//     keyless one-click connect, keyed attach with its env combobox / model
//     combobox / default-brain checkbox, the exact payloads and toasts, the
//     custom provider card with its validation, family toggle, payloads and
//     reset), and its error state;
//   - the wiring: `App.tsx` renders all three under `?v2=1`, the legacy pages
//     read the same rules and the MCP legacy page opens the one dialog, the
//     barrel and the ratchets point at the lib files, `types.ts` is gone and
//     the ds.v2 ledger entry is paid.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";

const { getJSON, postJSON, postAction, toast, confirm } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

import { McpV2 } from "@/components/v2/connect/mcp";
import { McpRegisterDialog } from "@/components/v2/connect/mcp-dialogs";
import { AcpV2 } from "@/components/v2/connect/acp";
import { ConnectionsV2 } from "@/components/v2/connect/connections";
import {
  ACP_HOST_HINT,
  ACP_HOST_NO_DEFAULT_HINT,
  ACP_TITLE,
} from "@/lib/acp";
import {
  CONNECTIONS_TITLE,
  connectionCustomConnectPayload,
  connectionCustomKeyPayload,
  connectionCustomSeed,
  connectionDefaultModelBody,
  connectionDefaultProviderBody,
} from "@/lib/connections";
import {
  CATALOG,
  MCP_CATALOG_FILTER_LABEL,
  MCP_FORM_DIALOG_DESCRIPTION,
  MCP_FORM_NAME_HELP,
  MCP_TITLE,
  mcpAttachConfirm,
  mcpCatalogPrefill,
  type MCPServer,
} from "@/lib/mcp";

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a control down.
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  Element.prototype.releasePointerCapture = function () {};
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  toast.mockReset();
  confirm.mockReset();
  postJSON.mockResolvedValue({});
  postAction.mockResolvedValue({});
  confirm.mockResolvedValue(true);
});

afterEach(cleanup);

// ═══════════════════════════════ MCP Servers ═══════════════════════════════

const mcpTwo = {
  servers: [
    {
      id: "01A",
      name: "fake",
      command: "python",
      args: ["server.py"],
      enabled: true,
      attached: true,
      tool_count: 2,
      transport: "stdio",
      description: "does things",
      env_keys: ["GITHUB_TOKEN"],
      header_keys: ["Authorization"],
      tool_allow: ["create_issue", "get_file"],
    },
    {
      id: "01B",
      name: "other",
      command: "npx",
      args: ["-y", "srv"],
      enabled: false,
      attached: false,
      transport: "stdio",
    },
  ],
  count: 2,
  attached_count: 1,
};

async function renderMcp(servers: unknown = mcpTwo) {
  getJSON.mockResolvedValue(servers);
  render(<McpV2 />);
  await screen.findByRole("heading", { name: MCP_TITLE });
  await waitFor(() => expect(screen.queryByText("Loading MCP Servers…")).toBeNull());
  return { dialog: () => screen.getByRole("dialog") };
}

describe("McpV2 — the table and its states", () => {
  it("renders the census subtitle, state badges, transport, launch line and actions", async () => {
    await renderMcp();
    expect(getJSON).toHaveBeenCalledWith("/api/mcp");
    expect(screen.getByText("2 server(s) · 1 attached")).toBeTruthy();
    expect(screen.getByText("attached · 2 tools")).toBeTruthy();
    expect(screen.getByText("registered")).toBeTruthy();
    expect(screen.getByText("auto-attach")).toBeTruthy();
    expect(screen.getByText("python server.py")).toBeTruthy();
    expect(screen.getAllByText("stdio").length).toBe(2);
    // Attach only for detached, Detach only for attached
    expect(screen.queryByRole("button", { name: "Attach fake" })).toBeNull();
    expect(screen.getByRole("button", { name: "Detach fake" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Attach other" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Detach other" })).toBeNull();
    expect(screen.getByRole("button", { name: "Disable auto-attach for fake" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enable auto-attach for other" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove other" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Details fake" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Popular servers/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Register server/ })).toBeTruthy();
  });

  it("shows a remote badge and the URL for an http server", async () => {
    await renderMcp({
      servers: [
        {
          id: "01R",
          name: "remote",
          transport: "http",
          url: "https://api.example.com/mcp",
          enabled: false,
          attached: false,
        },
      ],
    });
    expect(screen.getAllByText("remote").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("https://api.example.com/mcp")).toBeTruthy();
    expect(screen.getByText("registered")).toBeTruthy();
  });

  it("renders the shared LoadingState before the daemon answers", async () => {
    getJSON.mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<McpV2 />);
    expect(await screen.findByText("Loading MCP Servers…")).toBeTruthy();
    unmount();
  });

  it("renders an ErrorState with a retry that re-reads", async () => {
    getJSON.mockRejectedValueOnce(new Error("daemon down")).mockResolvedValue(mcpTwo);
    render(<McpV2 />);
    expect(await screen.findByText("daemon down")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("fake")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it("renders the shared EmptyState when nothing is registered", async () => {
    getJSON.mockResolvedValue({ servers: [], count: 0, attached_count: 0 });
    render(<McpV2 />);
    expect(await screen.findByText("No MCP servers yet")).toBeTruthy();
    expect(screen.getByText(/Register one here/)).toBeTruthy();
    expect(screen.getByText("0 server(s) · 0 attached")).toBeTruthy();
  });

  it("refresh re-reads /api/mcp", async () => {
    await renderMcp();
    getJSON.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/mcp"));
  });
});

describe("McpV2 — the actions", () => {
  it("attach asks for confirmation, posts the ref, reports the tool count and reloads", async () => {
    postAction.mockResolvedValue({ tools: ["mcp_other_a", "mcp_other_b", "mcp_other_c"] });
    await renderMcp();
    const other = mcpTwo.servers[1] as unknown as MCPServer;
    fireEvent.click(screen.getByRole("button", { name: "Attach other" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(mcpAttachConfirm(other)));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/mcp/attach", { ref: "other" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("other attached — 3 tool(s) live", "success"),
    );
    expect(getJSON.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("attach stopped by the confirm posts nothing", async () => {
    confirm.mockResolvedValue(false);
    await renderMcp();
    fireEvent.click(screen.getByRole("button", { name: "Attach other" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();
  });

  it("detach posts /api/mcp/detach with its own confirm and toast", async () => {
    await renderMcp();
    fireEvent.click(screen.getByRole("button", { name: "Detach fake" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Detach fake?",
          confirmLabel: "Detach",
          danger: true,
        }),
      ),
    );
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/mcp/detach", { ref: "fake" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("fake detached", "success"));
  });

  it("auto-attach toggle posts /api/mcp/enable with the flipped flag and its toast", async () => {
    await renderMcp();
    fireEvent.click(screen.getByRole("button", { name: "Disable auto-attach for fake" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/mcp/enable", {
        ref: "fake",
        enabled: "false",
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("fake will not auto-attach at start", "success"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Enable auto-attach for other" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/mcp/enable", {
        ref: "other",
        enabled: "true",
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("other will auto-attach at start", "success"),
    );
  });

  it("remove asks with its own confirm, posts /api/mcp/remove and toasts", async () => {
    await renderMcp();
    fireEvent.click(screen.getByRole("button", { name: "Remove other" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Remove server other?",
          confirmLabel: "Remove",
          danger: true,
        }),
      ),
    );
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/mcp/remove", { ref: "other" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("other removed", "success"));
  });

  it("a failed action toasts the daemon's message as an error", async () => {
    postAction.mockRejectedValue(new Error("attach exploded"));
    await renderMcp();
    fireEvent.click(screen.getByRole("button", { name: "Attach other" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("attach exploded", "error"));
  });

  it("expands and collapses the details row with env, headers, tools and description", async () => {
    await renderMcp();
    const btn = screen.getByRole("button", { name: "Details fake" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("env: GITHUB_TOKEN")).toBeTruthy();
    expect(screen.getByText("headers: Authorization")).toBeTruthy();
    expect(screen.getByText("tools: create_issue, get_file")).toBeTruthy();
    expect(screen.getByText("does things")).toBeTruthy();
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("env: GITHUB_TOKEN")).toBeNull();
  });
});

describe("McpV2 — the preset catalogue", () => {
  it("filters by category chip and search, marks added presets, and Use opens the prefilled dialog", async () => {
    await renderMcp({
      servers: [
        {
          id: "01A",
          name: "firecrawl",
          command: "npx",
          args: ["-y", "firecrawl-mcp"],
          enabled: false,
          attached: false,
          transport: "stdio",
        },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: /Popular servers/ }));
    const list = await screen.findByRole("list", { name: "Popular servers" });
    expect(within(list).getByText("firecrawl")).toBeTruthy();
    expect(within(list).getByText("added")).toBeTruthy();
    const fireBtn = within(list).getByRole("button", { name: "Use firecrawl" }) as HTMLButtonElement;
    expect(fireBtn.disabled).toBe(true);

    const chips = screen.getByRole("group", { name: MCP_CATALOG_FILTER_LABEL });
    fireEvent.click(within(chips).getByRole("button", { name: /Databases/ }));
    expect(within(list).queryByText("firecrawl")).toBeNull();
    expect(within(list).getByText("mongodb")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search catalog"), { target: { value: "qdrant" } });
    expect(within(list).getByText("qdrant")).toBeTruthy();
    expect(within(list).queryByText("mongodb")).toBeNull();

    fireEvent.change(screen.getByLabelText("Search catalog"), { target: { value: "nope" } });
    expect(screen.getByText("No presets match “nope”.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search catalog"), { target: { value: "" } });
    fireEvent.click(within(chips).getByRole("button", { name: /^All/ }));
    fireEvent.click(within(list).getByRole("button", { name: "Use everything" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Register everything")).toBeTruthy();
    expect((within(dialog).getByLabelText("Server name") as HTMLInputElement).value).toBe(
      "everything",
    );
    expect((within(dialog).getByLabelText("Server command") as HTMLInputElement).value).toBe(
      "npx",
    );
    expect((within(dialog).getByLabelText("Server arguments") as HTMLInputElement).value).toBe(
      "-y @modelcontextprotocol/server-everything",
    );
    expect(screen.queryByRole("list", { name: "Popular servers" })).toBeNull();
  });
});

describe("McpRegisterDialog — the shared register form", () => {
  it("validates the name and command, submits the stdio payload, and reports the created name", async () => {
    const onCreated = vi.fn();
    const onError = vi.fn();
    const onOpenChange = vi.fn();
    getJSON.mockResolvedValue({ servers: [], count: 0, attached_count: 0 });
    render(<McpV2 />);
    await screen.findByText("No MCP servers yet");
    fireEvent.click(screen.getByRole("button", { name: /Register server/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Register MCP server")).toBeTruthy();
    expect(within(dialog).getByText(MCP_FORM_DIALOG_DESCRIPTION)).toBeTruthy();

    const submit = () =>
      within(dialog).getByRole("button", { name: /Register server/ }) as HTMLButtonElement;
    expect(submit().disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText("Server name"), {
      target: { value: "my_server" },
    });
    fireEvent.change(within(dialog).getByLabelText("Server command"), {
      target: { value: "npx" },
    });
    expect(submit().disabled).toBe(true); // underscore name invalid
    expect(within(dialog).getByRole("alert").textContent).toBe(MCP_FORM_NAME_HELP);

    fireEvent.change(within(dialog).getByLabelText("Server name"), {
      target: { value: "everything" },
    });
    fireEvent.change(within(dialog).getByLabelText("Server arguments"), {
      target: { value: "-y @modelcontextprotocol/server-everything" },
    });
    expect(submit().disabled).toBe(false);
    fireEvent.click(submit());

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/mcp/add", {
        server: {
          name: "everything",
          description: "",
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-everything"],
        },
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "server everything registered — attach it to make its tools callable",
        "success",
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(getJSON.mock.calls.length).toBeGreaterThanOrEqual(2),
    );
    // The direct form's callbacks (the same contract the legacy page passes)
    const { unmount } = render(
      <McpRegisterDialog open onOpenChange={onOpenChange} onCreated={onCreated} onError={onError} />,
    );
    const d2 = screen.getByRole("dialog");
    fireEvent.click(within(d2).getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });

  it("in Remote mode requires a valid URL, hides the command, and posts url + headers without a command", async () => {
    render(
      <McpRegisterDialog
        open
        onOpenChange={() => {}}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remote (HTTP)" }));
    const submit = () =>
      within(dialog).getByRole("button", { name: /Register server/ }) as HTMLButtonElement;
    fireEvent.change(within(dialog).getByLabelText("Server name"), {
      target: { value: "githubremote" },
    });
    expect(within(dialog).queryByLabelText("Server command")).toBeNull();
    expect(submit().disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText("Server URL"), {
      target: { value: "not a url" },
    });
    expect(submit().disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Server URL"), {
      target: { value: "https://api.example.com/mcp" },
    });
    expect(submit().disabled).toBe(false);

    fireEvent.click(within(dialog).getByRole("button", { name: /Advanced guardrails/ }));
    fireEvent.change(within(dialog).getByLabelText("Server headers"), {
      target: { value: "Authorization: Bearer ghp_x" },
    });
    fireEvent.change(within(dialog).getByLabelText("Server tool allowlist"), {
      target: { value: "create_issue, search_code" },
    });
    const lazy = within(dialog).getByRole("button", { name: /Lazy dispatcher/ });
    expect(lazy.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(lazy);
    expect(lazy.getAttribute("aria-pressed")).toBe("true");
    expect(within(dialog).getByText("1 secret · 2 tools · lazy on")).toBeTruthy();
    fireEvent.click(submit());

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/mcp/add", {
        server: {
          name: "githubremote",
          description: "",
          url: "https://api.example.com/mcp",
          headers: { Authorization: "Bearer ghp_x" },
          tool_allow: ["create_issue", "search_code"],
          lazy: true,
        },
      }),
    );
    const posted = postJSON.mock.calls[0][1] as { server: Record<string, unknown> };
    expect(posted.server.command).toBeUndefined();
  });

  it("opens the advanced block when a prefill carries headers and shows the prefilled fields", () => {
    const entry = CATALOG.find((e) => e.name === "githubremote")!;
    render(
      <McpRegisterDialog
        open
        onOpenChange={() => {}}
        initial={mcpCatalogPrefill(entry)}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Register githubremote")).toBeTruthy();
    expect((within(dialog).getByLabelText("Server URL") as HTMLInputElement).value).toBe(
      "https://api.githubcopilot.com/mcp/",
    );
    expect(within(dialog).getByLabelText("Server headers")).toBeTruthy();
    expect(
      (within(dialog).getByLabelText("Server headers") as HTMLTextAreaElement).value,
    ).toBe("Authorization: ");
    expect(within(dialog).getByText("1 secret · 0 tools · lazy off")).toBeTruthy();
  });

  it("reports a failed register through onError and does not call onCreated", async () => {
    const onCreated = vi.fn();
    const onError = vi.fn();
    postJSON.mockRejectedValue(new Error("bad server name"));
    render(
      <McpRegisterDialog open onOpenChange={() => {}} onCreated={onCreated} onError={onError} />,
    );
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Server name"), {
      target: { value: "git" },
    });
    fireEvent.change(within(dialog).getByLabelText("Server command"), {
      target: { value: "uvx" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Register server/ }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("bad server name"));
    expect(onCreated).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════ ACP Agents ═════════════════════════════════

const acpInventory = {
  os: "windows",
  active_command: "",
  installed_count: 1,
  missing_count: 1,
  agents: [
    {
      slug: "gemini",
      name: "Gemini CLI",
      bin: "gemini",
      command: "gemini --acp",
      description: "Gemini native ACP agent",
      installed: true,
      version: "0.50.0",
      path: "C:\\tools\\gemini.exe",
      active: true,
      install: "",
      docs: "https://example.test/docs",
    },
    {
      slug: "codex-acp",
      name: "Codex",
      bin: "",
      command: "",
      description: "Codex through ACP",
      installed: false,
      version: "",
      path: "",
      active: false,
      install: "npx --yes @agentclientprotocol/codex-acp",
    },
  ],
};

async function renderAcp(inv: unknown = acpInventory) {
  getJSON.mockResolvedValue(inv);
  render(<AcpV2 />);
  await screen.findByRole("heading", { name: ACP_TITLE });
  return inv as typeof acpInventory;
}

describe("AcpV2 — the inventory", () => {
  it("renders the heading, description and the three stat tiles", async () => {
    await renderAcp();
    expect(getJSON).toHaveBeenCalledWith("/api/acp/agents");
    expect(screen.getByText(/external coding agents that speak/i)).toBeTruthy();
    expect(screen.getByText("catalog")).toBeTruthy();
    expect(screen.getAllByText("installed").length).toBeGreaterThanOrEqual(2); // tile + badge
    expect(screen.getAllByText("missing").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getAllByText("1").length).toBe(2);
  });

  it("shows each agent's metadata, badges, default star, versions, hints and docs link", async () => {
    await renderAcp();
    await screen.findByText("Gemini CLI");
    expect(screen.getByText("Codex")).toBeTruthy();
    expect(screen.getByText("gemini")).toBeTruthy();
    expect(screen.getByText("codex-acp")).toBeTruthy();
    expect(screen.getByText("0.50.0")).toBeTruthy();
    const geminiCard = screen.getByRole("region", { name: "Gemini CLI" });
    expect(within(geminiCard).getByTitle("Configured default ACP agent")).toBeTruthy();
    const codexCard = screen.getByRole("region", { name: "Codex" });
    expect(within(codexCard).queryByTitle("Configured default ACP agent")).toBeNull();
    expect(screen.getByText("Gemini native ACP agent")).toBeTruthy();
    expect(screen.getByText(/default acp agent/i)).toBeTruthy();
    expect(screen.getByText(/Install: npx --yes/)).toBeTruthy();
    const docs = screen.getByRole("link", { name: /docs/i });
    expect(docs.getAttribute("href")).toBe("https://example.test/docs");
    expect(docs.getAttribute("title")).toBe("Open docs");
  });

  it("copies the launch command and the install command, each with its toast", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    await renderAcp();
    const launch = await screen.findByTitle("Copy launch command");
    expect(launch.textContent).toContain("gemini --acp");
    fireEvent.click(launch);
    expect(writeText).toHaveBeenCalledWith("gemini --acp");
    expect(toast).toHaveBeenCalledWith("command copied", "success");
    const install = screen.getByTitle("Copy install command");
    expect(install.textContent).toContain("npx --yes @agentclientprotocol/codex-acp");
    fireEvent.click(install);
    expect(writeText).toHaveBeenCalledWith("npx --yes @agentclientprotocol/codex-acp");
    expect(toast).toHaveBeenCalledWith("install command copied", "success");
  });

  it("summarises the host disclosure and shows OS + hint once opened", async () => {
    await renderAcp();
    const trigger = screen.getByRole("button", {
      name: /Host & usage · no default agent configured/,
    });
    fireEvent.click(trigger);
    expect(await screen.findByText("windows")).toBeTruthy();
    expect(screen.getByText(ACP_HOST_NO_DEFAULT_HINT)).toBeTruthy();
    expect(screen.getByText(ACP_HOST_HINT)).toBeTruthy();
  });

  it("names the configured default in the host disclosure", async () => {
    await renderAcp({ ...acpInventory, os: "linux", active_command: "gemini --acp" });
    const trigger = screen.getByRole("button", { name: "Host & usage" });
    expect(trigger.textContent).toBe("Host & usage");
    fireEvent.click(trigger);
    expect(await screen.findByText("linux")).toBeTruthy();
    expect(screen.getByText("gemini --acp")).toBeTruthy();
    expect(screen.getByText(/^default:/)).toBeTruthy();
    expect(screen.queryByText(ACP_HOST_NO_DEFAULT_HINT)).toBeNull();
  });

  it("re-scans the host from the refresh button", async () => {
    await renderAcp();
    getJSON.mockClear();
    fireEvent.click(screen.getByTitle("Re-scan host"));
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/acp/agents"));
  });

  it("renders the shared LoadingState before the daemon answers", async () => {
    getJSON.mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<AcpV2 />);
    expect(await screen.findByText("Loading ACP Agents…")).toBeTruthy();
    unmount();
  });

  it("renders an ErrorState with a retry that re-reads", async () => {
    getJSON.mockRejectedValueOnce(new Error("connection refused")).mockResolvedValue(acpInventory);
    render(<AcpV2 />);
    expect(await screen.findByText("connection refused")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("Gemini CLI")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it("renders the shared EmptyState for an empty catalog", async () => {
    await renderAcp({
      os: "linux",
      active_command: "gemini",
      agents: [],
      installed_count: 0,
      missing_count: 0,
    });
    expect(await screen.findByText("No ACP agents in the catalog")).toBeTruthy();
    expect(screen.getByText("The catalog is empty.")).toBeTruthy();
  });
});

// ═══════════════════════════════ Connections ════════════════════════════════

const connCatalog = {
  providers: [
    {
      id: "deepseek",
      name: "DeepSeek",
      credentialed: true,
      env: ["DEEPSEEK_API_KEY"],
      family: "openai-compatible",
      api: "https://api.deepseek.com",
      model_count: 1,
      models: [{ id: "deepseek-chat" }],
    },
    {
      id: "openai",
      name: "OpenAI",
      credentialed: false,
      env: ["OPENAI_API_KEY"],
      family: "openai",
      model_count: 2,
      models: [{ id: "gpt-4o" }, { id: "gpt-4o-mini" }],
    },
    {
      id: "ollama",
      name: "Ollama",
      credentialed: false,
      env: [],
      family: "ollama",
      api: "http://localhost:11434/v1",
      model_count: 1,
      models: [{ id: "llama3.2" }],
    },
  ],
};
const connChannels = {
  channels: [
    { kind: "telegram", display: "Telegram", live: true, configured: true },
    { kind: "irc", display: "IRC", live: false, configured: true },
  ],
};
const connMcp = { servers: [{ name: "fetch", attached: true, enabled: true }] };
const connNodes = {
  nodes: [
    { name: "local", local: true, reachable: true },
    { name: "nodeB", reachable: true, version: "peer-1" },
  ],
};

function connectionsGet(path: string, over: Partial<Record<string, unknown>> = {}) {
  if (path in over) return over[path];
  if (path === "/api/catalog") return Promise.resolve(connCatalog);
  if (path === "/api/channels") return Promise.resolve(connChannels);
  if (path === "/api/mcp") return Promise.resolve(connMcp);
  if (path === "/api/nodes") return Promise.resolve(connNodes);
  return Promise.resolve({});
}

async function renderConnections(over: Partial<Record<string, unknown>> = {}) {
  getJSON.mockImplementation((path: string) => connectionsGet(path, over));
  render(<ConnectionsV2 />);
  await screen.findByRole("heading", { name: CONNECTIONS_TITLE });
}

async function openKeysTab() {
  fireEvent.mouseDown(screen.getByRole("tab", { name: /provider keys/i }));
  await screen.findByText(/env var names are taken from the catalog/i);
}

describe("ConnectionsV2 — the Status tab", () => {
  it("renders the four cards with counts, items and actions", async () => {
    await renderConnections();
    await screen.findByText("DeepSeek");
    expect(getJSON).toHaveBeenCalledWith("/api/catalog");
    expect(getJSON).toHaveBeenCalledWith("/api/channels");
    expect(getJSON).toHaveBeenCalledWith("/api/mcp");
    expect(getJSON).toHaveBeenCalledWith("/api/nodes");
    expect(screen.getByText(/What's actually wired up/)).toBeTruthy();

    const prov = screen.getByRole("region", { name: "AI Providers" });
    expect(within(prov).getByText("DeepSeek")).toBeTruthy();
    expect(prov.textContent).toContain("1");
    expect(prov.textContent).toContain("keyed");
    expect(prov.textContent).toContain("/ 3");
    expect(within(prov).getByRole("button", { name: /Add provider/ })).toBeTruthy();

    const chan = screen.getByRole("region", { name: "Channels" });
    expect(within(chan).getByText("Telegram")).toBeTruthy();
    expect(within(chan).getByText("IRC (restart to start)")).toBeTruthy();
    expect(chan.textContent).toContain("live");
    expect(chan.textContent).toContain("/ 2");
    expect(within(chan).getByRole("button", { name: /Manage channels/ })).toBeTruthy();

    const mcp = screen.getByRole("region", { name: "MCP Servers" });
    expect(within(mcp).getByText("fetch")).toBeTruthy();
    expect(mcp.textContent).toContain("attached");
    expect(within(mcp).getByRole("button", { name: /Manage MCP/ })).toBeTruthy();

    const nodes = screen.getByRole("region", { name: "Nodes" });
    expect(within(nodes).getByText("local (local)")).toBeTruthy();
    expect(within(nodes).getByText("nodeB")).toBeTruthy();
    expect(nodes.textContent).toContain("reachable");
    expect(nodes.textContent).toContain("/ 2");
    expect(within(nodes).getByRole("button", { name: /Manage nodes/ })).toBeTruthy();
  });

  it("'Add provider' switches to the Provider Keys panel without touching the address", async () => {
    location.hash = "";
    await renderConnections();
    await screen.findByText("DeepSeek");
    fireEvent.click(screen.getByRole("button", { name: /add provider/i }));
    await screen.findByText(/env var names are taken from the catalog/i);
    expect(location.hash).not.toBe("#quickconnect");
    expect(
      screen.getByRole("tab", { name: /provider keys/i }).getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("the section actions navigate by hash", async () => {
    await renderConnections();
    await screen.findByText("DeepSeek");
    location.hash = "";
    fireEvent.click(screen.getByRole("button", { name: /manage channels/i }));
    expect(location.hash).toBe("#channels");
    fireEvent.click(screen.getByRole("button", { name: /manage mcp/i }));
    expect(location.hash).toBe("#mcp");
    fireEvent.click(screen.getByRole("button", { name: /manage nodes/i }));
    expect(location.hash).toBe("#config");
  });

  it("shows each section's empty hint when there is nothing to list", async () => {
    await renderConnections({
      "/api/catalog": { providers: [] },
      "/api/channels": { channels: [] },
      "/api/mcp": { servers: [] },
      "/api/nodes": { nodes: [] },
    });
    expect(await screen.findByText("No provider connected")).toBeTruthy();
    expect(screen.getByText("No channel live")).toBeTruthy();
    expect(screen.getByText("No MCP server attached")).toBeTruthy();
    expect(screen.getByText("No peer nodes configured")).toBeTruthy();
  });

  it("folds more than eight items behind +N more", async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      id: `p${i}`,
      name: `Provider ${i}`,
      credentialed: true,
    }));
    await renderConnections({ "/api/catalog": { providers: many } });
    const prov = await screen.findByRole("region", { name: "AI Providers" });
    expect(prov.textContent).toContain("+2 more");
    expect(within(prov).getByText("Provider 7")).toBeTruthy();
    expect(within(prov).queryByText("Provider 8")).toBeNull();
  });

  it("a failed read renders the ErrorState with a retry that re-reads all four", async () => {
    let fail = true;
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/channels" && fail) return Promise.reject(new Error("channels down"));
      return connectionsGet(path);
    });
    render(<ConnectionsV2 />);
    expect(await screen.findByText("channels down")).toBeTruthy();
    expect(screen.queryByText("No provider connected")).toBeNull();
    fail = false;
    getJSON.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("DeepSeek")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(4);
  });

  it("shows the shared LoadingState before the four reads answer", async () => {
    getJSON.mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<ConnectionsV2 />);
    expect(await screen.findByText("Loading Connections…")).toBeTruthy();
    unmount();
  });

  it("Refresh re-reads the four sources", async () => {
    await renderConnections();
    await screen.findByText("DeepSeek");
    getJSON.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(4));
  });
});

describe("ConnectionsV2 — the Provider Keys tab", () => {
  it("shows the preamble, the filter, the keyless and keyed splits and the custom card", async () => {
    await renderConnections();
    await openKeysTab();
    expect(screen.getByLabelText("Filter providers")).toBeTruthy();
    expect(screen.getByText("DEEPSEEK_API_KEY")).toBeTruthy();
    expect(screen.getByText("OPENAI_API_KEY")).toBeTruthy();

    const keyless = screen.getByRole("region", { name: "Keyless (local runtimes)" });
    expect(within(keyless).getByText("Ollama")).toBeTruthy();
    expect(within(keyless).getByText("ollama")).toBeTruthy();
    expect(within(keyless).getByText("http://localhost:11434/v1")).toBeTruthy();
    expect(within(keyless).getByRole("button", { name: "Connect" })).toBeTruthy();

    const keyed = screen.getByRole("region", { name: "API-key providers" });
    expect(within(keyed).getByText("DeepSeek")).toBeTruthy();
    expect(within(keyed).getByText("OpenAI")).toBeTruthy();
    expect(within(keyed).getByText("keyed")).toBeTruthy();
    expect(within(keyed).getByText("1 models")).toBeTruthy();
    expect(within(keyed).getByText("2 models")).toBeTruthy();
    expect(within(keyed).getByTitle("Replace DeepSeek key")).toBeTruthy();
    expect(within(keyed).getByTitle("Save OpenAI key")).toBeTruthy();
    expect(within(keyed).getByRole("button", { name: "Replace key" })).toBeTruthy();
    expect(within(keyed).getByRole("button", { name: "Save key" })).toBeTruthy();

    const custom = screen.getByRole("region", { name: "Anything else" });
    expect(within(custom).getByText("Custom provider")).toBeTruthy();
    expect(within(custom).getByText("Any OpenAI- or Anthropic-compatible API")).toBeTruthy();
    expect(within(custom).getByRole("button", { name: "Connect custom provider" })).toBeTruthy();
  });

  it("attaches a key to a catalog-known provider with the catalog's env and refreshes", async () => {
    await renderConnections();
    await openKeysTab();
    const keyed = screen.getByRole("region", { name: "API-key providers" });
    fireEvent.change(within(keyed).getByLabelText("OpenAI key"), { target: { value: "sk-test" } });
    let release: () => void = () => {};
    postJSON.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({});
        }),
    );
    fireEvent.click(within(keyed).getByRole("button", { name: "Save key" }));
    // While the attach is in flight the row's save button is disabled.
    const saveBtn = within(keyed).getByRole("button", { name: "Save key" }) as HTMLButtonElement;
    await waitFor(() => expect(saveBtn.disabled).toBe(true));
    release();
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/provider/keys/add", {
        provider: "openai",
        env: "OPENAI_API_KEY",
        label: "default",
        value: "sk-test",
        active: true,
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Keyed OpenAI", "success"));
    expect(getJSON.mock.calls.filter((c) => c[0] === "/api/catalog").length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it("refuses an empty key with the error toast and posts nothing", async () => {
    await renderConnections();
    await openKeysTab();
    const keyed = screen.getByRole("region", { name: "API-key providers" });
    fireEvent.click(within(keyed).getByRole("button", { name: "Save key" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Paste a key first", "error"));
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("picks the default model from the combobox and sets it as default brain in one step", async () => {
    await renderConnections();
    await openKeysTab();
    const keyed = screen.getByRole("region", { name: "API-key providers" });
    fireEvent.click(within(keyed).getByRole("button", { name: "OpenAI default model" }));
    const listbox = await screen.findByRole("listbox", { name: "OpenAI default model" });
    fireEvent.click(within(listbox).getByRole("option", { name: "gpt-4o-mini" }));
    await waitFor(() =>
      expect(within(keyed).getByRole("button", { name: "OpenAI default model" }).textContent).toBe(
        "gpt-4o-mini",
      ),
    );
    const checkbox = within(keyed).getByRole("checkbox", {
      name: "Set OpenAI as default brain",
    });
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    fireEvent.change(within(keyed).getByLabelText("OpenAI key"), { target: { value: "sk-test" } });
    fireEvent.click(within(keyed).getByRole("button", { name: "Save key" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/provider/keys/add", {
        provider: "openai",
        env: "OPENAI_API_KEY",
        label: "default",
        value: "sk-test",
        active: true,
      }),
    );
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", connectionDefaultProviderBody("openai"));
    expect(postJSON).toHaveBeenCalledWith(
      "/api/config/set",
      connectionDefaultModelBody("gpt-4o-mini"),
    );
    expect(postJSON).toHaveBeenCalledWith("/api/provider/reload", {});
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Keyed OpenAI — now the default brain", "success"),
    );
  });

  it("connects a keyless local runtime in one click with the empty-env payload", async () => {
    await renderConnections();
    await openKeysTab();
    const keyless = screen.getByRole("region", { name: "Keyless (local runtimes)" });
    fireEvent.click(within(keyless).getByRole("button", { name: "Connect" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/provider/connect", {
        id: "ollama",
        name: "Ollama",
        api: "http://localhost:11434/v1",
        env: "",
        model: "llama3.2",
        npm: "@ai-sdk/openai-compatible",
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Connected Ollama", "success"));
  });

  it("labels a credentialed keyless runtime Reconnect and shows the no-key note without an api", async () => {
    await renderConnections({
      "/api/catalog": {
        providers: [
          { id: "local", name: "Local", credentialed: true, env: [], family: "ollama", models: [] },
        ],
      },
    });
    await openKeysTab();
    const keyless = screen.getByRole("region", { name: "Keyless (local runtimes)" });
    expect(within(keyless).getByText("local runtime · no key required")).toBeTruthy();
    expect(within(keyless).getByRole("button", { name: "Reconnect" })).toBeTruthy();
  });

  it("offers a multi-env provider a combobox and a free-text model input", async () => {
    await renderConnections({
      "/api/catalog": {
        providers: [
          {
            id: "multi",
            name: "Multi",
            credentialed: false,
            env: ["A_KEY", "B_KEY"],
            family: "openai-compatible",
            models: [],
            model_count: 0,
          },
        ],
      },
    });
    await openKeysTab();
    const keyed = screen.getByRole("region", { name: "API-key providers" });
    const envBtn = within(keyed).getByRole("button", { name: "Multi env" });
    expect(envBtn.textContent).toBe("A_KEY");
    fireEvent.click(envBtn);
    const listbox = await screen.findByRole("listbox", { name: "Multi env" });
    fireEvent.click(within(listbox).getByRole("option", { name: "B_KEY" }));
    await waitFor(() =>
      expect(within(keyed).getByRole("button", { name: "Multi env" }).textContent).toBe("B_KEY"),
    );

    const model = within(keyed).getByLabelText("Multi default model") as HTMLInputElement;
    expect(model.value).toBe("");
    const cb = within(keyed).getByRole("checkbox", {
      name: "Set Multi as default brain",
    }) as HTMLButtonElement;
    expect(cb.disabled).toBe(true);
    fireEvent.change(model, { target: { value: "m-1" } });
    expect(cb.disabled).toBe(false);
    fireEvent.click(cb);
    fireEvent.change(within(keyed).getByLabelText("Multi key"), { target: { value: "k-1" } });
    fireEvent.click(within(keyed).getByRole("button", { name: "Save key" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/provider/keys/add", {
        provider: "multi",
        env: "B_KEY",
        label: "default",
        value: "k-1",
        active: true,
      }),
    );
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
      name: "AGEZT_MODEL",
      value: "m-1",
    });
  });

  it("filters the providers by name or id and restores them when cleared", async () => {
    await renderConnections();
    await openKeysTab();
    fireEvent.change(screen.getByLabelText("Filter providers"), { target: { value: "open" } });
    const keyed = screen.getByRole("region", { name: "API-key providers" });
    expect(within(keyed).getByText("OpenAI")).toBeTruthy();
    expect(within(keyed).queryByText("DeepSeek")).toBeNull();
    expect(screen.queryByRole("region", { name: "Keyless (local runtimes)" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Filter providers"), { target: { value: "" } });
    expect(within(keyed).getByText("DeepSeek")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Keyless (local runtimes)" })).toBeTruthy();
  });

  it("a failed catalog read renders the ErrorState with a retry that re-reads", async () => {
    let fail = true;
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/catalog" && fail) return Promise.reject(new Error("no catalog"));
      return connectionsGet(path);
    });
    render(<ConnectionsV2 />);
    // The Status tab fails with the same catalog error instead of four empty cards.
    expect(await screen.findByText("no catalog")).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /provider keys/i }));
    // The Keys tab reads the catalog itself and fails the same way.
    const retry = await screen.findByRole("button", { name: /Try again/ });
    expect(screen.getByText("no catalog")).toBeTruthy();
    fail = false;
    getJSON.mockClear();
    fireEvent.click(retry);
    expect(await screen.findByText(/env var names are taken from the catalog/i)).toBeTruthy();
    expect(screen.getByText("DEEPSEEK_API_KEY")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith("/api/catalog");
  });
});

describe("ConnectionsV2 — the custom provider card", () => {
  async function openCustom() {
    await renderConnections();
    await openKeysTab();
    return screen.getByRole("region", { name: "Anything else" });
  }

  it("refuses a blank form and an invalid env var without posting", async () => {
    const custom = await openCustom();
    fireEvent.click(within(custom).getByRole("button", { name: "Connect custom provider" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Fill name, URL, model and key", "error"),
    );
    expect(postJSON).not.toHaveBeenCalled();

    fireEvent.change(within(custom).getByLabelText("Provider name"), {
      target: { value: "My Prov" },
    });
    fireEvent.change(within(custom).getByLabelText("Base URL"), {
      target: { value: "https://api.myprov.test/v1" },
    });
    fireEvent.change(within(custom).getByLabelText("Env var"), { target: { value: "lower" } });
    fireEvent.change(within(custom).getByLabelText("Model"), { target: { value: "my-model" } });
    fireEvent.change(within(custom).getByLabelText("API key"), { target: { value: "sk-custom" } });
    fireEvent.click(within(custom).getByRole("button", { name: "Connect custom provider" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Key env must be UPPER_SNAKE (e.g. MYPROV_API_KEY)",
        "error",
      ),
    );
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("connects with the family toggle, exact payloads, default writes and resets the form", async () => {
    const custom = await openCustom();
    expect(within(custom).getByText("custom-provider")).toBeTruthy();
    fireEvent.change(within(custom).getByLabelText("Provider name"), {
      target: { value: "My Prov" },
    });
    expect(within(custom).getByText("my-prov")).toBeTruthy();
    fireEvent.change(within(custom).getByLabelText("Base URL"), {
      target: { value: "https://api.myprov.test/v1" },
    });
    fireEvent.change(within(custom).getByLabelText("Model"), {
      target: { value: "my-model" },
    });
    fireEvent.change(within(custom).getByLabelText("API key"), {
      target: { value: "sk-custom" },
    });
    const group = within(custom).getByRole("group", { name: "Compatibility" });
    const anthropic = within(group).getByRole("button", { name: "Anthropic" });
    const openai = within(group).getByRole("button", { name: "OpenAI" });
    expect(openai.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(anthropic);
    expect(anthropic.getAttribute("aria-pressed")).toBe("true");
    expect(openai.getAttribute("aria-pressed")).toBe("false");

    const cb = within(custom).getByRole("checkbox", {
      name: "Set custom provider as default brain",
    }) as HTMLButtonElement;
    expect(cb.disabled).toBe(false);
    fireEvent.click(cb);
    expect(cb.getAttribute("aria-checked")).toBe("true");

    const state = {
      name: "My Prov",
      api: "https://api.myprov.test/v1",
      env: "",
      model: "my-model",
      key: "sk-custom",
      family: "anthropic" as const,
      makeDefault: true,
    };
    fireEvent.click(within(custom).getByRole("button", { name: "Connect custom provider" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/provider/connect", connectionCustomConnectPayload(state)),
    );
    expect(postJSON).toHaveBeenCalledWith(
      "/api/provider/keys/add",
      connectionCustomKeyPayload(state),
    );
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
      name: "AGEZT_PROVIDER",
      value: "my-prov",
    });
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
      name: "AGEZT_MODEL",
      value: "my-model",
    });
    expect(postJSON).toHaveBeenCalledWith("/api/provider/reload", {});
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Connected My Prov — now the default brain", "success"),
    );
    await waitFor(() =>
      expect((within(custom).getByLabelText("Provider name") as HTMLInputElement).value).toBe(""),
    );
    expect(within(custom).getByText("custom-provider")).toBeTruthy();
    expect(connectionCustomSeed().family).toBe("openai-compatible");
  });

  it("toasts the daemon's message when the connect fails", async () => {
    const custom = await openCustom();
    postJSON.mockRejectedValueOnce(new Error("boom"));
    fireEvent.change(within(custom).getByLabelText("Provider name"), {
      target: { value: "My Prov" },
    });
    fireEvent.change(within(custom).getByLabelText("Base URL"), {
      target: { value: "https://api.myprov.test/v1" },
    });
    fireEvent.change(within(custom).getByLabelText("Model"), {
      target: { value: "my-model" },
    });
    fireEvent.change(within(custom).getByLabelText("API key"), {
      target: { value: "sk-custom" },
    });
    fireEvent.click(within(custom).getByRole("button", { name: "Connect custom provider" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("My Prov: boom", "error"));
  });
});

// ═════════════════════════ the wiring and the one copy ══════════════════════

describe("V2-3g-4 — the wiring and the one copy of the rules", () => {
  it("wires McpV2, AcpV2 and ConnectionsV2 into the App's V2 dispatch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/connect/mcp")');
    expect(app).toContain('import("@/components/v2/connect/acp")');
    expect(app).toContain('import("@/components/v2/connect/connections")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/connect\/mcp"\)\.then\(\(m\) => \(\{ default: m\.McpV2 \}\)\)/,
    );
    expect(app).toMatch(
      /import\("@\/components\/v2\/connect\/acp"\)\.then\(\(m\) => \(\{ default: m\.AcpV2 \}\)\)/,
    );
    expect(app).toMatch(
      /import\("@\/components\/v2\/connect\/connections"\)\.then\(\(m\) => \(\{\s*default: m\.ConnectionsV2,?\s*\}\)\)/,
    );
    expect(app).toMatch(/v2 && active === "mcp" \? \(\s*<McpV2 \/>\s*\) :/);
    expect(app).toMatch(/v2 && active === "acp" \? \(\s*<AcpV2 \/>\s*\) :/);
    expect(app).toMatch(/v2 && active === "connections" \? \(\s*<ConnectionsV2 \/>\s*\) :/);
    expect(app).toContain("v2ConnectView ?");
  });

  it("keeps the rules and view types in lib/{mcp,acp,connections}.ts, free of features and components", () => {
    for (const file of ["src/lib/mcp.ts", "src/lib/acp.ts", "src/lib/connections.ts"]) {
      const lib = readFileSync(file, "utf8");
      expect(lib, `${file} imports no feature`).not.toContain("@/features/");
      expect(lib, `${file} imports no component`).not.toContain("@/components/");
    }
    const mcp = readFileSync("src/lib/mcp.ts", "utf8");
    for (const fn of [
      "export function serverNameOk",
      "export const CATALOG",
      "export function filterCatalog",
      "export function mcpCensus",
      "export function mcpCommandLine",
      "export function mcpAttachConfirm",
      "export function mcpRegisterPayload",
      "export function mcpCatalogPrefill",
    ]) {
      expect(mcp).toContain(fn);
    }
    const conn = readFileSync("src/lib/connections.ts", "utf8");
    for (const fn of [
      "export function connectionSections",
      "export function connectionStripCounts",
      "export function connectionAttachProblem",
      "export function connectionAttachPayload",
      "export function connectionCustomProblem",
      "export function connectionCustomConnectPayload",
      "export function connectionCustomKeyPayload",
    ]) {
      expect(conn).toContain(fn);
    }
    const acp = readFileSync("src/lib/acp.ts", "utf8");
    for (const fn of ["export function acpHostSummary", "export function acpCopiedToast", "export function acpInstalledTone", "export function acpMissingTone"]) {
      expect(acp).toContain(fn);
    }
  });

  it("has every V2 surface read its lib file and import no feature, legacy primitive or flat colour", () => {
    const specs: [string, string][] = [
      ["mcp.tsx", "@/lib/mcp"],
      ["mcp-dialogs.tsx", "@/lib/mcp"],
      ["acp.tsx", "@/lib/acp"],
      ["connections.tsx", "@/lib/connections"],
    ];
    for (const [file, lib] of specs) {
      const src = readFileSync(`src/components/v2/connect/${file}`, "utf8");
      expect(src, `${file} reads the shared rules`).toContain(`from "${lib}"`);
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy button`).not.toContain("@/components/ui/button");
      expect(src, `${file} borrows no legacy page`).not.toContain("@/components/ui/page");
      expect(src, `${file} uses no legacy flat colour`).not.toMatch(
        /\b(bg|text|border)-(card|panel|foreground|muted|background)\b/,
      );
    }
    const surfaces = ["mcp.tsx", "acp.tsx", "connections.tsx"].map((f) =>
      readFileSync(`src/components/v2/connect/${f}`, "utf8"),
    );
    expect(surfaces[0]).toMatch(/<Page[\s\S]{0,200}title="MCP Servers"/);
    expect(surfaces[1]).toMatch(/<Page[\s\S]{0,200}title="ACP Agents"/);
    expect(surfaces[2]).toMatch(/<Page[\s\S]{0,200}title="Connections"/);
    expect(surfaces[0]).toContain('from "./mcp-dialogs"');
    expect(surfaces[0]).toContain("McpRegisterDialog");
    expect(surfaces[0]).toContain("mcpCensus(servers)");
  });

  it("writes the MCP register dialog once and both shells open it", () => {
    const dialogs = readFileSync("src/components/v2/connect/mcp-dialogs.tsx", "utf8");
    const surface = readFileSync("src/components/v2/connect/mcp.tsx", "utf8");
    const page = readFileSync("src/features/mcp/components/page.tsx", "utf8");

    expect(dialogs).toContain("export function McpRegisterDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain("mcpRegisterPayload");
    expect(dialogs).toContain('postJSON("/api/mcp/add"');
    expect(surface).toContain("McpRegisterDialog");
    expect(surface).toContain("mcpCatalogPrefill");

    expect(page).toContain('from "@/components/v2/connect/mcp-dialogs"');
    expect(page).toContain("McpRegisterDialog");
    expect(page).toContain('from "@/lib/mcp"');
    expect(page).not.toContain("NewServerForm");
    expect(page).not.toContain("McpModal");
    expect(page).not.toContain('role="dialog"');
    expect(page).not.toContain('from "./types"');
    expect(page).toContain("mcpCreatedToast(name)");
  });

  it("points the barrel and the ratchets at lib/mcp.ts and deletes types.ts", () => {
    const barrel = readFileSync("src/features/mcp/components/Mcp.tsx", "utf8");
    expect(barrel).toContain('export { Mcp } from "./page"');
    expect(barrel).toContain("} from \"@/lib/mcp\"");
    expect(barrel).not.toContain("NewServerForm");
    expect(barrel).not.toContain("./types");
    expect(existsSync("src/features/mcp/components/types.ts")).toBe(false);

    const payload = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(payload).toContain(
      "// @own lib/mcp.ts:CatalogEntry | the browser's MCP preset catalogue, not the daemon's server registry",
    );
    expect(payload).not.toContain("@own features/mcp/components/types.ts");
  });

  it("reads the shared copy in the legacy ACP and Connections pages too", () => {
    const acp = readFileSync("src/features/agents/components/ACPAgents.tsx", "utf8");
    expect(acp).toContain('from "@/lib/acp"');
    expect(acp).toContain("acpHostSummary(inv)");
    expect(acp).toContain("acpCopiedToast(what)");
    const conn = readFileSync("src/features/connections/components/page.tsx", "utf8");
    expect(conn).toContain('from "@/lib/connections"');
    expect(conn).toContain("connectionSections({ providers, channels, servers, nodes })");
    expect(conn).toContain("connectionAttachPayload(p, f.env, f.key)");
    expect(conn).toContain("connectionStripCounts(cat, ch, mcp, nodeRes)");
  });

  it("covers components/v2/connect/ in the ds.v2 MIGRATED list and pays the MCP ledger entry", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).toContain('"components/v2/connect/"');
    expect(ds).not.toMatch(/^\s*"features\/mcp\/components\/page\.tsx":\s*\d/m);
  });
});
