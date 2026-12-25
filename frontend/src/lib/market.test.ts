// The marketplace's rules, pinned.
//
// WHAT THIS FILE IS
//
// V2-3e-2a moves every marketplace rule up to `lib/market.ts` so the V2 row and
// the legacy page cannot disagree about what a pack IS, which packs a filter
// leaves, what a signing posture is called, or what the console says back. This
// file holds the rules' own tests; the two surfaces' behaviour is in
// `src/v2market.test.tsx` and `src/features/market/components/Market.test.tsx`,
// and a second copy of these assertions there would be a second opinion about
// one rule.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getJSON } = vi.hoisted(() => ({ getJSON: vi.fn() }));

vi.mock("@/app/api", () => ({
  authHeaders: (h?: HeadersInit) => new Headers(h),
  getJSON: (...a: unknown[]) => getJSON(...a),
}));

import {
  MARKET_PACK_WINDOW,
  MARKET_SORTS,
  compactCount,
  fetchPackDetails,
  marketCatalogueSentence,
  marketCategories,
  marketCensus,
  marketFeatured,
  marketFilterActive,
  marketFindingTitle,
  marketFindingTone,
  marketInstallToasts,
  marketPackContents,
  marketReadme,
  marketRemoveSourceConfirm,
  marketSourceAddedToasts,
  marketSourceRemovedToasts,
  marketSourceSentence,
  marketSyncToasts,
  marketTrustTitle,
  marketUninstallConfirm,
  marketUninstallToasts,
  marketVetTone,
  marketVisiblePacks,
  stepFromFrame,
  streamMarket,
  type Pack,
  type PackDetails,
} from "@/lib/market";

/** A pack with nothing but a name — every other field is the test's to add. */
function pack(name: string, extra: Partial<Pack> = {}): Pack {
  return { name, version: "1.0.0", ...extra };
}

const NEUTRAL = { query: "", category: "all", installedOnly: false, sort: "featured" as const };

// ── the guards ─────────────────────────────────────────────────────────────

describe("the windows", () => {
  it("keeps one pack window, and a front strip that does not grow", () => {
    // /api/market has no cursor, so the whole catalogue arrives in one fetch
    // and no list may render unbounded.
    expect(MARKET_PACK_WINDOW).toBe(60);
    // The strip owns six picks whatever the catalogue carries; a strip that
    // grew with the catalogue would stop being a front page.
    const packs = Array.from({ length: 8 }, (_, i) => pack(`pick-${i}`, { featured: true }));
    expect(marketFeatured(packs)).toHaveLength(6);
  });

  it("offers the three orders in the order the picker lists them", () => {
    expect(MARKET_SORTS.map((s) => s.id)).toEqual(["featured", "popular", "name"]);
    expect(MARKET_SORTS.map((s) => s.label)).toEqual(["Featured", "Most installed", "Name"]);
  });
});

// ── what a pack IS ─────────────────────────────────────────────────────────

describe("compactCount", () => {
  it("prints a small number as itself", () => {
    expect(compactCount(0)).toBe("0");
    expect(compactCount(999)).toBe("999");
  });

  it("keeps one decimal below ten thousand, and drops it above", () => {
    // The boundary is the whole rule: 9_999 → "10.0k" would print a zero that
    // says nothing, so the tenth thousand switches to whole thousands.
    expect(compactCount(1000)).toBe("1.0k");
    expect(compactCount(4200)).toBe("4.2k");
    expect(compactCount(9999)).toBe("10.0k");
    expect(compactCount(10_000)).toBe("10k");
    expect(compactCount(999_999)).toBe("1000k");
  });

  it("switches to millions", () => {
    expect(compactCount(1_000_000)).toBe("1.0m");
    expect(compactCount(2_500_000)).toBe("2.5m");
  });
});

describe("marketPackContents", () => {
  it("reads the three counts the daemon sent", () => {
    expect(marketPackContents(pack("a", { skill_count: 2, mcp_count: 1, tool_count: 3 }))).toEqual({
      skills: 2,
      mcp: 1,
      tools: 3,
    });
  });

  it("counts a missing number as zero, not as undefined", () => {
    expect(marketPackContents(pack("a"))).toEqual({ skills: 0, mcp: 0, tools: 0 });
  });
});

