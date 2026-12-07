// @vitest-environment jsdom
// The V2 Marketplace row, and the legacy page that reads the same rules.
//
// WHAT THIS FILE IS
//
// V2-3e-2a moves the marketplace's rules up to `lib/market.ts` (their own tests
// are in `src/lib/market.test.ts`), writes the V2 row
// (`components/v2/fleet/market.tsx`) and the two SHARED dialogs
// (`components/v2/fleet/market-dialogs.tsx`), and leaves the legacy page
// drawing the SAME rules and the SAME dialogs. So this file holds three things:
//
//   1. the V2 row's own behaviour — a table of packs, the census in tiles, the
//      filter row, the window, and what a FAILED read looks like;
//   2. the three defects this slice fixes: two installs that no longer cancel
//      each other's spinner, a pack's contents that are re-read after an
//      install, and a pack page that shows the LIVE row;
//   3. the legacy page, which must still say and do what it said and did — and
//      must now open the SAME dialog rather than a hand-rolled modal.
//
// The rules themselves are NOT re-tested here: `marketVisiblePacks` and friends
// are pinned in `src/lib/market.test.ts`, and a second copy of those assertions
// here would be a second opinion about one rule.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const { getJSON, postJSON, toast, confirm, streamMarket } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
  streamMarket: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  authHeaders: (h?: HeadersInit) => new Headers(h),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

// Only the STREAM is mocked: every rule the two surfaces draw with is the real
// one, so a mutation to `lib/market.ts` bites here too.
vi.mock("@/lib/market", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/market")>();
  return { ...actual, streamMarket: (...a: unknown[]) => streamMarket(...a) };
});

import { MarketV2 } from "@/components/v2/fleet/market";
import { Market } from "@/features/market/components/Market";

const withUI = (node: ReactNode) => <div>{node}</div>;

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

/** Packs this test has installed, so a reload shows the daemon's new answer. */
const installed = new Set<string>();
/** Streams this test is holding open, so two installs can be in flight at once. */
let gates: (() => void)[] = [];

const SOURCES = [{ name: "hub", url: "https://hub.example/marketplace.json" }];

const SHOW = {
  skills: [
    { name: "risky", description: "does things", skill_md: "---\nname: risky\n---\n\n# Risky\n\nBody text here." },
  ],
  mcp_servers: ["fetch"],
  tools: ["rg"],
  vet: {
    verdict: "caution",
    findings: [
      { severity: "warn", where: "skill:risky", rule: "cred-path-read", detail: "reads ~/.ssh" },
    ],
  },
};

/** Answer every endpoint the row reads, from one catalogue. */
function answer(packs: Record<string, unknown>[]) {
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/market")
      return Promise.resolve({
        packs: packs.map((p) => (installed.has(String(p.name)) ? { ...p, installed: true } : p)),
      });
    if (path === "/api/market/sources") return Promise.resolve({ sources: SOURCES });
    if (path === "/api/market/show") return Promise.resolve(SHOW);
    return Promise.resolve({});
  });
}

const galleryLoads = () => getJSON.mock.calls.filter((c) => c[0] === "/api/market").length;
const showLoads = () =>
  getJSON.mock.calls.filter((c) => String(c[0]).startsWith("/api/market/show")).length;

const PACK_A = {
  name: "pack-a",
  version: "1.2.0",
  description: "the first pack",
  category: "research",
  tags: ["web"],
  signed: true,
  downloads: 4200,
  skill_count: 2,
  mcp_count: 1,
  tool_count: 0,
};
const PACK_B = {
  name: "pack-b",
  version: "0.9.0",
  description: "the second pack",
  category: "engineering",
  tags: ["git"],
  signed: false,
  downloads: 900,
  skill_count: 1,
  mcp_count: 0,
  tool_count: 3,
  installed: true,
};

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postJSON.mockResolvedValue({ packs: 2 });
  toast.mockReset();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  installed.clear();
  gates = [];
  streamMarket.mockReset();
  // Default: one progress step, then a done frame, like the real SSE stream —
  // and the catalogue remembers the install, the way the daemon's would.
  streamMarket.mockImplementation(
    async (path: string, body: Record<string, unknown>, onFrame: (f: unknown) => void) => {
      if (path === "/api/market/install") installed.add(String(body.name));
      onFrame({
        kind: "market.install.progress",
        payload: { stage: "skill", name: "demo", ok: true, detail: "active" },
      });
      onFrame({ kind: "done", result: { unsigned: false, tool_reqs: [] } });
    },
  );
});

