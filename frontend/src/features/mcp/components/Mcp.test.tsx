// @vitest-environment jsdom
// The legacy MCP page — its list, its actions and the shared register dialog
// it opens. The pure rules moved to `src/lib/mcp.test.ts` with the rules
// (V2-3g-4), and the shared dialog's own surface is pinned in
// `src/v2integrations.test.tsx`.
import { describe, it, expect, vi, afterEach, beforeEach, beforeAll } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const getJSON = vi.fn();
const postJSON = vi.fn();
const postAction = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

import { Mcp } from "@/features/mcp/components/Mcp";
import { UIProvider } from "@/components/ui/feedback";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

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

afterEach(cleanup);
beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  postJSON.mockResolvedValue({});
  postAction.mockResolvedValue({});
});

describe("Mcp", () => {
  const twoServers = {
    servers: [
      {
        id: "01A", name: "fake", command: "python", args: ["server.py"],
        enabled: true, attached: true, tool_count: 2,
      },
      { id: "01B", name: "other", command: "npx", enabled: false, attached: false },
    ],
    count: 2,
    attached_count: 1,
  };

  it("renders servers from /api/mcp with attachment status and command line", async () => {
    getJSON.mockResolvedValue(twoServers);
    render(withUI(<Mcp />));
    await waitFor(() => expect(screen.getByText("fake")).toBeTruthy());
    expect(screen.getByText("attached · 2 tools")).toBeTruthy();
    expect(screen.getByText("registered")).toBeTruthy();
    expect(screen.getByText("auto-attach")).toBeTruthy();
    expect(screen.getByText("python server.py")).toBeTruthy();
    expect(screen.getByText("2 server(s) · 1 attached")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith("/api/mcp");
  });

  it("shows Attach only for detached servers and Detach only for live ones", async () => {
    getJSON.mockResolvedValue(twoServers);
    render(withUI(<Mcp />));
    await waitFor(() => expect(screen.getByText("fake")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Attach fake" })).toBeNull();
    expect(screen.getByRole("button", { name: "Detach fake" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Attach other" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Detach other" })).toBeNull();
  });

  it("attach asks for confirmation, posts /api/mcp/attach, and reports the discovered tool count", async () => {
    getJSON.mockResolvedValue(twoServers);
    postAction.mockResolvedValue({ tools: ["mcp_other_a", "mcp_other_b", "mcp_other_c"] });
    render(withUI(<Mcp />));
    await waitFor(() => expect(screen.getByText("other")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Attach other" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Attach$/ }));

    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/mcp/attach", { ref: "other" }));
    await waitFor(() => expect(screen.getByText(/3 tool\(s\) live/)).toBeTruthy());
  });

  it("auto-attach toggle posts /api/mcp/enable with the flipped flag", async () => {
    getJSON.mockResolvedValue(twoServers);
    render(withUI(<Mcp />));
    await waitFor(() => expect(screen.getByText("fake")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Disable auto-attach for fake" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/mcp/enable", { ref: "fake", enabled: "false" }),
    );
  });

  it("shows the empty state when nothing is registered", async () => {
    getJSON.mockResolvedValue({ servers: [], count: 0, attached_count: 0 });
    render(withUI(<Mcp />));
    await waitFor(() => expect(screen.getByText("No MCP servers yet")).toBeTruthy());
  });

  it("gallery filters by category chip and search box (M912)", async () => {
    getJSON.mockResolvedValue({ servers: [], count: 0, attached_count: 0 });
    render(withUI(<Mcp />));
    fireEvent.click(screen.getByRole("button", { name: /Popular servers/ }));
    await waitFor(() => expect(screen.getByText("firecrawl")).toBeTruthy());

    // Category filter: Databases hides web presets, keeps db ones. The chips are
    // a <Segmented> radiogroup — an exclusive choice, so they are radios, not
    // buttons.
    fireEvent.click(screen.getByRole("radio", { name: "Databases" }));
    expect(screen.queryByText("firecrawl")).toBeNull();
    expect(screen.getByText("mongodb")).toBeTruthy();

    // Search inside the category, then a query with no hits.
    fireEvent.change(screen.getByLabelText("Search catalog"), { target: { value: "qdrant" } });
    expect(screen.getByText("qdrant")).toBeTruthy();
    expect(screen.queryByText("mongodb")).toBeNull();
    fireEvent.change(screen.getByLabelText("Search catalog"), { target: { value: "nope" } });
    expect(screen.getByText(/No presets match/)).toBeTruthy();
  });

  it("opens the shared register dialog from the Register server button", async () => {
    getJSON.mockResolvedValue({ servers: [], count: 0, attached_count: 0 });
    render(withUI(<Mcp />));
    await waitFor(() => expect(screen.getByText("No MCP servers yet")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Register server/ }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Register MCP server")).toBeTruthy();
  });
});