describe("marketCensus", () => {
  it("counts the whole catalogue, not the render window", () => {
    const packs = [
      pack("a", { installed: true, signed: true, update_available: true }),
      pack("b", { installed: true, signed: false }),
      pack("c", { installed: false, signed: true }),
    ];
    expect(marketCensus(packs)).toEqual({ packs: 3, installed: 2, signed: 2, updates: 1 });
  });

  it("treats an absent catalogue as an empty one", () => {
    expect(marketCensus(null)).toEqual({ packs: 0, installed: 0, signed: 0, updates: 0 });
    expect(marketCensus(undefined)).toEqual({ packs: 0, installed: 0, signed: 0, updates: 0 });
  });
});

describe("the sentences", () => {
  it("counts packs and installed packs in the page's own words", () => {
    expect(marketCatalogueSentence([pack("a"), pack("b", { installed: true })])).toBe(
      "2 packs, 1 installed",
    );
  });

  it("says one pack in the singular", () => {
    expect(marketCatalogueSentence([pack("a")])).toBe("1 pack, 0 installed");
  });

  it("counts sources in the panel's own words", () => {
    expect(marketSourceSentence(0)).toBe("0 configured sources");
    expect(marketSourceSentence(1)).toBe("1 configured source");
    expect(marketSourceSentence(2)).toBe("2 configured sources");
  });
});

// ── what the gallery SHOWS ─────────────────────────────────────────────────

describe("marketCategories", () => {
  it("offers 'all' plus every category the catalogue has, sorted", () => {
    const packs = [
      pack("a", { category: "research" }),
      pack("b", { category: "engineering" }),
      pack("c", { category: "research" }),
      pack("d"),
    ];
    expect(marketCategories(packs)).toEqual(["all", "engineering", "research"]);
  });

  it("offers only 'all' for an empty catalogue", () => {
    expect(marketCategories([])).toEqual(["all"]);
    expect(marketCategories(null)).toEqual(["all"]);
  });
});

describe("marketFilterActive", () => {
  it("says nothing is filtering on the untouched gallery", () => {
    expect(marketFilterActive("", "all", false)).toBe(false);
  });

  it("treats a whitespace-only query as no query", () => {
    // A query of spaces matches nothing, so it must not read as a filter that
    // hid the front strip while showing an empty grid.
    expect(marketFilterActive("   ", "all", false)).toBe(false);
  });

  it("sees each of the three filters", () => {
    expect(marketFilterActive("git", "all", false)).toBe(true);
    expect(marketFilterActive("", "research", false)).toBe(true);
    expect(marketFilterActive("", "all", true)).toBe(true);
  });
});

describe("marketFeatured", () => {
  it("takes the picks, and only as many as the strip owns", () => {
    const packs = [
      ...Array.from({ length: 8 }, (_, i) => pack(`pick-${i}`, { featured: true })),
      pack("plain"),
    ];
    const featured = marketFeatured(packs);
    expect(featured).toHaveLength(6);
    expect(featured.every((p) => p.featured)).toBe(true);
    // The seventh and eighth picks are still in the catalogue — the strip owns
    // six, it does not swallow the rest.
    expect(featured.map((p) => p.name)).not.toContain("pick-6");
    expect(featured.map((p) => p.name)).not.toContain("plain");
  });

  it("returns nothing when nothing is featured", () => {
    expect(marketFeatured([pack("a"), pack("b")])).toEqual([]);
    expect(marketFeatured(null)).toEqual([]);
  });
});