/** The table's body rows, in order — the header row excluded. */
function packRows(): HTMLElement[] {
  const table = screen.getByRole("table", { name: "The capability packs the catalogue lists" });
  return within(table).getAllByRole("row").slice(1);
}

/** The pack each body row is for, in order. */
function rowNames(): string[] {
  return packRows().map((r) => within(r).getByTitle(/^Open /).textContent ?? "");
}

describe("the V2 marketplace row", () => {
  it("says the catalogue is empty rather than showing a blank page", async () => {
    answer([]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("The catalogue is empty")).toBeTruthy());
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("counts the catalogue in the page's own sentence", async () => {
    answer([PACK_A, PACK_B]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText(/2 packs · 1 installed/)).toBeTruthy());
  });

  it("prints the packs as a table whose columns say what they count", async () => {
    answer([PACK_A, PACK_B]);
    render(withUI(<MarketV2 />));
    const table = await screen.findByRole("table", {
      name: "The capability packs the catalogue lists",
    });
    for (const column of ["Pack", "Category", "Contents", "Installs", "Actions"]) {
      expect(within(table).getByRole("columnheader", { name: column })).toBeTruthy();
    }
    const row = within(table).getAllByRole("row")[1];
    expect(within(row).getByRole("button", { name: "pack-a" })).toBeTruthy();
    expect(within(row).getByText("1.2.0")).toBeTruthy();
    expect(within(row).getByText("research")).toBeTruthy();
    // The compact download signal, and the three content counts.
    expect(within(row).getByText("4.2k")).toBeTruthy();
    expect(within(row).getByTitle("Skills").textContent).toBe("2");
    expect(within(row).getByTitle("MCP servers").textContent).toBe("1");
    expect(within(row).getByTitle("CLI tools").textContent).toBe("0");
  });

  it("leads with the census in tiles, so the totals are read before the rows", async () => {
    answer([PACK_A, PACK_B, { name: "pack-c", version: "1.0.0", signed: true, update_available: true }]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("Packs")).toBeTruthy());
    // Each tile is found by the hint that says what it counts, so the assertion
    // cannot accidentally read a row's number.
    expect(
      within(screen.getByTitle("Every capability pack the catalogue lists — built-in and remote")).getByText("3"),
    ).toBeTruthy();
    expect(
      within(screen.getByTitle("Packs whose skills and MCP servers this daemon already serves")).getByText("1"),
    ).toBeTruthy();
    expect(
      within(screen.getByTitle(/Ed25519 over canonical bytes/)).getByText("2"),
    ).toBeTruthy();
    expect(
      within(screen.getByTitle(/whose catalogued version is newer/)).getByText("1"),
    ).toBeTruthy();
  });

  it("filters by search query", async () => {
    answer([PACK_A, PACK_B]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Search packs"), { target: { value: "git" } });
    await waitFor(() => expect(screen.queryByText("pack-a")).toBeNull());
    expect(screen.getByText("pack-b")).toBeTruthy();
  });

  it("filters by category chip, and says which chip is on", async () => {
    answer([PACK_A, PACK_B]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    const chips = screen.getByRole("group", { name: "Filter packs by category" });
    expect(within(chips).getByRole("button", { name: "all" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(chips).getByRole("button", { name: "research" }));
    await waitFor(() => expect(screen.queryByText("pack-b")).toBeNull());
    expect(screen.getByText("pack-a")).toBeTruthy();
    expect(within(chips).getByRole("button", { name: "research" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("filters to installed packs only, on the switch", async () => {
    answer([PACK_A, PACK_B]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.click(screen.getByRole("switch", { name: "Installed only" }));
    await waitFor(() => expect(screen.queryByText("pack-a")).toBeNull());
    expect(screen.getByText("pack-b")).toBeTruthy();
  });

  it("reorders the table when the order picker says so", async () => {
    // Two packs whose two orders genuinely disagree: by installs zeta leads, by
    // name alpha does. A fixture where both orders agree would pass whatever
    // the picker did.
    answer([
      { name: "zeta", version: "1.0.0", downloads: 500 },
      { name: "alpha", version: "1.0.0", downloads: 10 },
    ]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("zeta")).toBeTruthy());
    // The default order leads with the picks, then the installs.
    expect(rowNames()).toEqual(["zeta", "alpha"]);

    fireEvent.click(screen.getByRole("combobox", { name: "Sort packs" }));
    fireEvent.click(screen.getByRole("option", { name: "Name" }));
    await waitFor(() => expect(rowNames()).toEqual(["alpha", "zeta"]));
  });

  it("windows a huge catalogue instead of rendering every row", async () => {
    // /api/market has no cursor, so every pack arrives in one fetch, and a
    // daemon that catalogues 250 of them must not put 250 rows on the page.
    const packs = Array.from({ length: 250 }, (_, i) => ({
      name: `p${String(i).padStart(3, "0")}`,
      version: "1.0.0",
      downloads: 250 - i,
    }));
    answer(packs);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("p000")).toBeTruthy());
    expect(packRows()).toHaveLength(60);
    expect(screen.getByText("p059")).toBeTruthy();
    expect(screen.queryByText("p060")).toBeNull();
    // The census is drawn over the FULL list, not over the window.
    expect(
      within(screen.getByTitle("Every capability pack the catalogue lists — built-in and remote")).getByText("250"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Load 60 more packs" }));
    await waitFor(() => expect(screen.getByText("p060")).toBeTruthy());
  });

  it("reports a failed read instead of rendering an empty catalogue", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/market") return Promise.reject(new Error("daemon unreachable"));
      return Promise.resolve({});
    });
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("daemon unreachable")).toBeTruthy());
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(screen.queryByText("The catalogue is empty")).toBeNull();

    // …and the retry is REAL.
    answer([PACK_A]);
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    expect(screen.queryByText("daemon unreachable")).toBeNull();
  });

  it("installs a pack via the stream and reloads the catalogue", async () => {
    answer([PACK_A]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    const before = galleryLoads();
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await waitFor(() =>
      expect(streamMarket).toHaveBeenCalledWith(
        "/api/market/install",
        { name: "pack-a", marketplace: "" },
        expect.any(Function),
      ),
    );
    await waitFor(() => expect(galleryLoads()).toBe(before + 1));
    expect(toast).toHaveBeenCalledWith("Installed pack-a", "success");
  });

  it("keeps BOTH installs busy at once", async () => {
    // The defect this fixes: `busy` was one pack name, so a second install
    // erased the first's spinner and the first to finish cleared the second's.
    streamMarket.mockImplementation(
      async (_path: string, _body: Record<string, unknown>, onFrame: (f: unknown) => void) => {
        onFrame({ kind: "done", result: {} });
        await new Promise<void>((resolve) => gates.push(resolve));
      },
    );
    answer([PACK_A, { ...PACK_B, installed: false }]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());

    const installs = screen.getAllByRole("button", { name: "Install" });
    expect(installs).toHaveLength(2);
    fireEvent.click(installs[0]);
    fireEvent.click(installs[1]);
    await waitFor(() => {
      const now = screen.getAllByRole("button", { name: "Install" }) as HTMLButtonElement[];
      expect(now).toHaveLength(2);
      expect(now.every((b) => b.disabled)).toBe(true);
    });

    await act(async () => {
      while (gates.length) gates.shift()!();
    });
    await waitFor(() =>
      expect(
        (screen.getAllByRole("button", { name: "Install" }) as HTMLButtonElement[]).every(
          (b) => !b.disabled,
        ),
      ).toBe(true),
    );
  });

  it("uninstalls only after the operator confirms", async () => {
    answer([PACK_B]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-b")).toBeTruthy());
    fireEvent.click(screen.getByTitle("Uninstall"));
    await waitFor(() =>
      expect(streamMarket).toHaveBeenCalledWith(
        "/api/market/uninstall",
        { name: "pack-b" },
        expect.any(Function),
      ),
    );
    // The confirmation names the target and what is left alone.
    expect(confirm).toHaveBeenCalledWith({
      title: "Uninstall pack-b?",
      message:
        "Its skills are quarantined and its MCP servers removed. Shared resources are left alone.",
      confirmLabel: "Uninstall",
      danger: true,
    });
    expect(toast).toHaveBeenCalledWith("Uninstalled pack-b", "success");
  });

  it("uninstalls nothing when the operator says no", async () => {
    confirm.mockResolvedValue(false);
    answer([PACK_B]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-b")).toBeTruthy());
    fireEvent.click(screen.getByTitle("Uninstall"));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(streamMarket).not.toHaveBeenCalled();
  });

  it("forgets a pack's cached contents after an install", async () => {
    // The defect this fixes: the contents were cached for the whole session, so
    // an install that changed the pack's skills on disk left the old list on
    // screen for ever.
    answer([PACK_A]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "pack-a" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(showLoads()).toBe(1));
    fireEvent.click(within(dialog).getByRole("button", { name: "Install" }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Uninstall" })).toBeTruthy());

    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "pack-a" }));
    await waitFor(() => expect(showLoads()).toBe(2));
  });

  it("shows the LIVE row in the pack's page, so installing turns Install into Uninstall", async () => {
    // The defect this fixes: the pack page held a snapshot taken when it was
    // opened, so installing from inside it left its own Install button on
    // screen.
    answer([PACK_A]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "pack-a" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Install" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Install" }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Uninstall" })).toBeTruthy());
  });

  it("opens the pack's page with the security review, the contents and the README", async () => {
    answer([PACK_A]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "pack-a" }));

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Security review")).toBeTruthy();
    expect(within(dialog).getByText(/reads ~\/.ssh/)).toBeTruthy();
    expect(within(dialog).getByText(/Security: review/)).toBeTruthy();
    expect(within(dialog).getByText("4.2k installs")).toBeTruthy();
    // The three contents columns carry the catalogue's own counts.
    expect(within(dialog).getByText("Skills")).toBeTruthy();
    expect(within(dialog).getByText("risky")).toBeTruthy();
    expect(within(dialog).getByText("fetch")).toBeTruthy();
    expect(within(dialog).getByText("rg")).toBeTruthy();
    // The README body renders, with the frontmatter stripped.
    expect(await within(dialog).findByText("Body text here.")).toBeTruthy();
  });

  it("opens the pack's page as a MODAL dialog, and Escape closes it", async () => {
    answer([PACK_A]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "pack-a" }));

    const dialog = await screen.findByRole("dialog");
    // Radix puts `aria-hidden` on everything outside the panel but never writes
    // `aria-modal` itself, so the V2 skin does (see `ui/v2/dialog.tsx`). The
    // hand-rolled modal this replaced wrote it, and migrating must not drop it.
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("adds a remote source and triggers a sync", async () => {
    answer([PACK_A]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Sources/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Marketplace URL"), {
      target: { value: "https://packs.example.com/marketplace.json" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/market/source/add", {
        url: "https://packs.example.com/marketplace.json",
        name: "",
      }),
    );
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/market/sync", { name: "" }));
  });

  it("keeps what the operator typed when the daemon refuses a source", async () => {
    postJSON.mockRejectedValue(new Error("not a marketplace.json"));
    answer([PACK_A]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Sources/ }));
    const dialog = await screen.findByRole("dialog");
    const url = within(dialog).getByLabelText("Marketplace URL") as HTMLInputElement;
    fireEvent.change(url, { target: { value: "https://nope.example/x.json" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("not a marketplace.json", "error"));
    expect(url.value).toBe("https://nope.example/x.json");
  });

  it("removes a source only after the operator confirms", async () => {
    answer([PACK_A]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Sources/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("1 configured source")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove hub" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/market/source/remove", { name: "hub" }),
    );
    expect(confirm).toHaveBeenCalledWith({
      title: "Remove source hub?",
      message: "Its cached catalogue is dropped. Already-installed packs stay installed.",
      confirmLabel: "Remove",
      danger: true,
    });
    expect(toast).toHaveBeenCalledWith("Removed hub", "success");
  });

  it("removes nothing when the operator says no", async () => {
    confirm.mockResolvedValue(false);
    answer([PACK_A]);
    render(withUI(<MarketV2 />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Sources/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove hub" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postJSON).not.toHaveBeenCalled();
  });
});

describe("the legacy marketplace page reads the same rules", () => {
  it("still counts the catalogue in the same words", async () => {
    answer([PACK_A, PACK_B]);
    render(withUI(<Market />));
    await waitFor(() => expect(screen.getByText(/2 packs · 1 installed/)).toBeTruthy());
  });

  it("still draws the front strip, and the grid below it does not repeat it", async () => {
    answer([
      { ...PACK_A, featured: true },
      PACK_B,
    ]);
    render(withUI(<Market />));
    await waitFor(() => expect(screen.getByText("Featured")).toBeTruthy());
    expect(screen.getAllByText("pack-a")).toHaveLength(1);
    expect(screen.getByText("The rest of the library")).toBeTruthy();
    expect(screen.getByText("pack-b")).toBeTruthy();
  });

  it("opens the SAME pack page the V2 row opens", async () => {
    // One implementation, two shells: the legacy page no longer carries a
    // hand-rolled modal, so a fix to the dialog reaches both consoles.
    answer([PACK_A]);
    render(withUI(<Market />));
    await waitFor(() => expect(screen.getByText("pack-a")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "pack-a" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Security review")).toBeTruthy();
    expect(within(dialog).getByText(/reads ~\/.ssh/)).toBeTruthy();
    expect(await within(dialog).findByText("Body text here.")).toBeTruthy();
  });
});
