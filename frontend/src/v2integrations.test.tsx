// @vitest-environment jsdom
// MCP Servers, ACP Agents and Connections: what each page shows for every answer of the
// daemon, the exact bodies its forms send, and what happens when something fails.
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

vi.mock("@/components/feedback", () => ({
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
  ACP_NO_DEFAULT_HINT,
  ACP_TITLE,
} from "@/lib/acp";
import {
  CONNECTIONS_TITLE,
  connectionCustomConnectPayload,
  connectionCustomKeyPayload,
  connectionDefaultModelBody,
  connectionDefaultProviderBody,
} from "@/lib/connections";
import {
  CATALOG,
  MCP_CATALOG_FILTER_LABEL,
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

const server = (name: string) => screen.getByRole("region", { name });

describe("MCP Servers: the list and its states", () => {
  it("shows each server with its tools or that it is off, and the one button that changes it", async () => {
    await renderMcp();
    expect(getJSON).toHaveBeenCalledWith("/api/mcp");
    expect(within(server("fake")).getByText("2 tools")).toBeTruthy();
    expect(within(server("fake")).getByText("does things")).toBeTruthy();
    // On is the normal state and has no mark.
    expect(within(server("fake")).queryByText("Off")).toBeNull();
    expect(within(server("other")).getByText("Off")).toBeTruthy();
    // Without a description, what it runs stands in for one.
    expect(within(server("other")).getByText("npx -y srv")).toBeTruthy();

    expect(screen.getByRole("button", { name: "Turn off fake" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn on fake" })).toBeNull();
    expect(screen.getByRole("button", { name: "Turn on other" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn off other" })).toBeNull();
  });

  it("shows the address of a server on the web", async () => {
    await renderMcp({
      servers: [
        { id: "01R", name: "remote", transport: "http", url: "https://api.example.com/mcp", enabled: false, attached: false },
      ],
    });
    expect(within(server("remote")).getByText("https://api.example.com/mcp")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Settings of remote" }));
    expect(within(server("remote")).getByText("Address")).toBeTruthy();
    expect(within(server("remote")).queryByText("Command")).toBeNull();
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

  it("offers the known servers at once when there is none yet", async () => {
    getJSON.mockResolvedValue({ servers: [], count: 0, attached_count: 0 });
    render(<McpV2 />);
    expect(await screen.findByRole("heading", { name: "Choose a server to start with" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your servers" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add everything" })).toBeTruthy();
  });

  it("refresh re-reads /api/mcp", async () => {
    await renderMcp();
    getJSON.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/mcp"));
  });
});

describe("MCP Servers: the actions", () => {
  it("attach asks for confirmation, posts the ref, reports the tool count and reloads", async () => {
    postAction.mockResolvedValue({ tools: ["mcp_other_a", "mcp_other_b", "mcp_other_c"] });
    await renderMcp();
    const other = mcpTwo.servers[1] as unknown as MCPServer;
    fireEvent.click(screen.getByRole("button", { name: "Turn on other" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(mcpAttachConfirm(other)));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/mcp/attach", { ref: "other" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("other is on with 3 tools", "success"),
    );
    expect(getJSON.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("attach stopped by the confirm posts nothing", async () => {
    confirm.mockResolvedValue(false);
    await renderMcp();
    fireEvent.click(screen.getByRole("button", { name: "Turn on other" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();
  });

  it("detach posts /api/mcp/detach with its own confirm and toast", async () => {
    await renderMcp();
    fireEvent.click(screen.getByRole("button", { name: "Turn off fake" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Turn off fake?",
          confirmLabel: "Turn off",
          danger: true,
        }),
      ),
    );
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/mcp/detach", { ref: "fake" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("fake is off", "success"));
  });

  it("auto-attach toggle posts /api/mcp/enable with the flipped flag and its toast", async () => {
    await renderMcp();
    fireEvent.click(screen.getByRole("button", { name: "Settings of fake" }));
    const starts = screen.getByRole("switch", { name: "Turn on when AGEZT starts" });
    expect(starts.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(starts);
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/mcp/enable", {
        ref: "fake",
        enabled: "false",
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("fake stays off when AGEZT starts", "success"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Settings of other" }));
    fireEvent.click(screen.getByRole("switch", { name: "Turn on when AGEZT starts" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/mcp/enable", {
        ref: "other",
        enabled: "true",
      }),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("other turns on when AGEZT starts", "success"),
    );
  });

  it("remove asks with its own confirm, posts /api/mcp/remove and toasts", async () => {
    await renderMcp();
    fireEvent.click(screen.getByRole("button", { name: "Settings of other" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove other" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Remove other?",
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
    fireEvent.click(screen.getByRole("button", { name: "Turn on other" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("attach exploded", "error"));
  });

  it("opens and closes the settings of a server: its command, what it was given, its tools", async () => {
    await renderMcp();
    const btn = screen.getByRole("button", { name: "Settings of fake" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("GITHUB_TOKEN")).toBeNull();
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    for (const text of ["python server.py", "GITHUB_TOKEN", "Authorization", "create_issue, get_file"]) {
      expect(within(server("fake")).getByText(text)).toBeTruthy();
    }
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("GITHUB_TOKEN")).toBeNull();
  });
});

describe("MCP Servers: the known servers", () => {
  it("narrows by kind and search, marks what you have, and opens the form filled in", async () => {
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
    const list = await screen.findByRole("list", { name: "Known servers" });
    expect(within(list).getByText("firecrawl")).toBeTruthy();
    expect(within(list).getByText("Added")).toBeTruthy();
    const fireBtn = within(list).getByRole("button", { name: "Add firecrawl" }) as HTMLButtonElement;
    expect(fireBtn.disabled).toBe(true);

    const chips = screen.getByRole("group", { name: MCP_CATALOG_FILTER_LABEL });
    fireEvent.click(within(chips).getByRole("button", { name: /Databases/ }));
    expect(within(list).queryByText("firecrawl")).toBeNull();
    expect(within(list).getByText("mongodb")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search servers"), { target: { value: "qdrant" } });
    expect(within(list).getByText("qdrant")).toBeTruthy();
    expect(within(list).queryByText("mongodb")).toBeNull();

    fireEvent.change(screen.getByLabelText("Search servers"), { target: { value: "nope" } });
    expect(screen.getByText("No server matches “nope”.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search servers"), { target: { value: "" } });
    fireEvent.click(within(chips).getByRole("button", { name: /^All/ }));
    // The list went away with the search that found nothing, so it is looked up again.
    fireEvent.click(screen.getByRole("button", { name: "Add everything" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Add everything")).toBeTruthy();
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe(
      "everything",
    );
    expect((within(dialog).getByLabelText("Command") as HTMLInputElement).value).toBe(
      "npx",
    );
    expect((within(dialog).getByLabelText("What follows the command") as HTMLInputElement).value).toBe(
      "-y @modelcontextprotocol/server-everything",
    );
  });
});

describe("MCP Servers: the form", () => {
  it("validates the name and command, submits the stdio payload, and reports the created name", async () => {
    const onCreated = vi.fn();
    const onError = vi.fn();
    const onOpenChange = vi.fn();
    getJSON.mockResolvedValue({ servers: [], count: 0, attached_count: 0 });
    render(<McpV2 />);
    await screen.findByText("Choose a server to start with");
    fireEvent.click(screen.getByRole("button", { name: "Add your own" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Add an MCP server")).toBeTruthy();

    const submit = () =>
      within(dialog).getByRole("button", { name: "Add server" }) as HTMLButtonElement;
    expect(submit().disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "my_server" },
    });
    fireEvent.change(within(dialog).getByLabelText("Command"), {
      target: { value: "npx" },
    });
    expect(submit().disabled).toBe(true); // underscore name invalid
    expect(within(dialog).getByRole("alert").textContent).toBe(MCP_FORM_NAME_HELP);

    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "everything" },
    });
    fireEvent.change(within(dialog).getByLabelText("What follows the command"), {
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
        "everything added. Turn it on to use its tools.",
        "success",
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(getJSON.mock.calls.length).toBeGreaterThanOrEqual(2),
    );
    // The direct form's callbacks (what the page passes)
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
    fireEvent.click(within(dialog).getByRole("button", { name: "A service on the web" }));
    const submit = () =>
      within(dialog).getByRole("button", { name: "Add server" }) as HTMLButtonElement;
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "githubremote" },
    });
    expect(within(dialog).queryByLabelText("Command")).toBeNull();
    expect(submit().disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText("Address"), {
      target: { value: "not a url" },
    });
    expect(submit().disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Address"), {
      target: { value: "https://api.example.com/mcp" },
    });
    expect(submit().disabled).toBe(false);

    fireEvent.click(within(dialog).getByRole("button", { name: "More options" }));
    fireEvent.change(within(dialog).getByLabelText("Headers"), {
      target: { value: "Authorization: Bearer x" },
    });
    fireEvent.change(within(dialog).getByLabelText("Only these tools"), {
      target: { value: "create_issue, search_code" },
    });
    const lazy = within(dialog).getByRole("switch", { name: "Offer all its tools as one" });
    expect(lazy.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(lazy);
    expect(lazy.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(submit());

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/mcp/add", {
        server: {
          name: "githubremote",
          description: "",
          url: "https://api.example.com/mcp",
          headers: { Authorization: "Bearer x" },
          tool_allow: ["create_issue", "search_code"],
          lazy: true,
        },
      }),
    );
    const posted = postJSON.mock.calls[0][1] as { server: Record<string, unknown> };
    expect(posted.server.command).toBeUndefined();
  });

  it("starts filled in from a known server and says what it needs", () => {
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
    expect(within(dialog).getByText("Add githubremote")).toBeTruthy();
    expect((within(dialog).getByLabelText("Address") as HTMLInputElement).value).toBe(
      "https://api.githubcopilot.com/mcp/",
    );
    expect(within(dialog).getByLabelText("Headers")).toBeTruthy();
    expect(
      (within(dialog).getByLabelText("Headers") as HTMLTextAreaElement).value,
    ).toBe("Authorization: ");
    expect(within(dialog).getByText("It needs an access token. Fill that in under Headers.")).toBeTruthy();
  });

  it("reports a failed register through onError and does not call onCreated", async () => {
    const onCreated = vi.fn();
    const onError = vi.fn();
    postJSON.mockRejectedValue(new Error("bad server name"));
    render(
      <McpRegisterDialog open onOpenChange={() => {}} onCreated={onCreated} onError={onError} />,
    );
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "git" },
    });
    fireEvent.change(within(dialog).getByLabelText("Command"), {
      target: { value: "uvx" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add server" }));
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

describe("ACP Agents: what is installed and what is not", () => {
  it("lists the installed programs first and the others after them", async () => {
    await renderAcp();
    expect(getJSON).toHaveBeenCalledWith("/api/acp/agents");
    const installed = await screen.findByRole("list", { name: "Installed" });
    const others = screen.getByRole("list", { name: "Not installed" });
    expect(within(installed).getByText("Gemini CLI")).toBeTruthy();
    expect(within(installed).getByText("Gemini native ACP agent")).toBeTruthy();
    expect(within(installed).getByText("0.50.0").getAttribute("title")).toBe("C:\\tools\\gemini.exe");
    expect(within(installed).getByText("Default")).toBeTruthy();
    expect(within(others).getByText("Codex")).toBeTruthy();
    expect(within(others).queryByText("Default")).toBeNull();
    const help = within(installed).getByRole("link", { name: "Help for Gemini CLI" });
    expect(help.getAttribute("href")).toBe("https://example.test/docs");
  });

  it("says so when none is installed, and still offers the others", async () => {
    await renderAcp({ ...acpInventory, agents: [acpInventory.agents[1]], installed_count: 0 });
    expect(await screen.findByText("None of them is installed on this computer yet.")).toBeTruthy();
    expect(screen.getByText("Codex")).toBeTruthy();
  });

  it("copies the command that starts one and the command that installs one", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    await renderAcp();
    expect(await screen.findByText("gemini --acp")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy the command that starts Gemini CLI" }));
    expect(writeText).toHaveBeenCalledWith("gemini --acp");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Command copied", "success"));
    expect(screen.getByText("npx --yes @agentclientprotocol/codex-acp")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy the command that installs Codex" }));
    expect(writeText).toHaveBeenCalledWith("npx --yes @agentclientprotocol/codex-acp");
  });

  it("does not say copied when the browser refused", async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.reject(new Error("denied"))) } });
    await renderAcp();
    fireEvent.click(await screen.findByRole("button", { name: "Copy the command that starts Gemini CLI" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The command could not be copied", "error"));
    expect(toast).not.toHaveBeenCalledWith("Command copied", "success");
  });

  it("tells how to name one, how to set the default, and which system was searched", async () => {
    await renderAcp();
    fireEvent.click(await screen.findByRole("button", { name: "How agents use them" }));
    expect(screen.getByText(ACP_NO_DEFAULT_HINT)).toBeTruthy();
    expect(screen.getByText("gemini")).toBeTruthy();
    expect(screen.getByText(/Searched on windows/)).toBeTruthy();
  });

  it("names the default command when one is set", async () => {
    await renderAcp({ ...acpInventory, os: "linux", active_command: "my-agent --acp" });
    fireEvent.click(await screen.findByRole("button", { name: "How agents use them" }));
    expect(screen.getByText("my-agent --acp")).toBeTruthy();
    expect(screen.queryByText(ACP_NO_DEFAULT_HINT)).toBeNull();
  });

  it("searches again from the refresh button", async () => {
    await renderAcp();
    getJSON.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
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
    expect(await screen.findByText("No program is known")).toBeTruthy();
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

async function openProviders() {
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Add a provider" }));
  await screen.findByRole("button", { name: "Add another service" });
}

/** Opens the form for the key of a provider. */
async function openKey(button: string) {
  fireEvent.click(screen.getByRole("button", { name: button }));
  return screen.findByRole("dialog");
}

const row = (name: string) => screen.getByRole("region", { name });

describe("Connections: the overview", () => {
  it("names what works in four rows and says what does not", async () => {
    await renderConnections();
    await screen.findByText("DeepSeek");
    for (const path of ["/api/catalog", "/api/channels", "/api/mcp", "/api/nodes"]) {
      expect(getJSON).toHaveBeenCalledWith(path);
    }
    // Only a provider with a key counts.
    expect(within(row("AI providers")).getByRole("heading").textContent).toBe("AI providers1");
    expect(within(row("AI providers")).queryByText(/OpenAI/)).toBeNull();
    expect(within(row("Channels")).getByText("Telegram")).toBeTruthy();
    expect(within(row("Channels")).getByText("IRC is set up, and works after AGEZT is started again.")).toBeTruthy();
    expect(within(row("MCP servers")).getByText("fetch")).toBeTruthy();
    expect(within(row("Computers running AGEZT")).getByText("local (this one), nodeB")).toBeTruthy();
  });

  it("goes to the other tab for a provider and to the own page of everything else", async () => {
    await renderConnections();
    await screen.findByText("DeepSeek");
    location.hash = "";
    fireEvent.click(screen.getByRole("button", { name: "Open Channels" }));
    expect(location.hash).toBe("#channels");
    fireEvent.click(screen.getByRole("button", { name: "Open MCP Servers" }));
    expect(location.hash).toBe("#mcp");
    fireEvent.click(screen.getByRole("button", { name: "Open Config Center" }));
    expect(location.hash).toBe("#configcenter");
    location.hash = "";
    fireEvent.click(within(row("AI providers")).getByRole("button", { name: "Add a provider" }));
    await screen.findByRole("button", { name: "Add another service" });
    expect(location.hash).toBe("");
    expect(screen.getByRole("tab", { name: "Add a provider" }).getAttribute("aria-selected")).toBe("true");
  });

  it("says it for each kind when there is nothing", async () => {
    await renderConnections({
      "/api/catalog": { providers: [] },
      "/api/channels": { channels: [] },
      "/api/mcp": { servers: [] },
      "/api/nodes": { nodes: [] },
    });
    expect(await screen.findByText("None is ready, so your agents cannot think yet.")).toBeTruthy();
    expect(screen.getByText("None is connected.")).toBeTruthy();
    expect(screen.getByText("None is on.")).toBeTruthy();
    expect(screen.getByText("None is set up.")).toBeTruthy();
  });

  it("turns more than eight names into a number", async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: `Provider ${i}`, credentialed: true }));
    await renderConnections({ "/api/catalog": { providers: many } });
    await screen.findByRole("region", { name: "AI providers" });
    expect(within(row("AI providers")).getByText(/Provider 7 and 2 more$/)).toBeTruthy();
    expect(within(row("AI providers")).queryByText(/Provider 8/)).toBeNull();
  });

  it("shows an error, never empty rows, when one of the four cannot be read", async () => {
    let fail = true;
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/channels" && fail) return Promise.reject(new Error("channels down"));
      return connectionsGet(path);
    });
    render(<ConnectionsV2 />);
    expect(await screen.findByText("channels down")).toBeTruthy();
    expect(screen.queryByText("None is connected.")).toBeNull();
    expect(screen.queryByText(/None is ready/)).toBeNull();
    fail = false;
    getJSON.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("DeepSeek")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(4);
  });

  it("shows that it is loading before the four answers", async () => {
    getJSON.mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<ConnectionsV2 />);
    expect(await screen.findByText("Loading Connections…")).toBeTruthy();
    unmount();
  });

  it("reads the four again on Refresh", async () => {
    await renderConnections();
    await screen.findByText("DeepSeek");
    getJSON.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(4));
  });
});

describe("Connections: adding a provider", () => {
  it("lists the ones that need a key apart from the ones that do not", async () => {
    await renderConnections();
    await openProviders();
    const keyed = screen.getByRole("list", { name: "Services that need a key" });
    expect(within(keyed).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "DeepSeekHas a keyReplace key",
      "OpenAIAdd key",
    ]);
    const local = screen.getByRole("list", { name: "Services that need no key" });
    expect(within(local).getByText("Ollama")).toBeTruthy();
    expect(within(local).getByText("http://localhost:11434/v1")).toBeTruthy();
    expect(within(local).getByRole("button", { name: "Connect to Ollama" })).toBeTruthy();
  });

  it("stores a key under the name from the catalog and reads the list again", async () => {
    await renderConnections();
    await openProviders();
    const dialog = await openKey("Add a key for OpenAI");
    expect(within(dialog).getByText("OPENAI_API_KEY")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "not-a-real-key" } });
    let release: () => void = () => {};
    postJSON.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({});
        }),
    );
    getJSON.mockClear();
    const save = within(dialog).getByRole("button", { name: "Save key" }) as HTMLButtonElement;
    fireEvent.click(save);
    // It cannot be sent twice.
    await waitFor(() => expect(save.disabled).toBe(true));
    release();
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/provider/keys/add", {
        provider: "openai",
        env: "OPENAI_API_KEY",
        label: "default",
        value: "not-a-real-key",
        active: true,
      }),
    );
    expect(postJSON).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("OpenAI is ready", "success"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getJSON).toHaveBeenCalledWith("/api/catalog");
  });

  it("refuses an empty key, posts nothing and stays open", async () => {
    await renderConnections();
    await openProviders();
    const dialog = await openKey("Add a key for OpenAI");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save key" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Paste the key first", "error"));
    expect(postJSON).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("keeps the form and what was typed when the key could not be stored", async () => {
    await renderConnections();
    await openProviders();
    const dialog = await openKey("Add a key for OpenAI");
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "not-a-real-key" } });
    postJSON.mockRejectedValueOnce(new Error("vault is locked"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save key" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("OpenAI: vault is locked", "error"));
    expect((within(dialog).getByLabelText("Key") as HTMLInputElement).value).toBe("not-a-real-key");
  });

  it("makes the provider and a chosen model the default in the same step", async () => {
    await renderConnections();
    await openProviders();
    const dialog = await openKey("Add a key for OpenAI");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Use OpenAI for all agents by default" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Model: gpt-4o" }));
    const listbox = await screen.findByRole("listbox", { name: "Model" });
    fireEvent.click(within(listbox).getByRole("option", { name: "gpt-4o-mini" }));
    await waitFor(() => expect(within(dialog).getByText("gpt-4o-mini")).toBeTruthy());
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "not-a-real-key" } });
    fireEvent.click(within(dialog).getByText("Save key"));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/provider/reload", {}));
    expect(postJSON.mock.calls.map((c) => c[0])).toEqual([
      "/api/provider/keys/add",
      "/api/config/set",
      "/api/config/set",
      "/api/provider/reload",
    ]);
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", connectionDefaultProviderBody("openai"));
    expect(postJSON).toHaveBeenCalledWith("/api/config/set", connectionDefaultModelBody("gpt-4o-mini"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("OpenAI is ready, and your agents use it by default", "success"),
    );
  });

  it("asks which key it is when a provider has several, and takes a model that is typed", async () => {
    await renderConnections({
      "/api/catalog": {
        providers: [
          { id: "multi", name: "Multi", credentialed: false, env: ["A_KEY", "B_KEY"], family: "openai-compatible", models: [], model_count: 0 },
        ],
      },
    });
    await openProviders();
    const dialog = await openKey("Add a key for Multi");
    fireEvent.click(within(dialog).getByRole("button", { name: "Which key: A_KEY" }));
    const listbox = await screen.findByRole("listbox", { name: "Which key" });
    fireEvent.click(within(listbox).getByRole("option", { name: "B_KEY" }));
    fireEvent.click(await within(dialog).findByRole("checkbox", { name: "Use Multi for all agents by default" }));
    const model = within(dialog).getByLabelText("Model") as HTMLInputElement;
    // Without a model nothing becomes the default, and the form says so.
    expect(within(dialog).getByText("Without a model the default stays as it is.")).toBeTruthy();
    fireEvent.change(model, { target: { value: "m-1" } });
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "k-1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save key" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/provider/keys/add", {
        provider: "multi",
        env: "B_KEY",
        label: "default",
        value: "k-1",
        active: true,
      }),
    );
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/config/set", { name: "AGEZT_MODEL", value: "m-1" }));
  });

  it("does not claim a default when no model was given", async () => {
    await renderConnections({
      "/api/catalog": { providers: [{ id: "bare", name: "Bare", env: ["A_KEY"], models: [] }] },
    });
    await openProviders();
    const dialog = await openKey("Add a key for Bare");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Use Bare for all agents by default" }));
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "k-1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save key" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Bare is ready", "success"));
    expect(postJSON.mock.calls.map((c) => c[0])).toEqual(["/api/provider/keys/add"]);
  });

  it("connects a service without a key in one click", async () => {
    await renderConnections();
    await openProviders();
    fireEvent.click(screen.getByRole("button", { name: "Connect to Ollama" }));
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
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Ollama is ready", "success"));
  });

  it("offers to connect again to one that is connected", async () => {
    await renderConnections({
      "/api/catalog": { providers: [{ id: "local", name: "Local", credentialed: true, env: [], family: "ollama", models: [] }] },
    });
    await openProviders();
    expect(screen.getByRole("button", { name: "Connect again to Local" })).toBeTruthy();
  });

  it("narrows by name or id, and says when nothing matches", async () => {
    await renderConnections();
    await openProviders();
    const search = screen.getByLabelText("Search providers");
    fireEvent.change(search, { target: { value: "open" } });
    expect(screen.getByText("OpenAI")).toBeTruthy();
    expect(screen.queryByText("DeepSeek")).toBeNull();
    expect(screen.queryByText("Ollama")).toBeNull();
    fireEvent.change(search, { target: { value: "nope" } });
    expect(screen.getByText("No provider matches “nope”.")).toBeTruthy();
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByText("DeepSeek")).toBeTruthy();
    expect(screen.getByText("Ollama")).toBeTruthy();
  });

  it("draws a long list in parts", async () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, name: `Provider ${i}`, env: ["A_KEY"] }));
    await renderConnections({ "/api/catalog": { providers: many } });
    await openProviders();
    const list = screen.getByRole("list", { name: "Services that need a key" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: "Show more of the 38 others" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(42);
  });

  it("shows an error with a way to try again when the list cannot be read", async () => {
    let fail = true;
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/catalog" && fail) return Promise.reject(new Error("no catalog"));
      return connectionsGet(path);
    });
    render(<ConnectionsV2 />);
    expect(await screen.findByText("The connections could not be read")).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Add a provider" }));
    expect(await screen.findByText("The providers could not be read")).toBeTruthy();
    expect(screen.getByText("no catalog")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("button", { name: "Add a key for OpenAI" })).toBeTruthy();
  });
});