describe("marketVisiblePacks", () => {
  const CATALOGUE = [
    pack("web-research-pro", {
      description: "Research the web end to end",
      category: "research",
      tags: ["web", "fetch"],
      downloads: 10,
      featured: true,
    }),
    pack("git-workshop", {
      description: "Git power tools",
      category: "engineering",
      tags: ["git"],
      downloads: 900,
      installed: true,
    }),
    pack("alpha", { category: "research", downloads: 900 }),
  ];

  it("matches a query against the name, the description AND the tags", () => {
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, query: "web" }).map((p) => p.name)).toEqual([
      "web-research-pro",
    ]);
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, query: "power" }).map((p) => p.name)).toEqual([
      "git-workshop",
    ]);
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, query: "fetch" }).map((p) => p.name)).toEqual([
      "web-research-pro",
    ]);
  });

  it("matches a query case-insensitively and ignores surrounding space", () => {
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, query: "  GIT  " }).map((p) => p.name)).toEqual(
      ["git-workshop"],
    );
  });

  it("matches everything when the query is only space", () => {
    // A whitespace query trims to nothing, so it filters nothing — the grid
    // shows the catalogue rather than going blank.
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, query: "   " })).toHaveLength(3);
  });

  it("filters by category, and 'all' is not a category", () => {
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, category: "research" }).map((p) => p.name)).toEqual(
      expect.arrayContaining(["web-research-pro", "alpha"]),
    );
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, category: "research" })).toHaveLength(2);
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, category: "all" })).toHaveLength(3);
  });

  it("filters to installed packs only", () => {
    expect(
      marketVisiblePacks(CATALOGUE, { ...NEUTRAL, installedOnly: true }).map((p) => p.name),
    ).toEqual(["git-workshop"]);
  });

  it("combines the filters", () => {
    expect(
      marketVisiblePacks(CATALOGUE, {
        query: "a",
        category: "research",
        installedOnly: false,
        sort: "name",
      }).map((p) => p.name),
    ).toEqual(["alpha", "web-research-pro"]);
  });

  it("orders by name", () => {
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, sort: "name" }).map((p) => p.name)).toEqual([
      "alpha",
      "git-workshop",
      "web-research-pro",
    ]);
  });

  it("orders by installs, and breaks a tie by name", () => {
    // git-workshop and alpha both have 900 downloads: the tiebreak is what
    // keeps the order from changing between two identical fetches.
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, sort: "popular" }).map((p) => p.name)).toEqual([
      "alpha",
      "git-workshop",
      "web-research-pro",
    ]);
  });

  it("orders featured first, then by installs, then by name", () => {
    expect(marketVisiblePacks(CATALOGUE, { ...NEUTRAL, sort: "featured" }).map((p) => p.name)).toEqual([
      "web-research-pro",
      "alpha",
      "git-workshop",
    ]);
  });

  it("treats a missing download count as zero rather than as a sort error", () => {
    const packs = [pack("b"), pack("a", { downloads: 1 })];
    expect(marketVisiblePacks(packs, { ...NEUTRAL, sort: "popular" }).map((p) => p.name)).toEqual([
      "a",
      "b",
    ]);
  });

  it("does NOT remove the featured picks — the strip's exclusion is the surface's", () => {
    // The rule says which packs MATCH. A surface that draws a front strip above
    // the grid removes its own picks from the grid; a surface with no strip
    // shows every match.
    expect(marketVisiblePacks(CATALOGUE, NEUTRAL).map((p) => p.name)).toContain("web-research-pro");
  });

  it("treats an absent catalogue as an empty one", () => {
    expect(marketVisiblePacks(null, NEUTRAL)).toEqual([]);
  });
});

// ── what a security posture IS CALLED ──────────────────────────────────────

describe("marketTrustTitle", () => {
  it("says what a signature does and does not promise", () => {
    expect(marketTrustTitle(true)).toBe("Its publisher signed it");
    expect(marketTrustTitle(false)).toBe("Nobody signed it; it can still be installed");
    expect(marketTrustTitle(undefined)).toBe("Nobody signed it; it can still be installed");
  });
});

describe("marketVetTone", () => {
  it("maps each verdict the daemon sends", () => {
    expect(marketVetTone("clean").tone).toBe("good");
    expect(marketVetTone("clean").label).toBe("Looks safe");
    expect(marketVetTone("caution").tone).toBe("warn");
    expect(marketVetTone("caution").label).toBe("Worth a look");
    expect(marketVetTone("danger").tone).toBe("bad");
    expect(marketVetTone("danger").label).toBe("Risky");
  });

  it("reads an unknown verdict as unreviewed, never as clean", () => {
    // The one thing this rule must never do is paint a pack the daemon could
    // not classify as the safest thing on the page.
    expect(marketVetTone("who-knows").tone).toBe("warn");
    expect(marketVetTone(undefined).tone).toBe("warn");
    expect(marketVetTone("").tone).toBe("warn");
  });

  it("carries the glyph that goes with the verdict", () => {
    expect(marketVetTone("clean").icon).not.toBe(marketVetTone("danger").icon);
    expect(marketVetTone("caution").icon).toBe(marketVetTone("danger").icon);
  });
});

describe("marketFindingTitle", () => {
  it("counts the findings behind a verdict", () => {
    expect(marketFindingTitle(0)).toBe("No risky patterns found");
    expect(marketFindingTitle(1)).toBe("1 finding(s) — expand for detail");
    expect(marketFindingTitle(7)).toBe("7 finding(s) — expand for detail");
  });
});

describe("marketFindingTone", () => {
  it("grades what the daemon graded, and nothing else", () => {
    expect(marketFindingTone("danger")).toBe("bad");
    expect(marketFindingTone("warn")).toBe("warn");
    expect(marketFindingTone("info")).toBe("neutral");
    expect(marketFindingTone(undefined)).toBe("neutral");
  });
});

// ── the README ─────────────────────────────────────────────────────────────

describe("marketReadme", () => {
  const details = (skills: PackDetails["skills"]): PackDetails => ({
    skills,
    mcp_servers: [],
    tools: [],
  });

  it("takes the first skill that actually has a body", () => {
    expect(
      marketReadme(
        details([
          { name: "empty", skill_md: "   " },
          { name: "real", skill_md: "# Real\n\nBody." },
        ]),
      ),
    ).toBe("# Real\n\nBody.");
  });

  it("strips a leading YAML block so the body is what renders", () => {
    expect(marketReadme(details([{ name: "s", skill_md: "---\nname: s\n---\n\n# Body\n" }]))).toBe(
      "\n# Body\n",
    );
  });

  it("strips the block of a file with Windows line ends", () => {
    expect(marketReadme(details([{ name: "s", skill_md: "---\r\nname: s\r\n---\r\n# Body" }]))).toBe("# Body");
  });

  it("leaves a document with no frontmatter alone", () => {
    expect(marketReadme(details([{ name: "s", skill_md: "# Body" }]))).toBe("# Body");
  });

  it("only strips a block at the very START", () => {
    const md = "# Body\n\n---\nname: not-frontmatter\n---\n";
    expect(marketReadme(details([{ name: "s", skill_md: md }]))).toBe(md);
  });

  it("has no README when no skill carries a body", () => {
    expect(marketReadme(details([{ name: "s", skill_md: "" }]))).toBeUndefined();
    expect(marketReadme(details([]))).toBeUndefined();
    expect(marketReadme(null)).toBeUndefined();
    expect(marketReadme(undefined)).toBeUndefined();
  });
});

// ── what the console SAYS ──────────────────────────────────────────────────