describe("Connections: a service that is not listed", () => {
  async function openCustom() {
    await renderConnections();
    await openProviders();
    return openKey("Add another service");
  }
  const fill = (dialog: HTMLElement, label: string, value: string) =>
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  const ENV = "Name the key is stored under";

  it("refuses an empty form and a bad name for the key, and posts nothing", async () => {
    const dialog = await openCustom();
    fireEvent.click(within(dialog).getByRole("button", { name: "Connect" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Fill in the name, the address, the model and the key", "error"),
    );
    fill(dialog, "Name", "My Prov");
    fill(dialog, "Address", "https://api.myprov.test/v1");
    fill(dialog, ENV, "lower");
    fill(dialog, "Model", "my-model");
    fill(dialog, "Key", "not-a-real-key");
    fireEvent.click(within(dialog).getByRole("button", { name: "Connect" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.stringMatching(/only capital letters/), "error"),
    );
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("connects, stores the key and makes it the default, with the exact bodies", async () => {
    const dialog = await openCustom();
    fill(dialog, "Name", "My Prov");
    expect(within(dialog).getByText("my-prov")).toBeTruthy();
    // The name the key gets when nobody types one.
    expect((within(dialog).getByLabelText(ENV) as HTMLInputElement).placeholder).toBe("MY_PROV_API_KEY");
    fill(dialog, "Address", "https://api.myprov.test/v1");
    fill(dialog, "Model", "my-model");
    fill(dialog, "Key", "not-a-real-key");
    const group = within(dialog).getByRole("group", { name: "It speaks like" });
    const anthropic = within(group).getByRole("button", { name: "Anthropic" });
    const openai = within(group).getByRole("button", { name: "OpenAI" });
    expect(openai.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(anthropic);
    expect(anthropic.getAttribute("aria-pressed")).toBe("true");
    expect(openai.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Use it for all agents by default" }));

    const state = {
      name: "My Prov",
      api: "https://api.myprov.test/v1",
      env: "",
      model: "my-model",
      key: "not-a-real-key",
      family: "anthropic" as const,
      makeDefault: true,
    };
    fireEvent.click(within(dialog).getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/provider/reload", {}));
    expect(postJSON.mock.calls).toEqual([
      ["/api/provider/connect", connectionCustomConnectPayload(state)],
      ["/api/provider/keys/add", connectionCustomKeyPayload(state)],
      ["/api/config/set", { name: "AGEZT_PROVIDER", value: "my-prov" }],
      ["/api/config/set", { name: "AGEZT_MODEL", value: "my-model" }],
      ["/api/provider/reload", {}],
    ]);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("My Prov is ready, and your agents use it by default", "success"),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says what the daemon said when it fails, and keeps what was typed", async () => {
    const dialog = await openCustom();
    postJSON.mockRejectedValueOnce(new Error("boom"));
    fill(dialog, "Name", "My Prov");
    fill(dialog, "Address", "https://api.myprov.test/v1");
    fill(dialog, "Model", "my-model");
    fill(dialog, "Key", "not-a-real-key");
    fireEvent.click(within(dialog).getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("My Prov: boom", "error"));
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe("My Prov");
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
    expect(app).toMatch(/active === "mcp" \? \(\s*<McpV2 \/>\s*\) :/);
    expect(app).toMatch(/active === "acp" \? \(\s*<AcpV2 \/>\s*\) :/);
    expect(app).toMatch(/active === "connections" \? \(\s*<ConnectionsV2 \/>\s*\) :/);
    expect(app).toContain("connectView ?");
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
      "export function connectionAttachProblem",
      "export function connectionAttachPayload",
      "export function connectionCustomProblem",
      "export function connectionCustomConnectPayload",
      "export function connectionCustomKeyPayload",
    ]) {
      expect(conn).toContain(fn);
    }
    const acp = readFileSync("src/lib/acp.ts", "utf8");
    for (const fn of ["export function acpGroups"]) {
      expect(acp).toContain(fn);
    }
  });

  it("has every V2 surface read its lib file and import no feature, legacy primitive or flat colour", () => {
    const specs: [string, string][] = [
      ["mcp.tsx", "@/lib/mcp"],
      ["mcp-dialogs.tsx", "@/lib/mcp"],
      ["acp.tsx", "@/lib/acp"],
      ["connections.tsx", "@/lib/connections"],
      ["connections-dialogs.tsx", "@/lib/connections"],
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
  });

  it("writes the MCP register dialog once and the surface opens it", () => {
    const dialogs = readFileSync("src/components/v2/connect/mcp-dialogs.tsx", "utf8");
    const surface = readFileSync("src/components/v2/connect/mcp.tsx", "utf8");

    expect(dialogs).toContain("export function McpRegisterDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain("mcpRegisterPayload");
    expect(dialogs).toContain('postJSON("/api/mcp/add"');
    expect(surface).toContain("McpRegisterDialog");
    expect(surface).toContain("mcpCatalogPrefill");


  });

  it("points the ratchets at lib/mcp.ts and deletes types.ts", () => {
    expect(existsSync("src/features/mcp/components/types.ts")).toBe(false);

    const payload = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(payload).toContain(
      "// @own lib/mcp.ts:CatalogEntry | the browser's MCP preset catalogue, not the daemon's server registry",
    );
    expect(payload).not.toContain("@own features/mcp/components/types.ts");
  });

  it("covers components/v2/connect/ in the ds.v2 MIGRATED list and pays the MCP ledger entry", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).toContain('"components/v2/connect/"');
    expect(ds).not.toMatch(/^\s*"features\/mcp\/components\/page\.tsx":\s*\d/m);
  });
});