describe("marketInstallToasts", () => {
  it("says the install happened", () => {
    expect(marketInstallToasts("p", {})).toEqual([{ message: "Installed p", kind: "success" }]);
  });

  it("flags an unsigned install in the same sentence", () => {
    expect(marketInstallToasts("p", { unsigned: true })[0]).toEqual({
      message: "Installed p (unsigned)",
      kind: "success",
    });
  });

  it("reports a tripped security review as its own error", () => {
    const toasts = marketInstallToasts("p", { vet_verdict: "danger" });
    expect(toasts).toHaveLength(2);
    expect(toasts[1]).toEqual({
      message: "p tripped the security review — open its details to see why",
      kind: "error",
    });
  });

  it("stays quiet about a verdict that is not danger", () => {
    expect(marketInstallToasts("p", { vet_verdict: "caution" })).toHaveLength(1);
    expect(marketInstallToasts("p", { vet_verdict: "clean" })).toHaveLength(1);
  });

  it("names the CLI tools the host still needs", () => {
    const toasts = marketInstallToasts("p", { tool_reqs: ["rg", "jq"] });
    expect(toasts[1]).toEqual({
      message: "p needs CLI tools: rg, jq — install them in Toolbox",
      kind: "info",
    });
  });

  it("says nothing about tools when the pack needs none", () => {
    expect(marketInstallToasts("p", { tool_reqs: [] })).toHaveLength(1);
    expect(marketInstallToasts("p", { tool_reqs: "rg" })).toHaveLength(1);
    expect(marketInstallToasts("p", { tool_reqs: null })).toHaveLength(1);
  });

  it("tells all three facts at once", () => {
    const toasts = marketInstallToasts("p", {
      unsigned: true,
      vet_verdict: "danger",
      tool_reqs: ["rg"],
    });
    expect(toasts.map((t) => t.kind)).toEqual(["success", "error", "info"]);
  });
});

describe("the other sentences", () => {
  it("says an uninstall happened", () => {
    expect(marketUninstallToasts("p")).toEqual([{ message: "Uninstalled p", kind: "success" }]);
  });

  it("says a source was added, and that a sync follows", () => {
    expect(marketSourceAddedToasts()).toEqual([
      { message: "Source added — syncing…", kind: "info" },
    ]);
  });

  it("says a source was removed", () => {
    expect(marketSourceRemovedToasts("hub")).toEqual([
      { message: "Removed hub", kind: "success" },
    ]);
  });

  it("reports a sync's packs, and a partial failure beside it", () => {
    expect(marketSyncToasts({ packs: 12 })).toEqual([
      { message: "Synced 12 pack(s)", kind: "success" },
    ]);
    expect(marketSyncToasts({})).toEqual([{ message: "Synced 0 pack(s)", kind: "success" }]);
    // A sync that answered is a success even when some sources failed — the
    // operator needs both facts, and one error toast would hide the packs that
    // DID arrive.
    expect(marketSyncToasts({ packs: 3, partial_error: "hub: 404" })).toEqual([
      { message: "Synced 3 pack(s)", kind: "success" },
      { message: "Some sources failed: hub: 404", kind: "error" },
    ]);
  });
});

describe("the confirmations", () => {
  it("says what an uninstall quarantines and what it leaves alone", () => {
    expect(marketUninstallConfirm("p")).toEqual({
      title: "Uninstall p?",
      message:
        "Its skills are quarantined and its MCP servers removed. Shared resources are left alone.",
      confirmLabel: "Uninstall",
      danger: true,
    });
  });

  it("says what a source removal drops and what survives", () => {
    expect(marketRemoveSourceConfirm("hub")).toEqual({
      title: "Remove source hub?",
      message: "Its cached catalogue is dropped. Already-installed packs stay installed.",
      confirmLabel: "Remove",
      danger: true,
    });
  });
});

// ── the daemon's own endpoints ─────────────────────────────────────────────

describe("fetchPackDetails", () => {
  beforeEach(() => {
    getJSON.mockReset();
  });

  it("reads the show endpoint, and never sends an empty marketplace as undefined", () => {
    getJSON.mockResolvedValue({ skills: [], mcp_servers: [], tools: [], vet: { verdict: "clean" } });
    void fetchPackDetails("p", undefined);
    expect(getJSON).toHaveBeenCalledWith("/api/market/show", { name: "p", marketplace: "" });
  });

  it("passes the marketplace the row carried", () => {
    getJSON.mockResolvedValue({});
    void fetchPackDetails("p", "hub");
    expect(getJSON).toHaveBeenCalledWith("/api/market/show", { name: "p", marketplace: "hub" });
  });

  it("turns a null list into an empty one, and keeps the review", async () => {
    getJSON.mockResolvedValue({ skills: null, mcp_servers: null, tools: null, vet: { verdict: "clean" } });
    await expect(fetchPackDetails("p")).resolves.toEqual({
      skills: [],
      mcp_servers: [],
      tools: [],
      vet: { verdict: "clean" },
    });
  });
});

/** A response whose body is the given SSE chunks, then closed. */
function sse(chunks: string[], init?: ResponseInit): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, ...init });
}

describe("streamMarket", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("yields every frame a terminated stream carries", async () => {
    fetchMock.mockResolvedValue(
      sse([
        'data: {"kind":"open"}\n\n',
        'data: {"kind":"market.install.progress","payload":{"stage":"skill","name":"s","ok":true}}\n\n',
        'data: {"kind":"done","result":{"unsigned":false}}\n\n',
      ]),
    );
    const seen: string[] = [];
    await streamMarket("/api/market/install", { name: "p" }, (f) => seen.push(f.kind));
    expect(seen).toEqual(["open", "market.install.progress", "done"]);
  });

  it("yields the LAST frame of a stream that closes without its blank line", async () => {
    // The parser only hands back a frame once it has seen the blank line that
    // ends it, so a stream that closes mid-frame leaves the terminal `done` in
    // the buffer — and `done` is the frame the caller reads the result out of.
    fetchMock.mockResolvedValue(sse(['data: {"kind":"done","result":{"unsigned":true}}']));
    const seen: string[] = [];
    await streamMarket("/api/market/install", { name: "p" }, (f) => seen.push(f.kind));
    expect(seen).toEqual(["done"]);
  });

  it("yields a last frame that ends with a single newline", async () => {
    fetchMock.mockResolvedValue(sse(['data: {"kind":"done","result":{}}\n']));
    const seen: string[] = [];
    await streamMarket("/api/market/install", { name: "p" }, (f) => seen.push(f.kind));
    expect(seen).toEqual(["done"]);
  });

  it("posts the body it was given, as JSON", async () => {
    fetchMock.mockResolvedValue(sse(['data: {"kind":"done"}\n\n']));
    await streamMarket("/api/market/uninstall", { name: "p" }, () => {});
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/api/market/uninstall");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ name: "p" });
  });

  it("raises the console's own error message on a refused request", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "pack not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(streamMarket("/api/market/install", { name: "p" }, () => {})).rejects.toThrow(
      "pack not found",
    );
  });

  it("falls back to the status when the refusal carries no JSON", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 500 }));
    await expect(streamMarket("/api/market/install", { name: "p" }, () => {})).rejects.toThrow(
      "HTTP 500",
    );
  });
});

describe("stepFromFrame", () => {
  it("extracts install progress steps", () => {
    expect(
      stepFromFrame({
        kind: "market.install.progress",
        payload: { stage: "skill", name: "web", ok: true, detail: "done" },
      }),
    ).toEqual({ stage: "skill", name: "web", ok: true, detail: "done" });
  });

  it("extracts uninstall progress steps too", () => {
    expect(
      stepFromFrame({ kind: "market.uninstall.progress", payload: { stage: "mcp", ok: false } }),
    ).toEqual({ stage: "mcp", name: undefined, ok: false, detail: undefined });
  });

  it("ignores non-progress frames", () => {
    expect(stepFromFrame({ kind: "done", payload: {} })).toBeNull();
    expect(stepFromFrame({ kind: "error", error: "boom" })).toBeNull();
  });

  it("reads a step with no payload as an empty, failed step", () => {
    expect(stepFromFrame({ kind: "market.install.progress", payload: { ok: 0 } })).toEqual({
      stage: "",
      ok: false,
      name: undefined,
      detail: undefined,
    });
  });

  it("keeps an empty name and detail absent rather than printing 'undefined'", () => {
    expect(
      stepFromFrame({
        kind: "market.install.progress",
        payload: { stage: "tool", name: "", detail: "", ok: true },
      }),
    ).toEqual({ stage: "tool", name: undefined, ok: true, detail: undefined });
  });
});
