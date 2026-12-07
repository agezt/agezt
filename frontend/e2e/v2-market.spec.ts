import { test, expect, type Page } from "@playwright/test";

// The V2 Marketplace row, and the legacy page it shares every rule and both
// dialogs with.
//
// WHY THIS SPEC EXISTS
//
// V2-3e-2a turns "what can this agent be given?" into a census in tiles, a table
// of packs, and one pack page — and moves every rule it draws into
// `lib/market.ts`, with BOTH dialogs on the V2 Radix skin. Four things have to
// hold against a real browser, in a real page — not in jsdom:
//
//   1. THE ROW MOUNTS under the V2 flag, and the numbers it leads with are the
//      ones the operator came for: how many packs, how many are installed, how
//      many are signed, and how many have an update waiting.
//   2. THE PACK PAGE IS A REAL DIALOG. The legacy page hand-rolled one: a div
//      with `role="dialog"`, an overlay that closed on click, and NO Escape
//      handling, no focus trap and no focus restore. Escape closing it is the
//      behaviour the migration buys, so it is asserted here.
//   3. A READ THAT FAILED IS REPORTED, and the retry is real.
//   4. THE GUARDED UNINSTALL NAMES ITS BLAST RADIUS before anything durable
//      changes, and declining leaves the pack installed.
//
// WHAT THIS SPEC SEEDS, AND WHY
//
// `scripts/webui-e2e.sh` seeds a run, a schedule, a standing order and a
// workflow. It seeds no marketplace state, and what a bare demo daemon
// catalogues is not a fixture this spec can rely on — so the catalogue, the
// sources and the pack's contents are answered by `page.route`, chosen for the
// RULE rather than for realism: one signed pack that is not installed, one
// unsigned pack that is, and a security review with one finding.
//
// The last test deliberately routes NOTHING: it reads the real daemon's own
// sources and proves the row mounts against whatever that daemon answers.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/market"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/market"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

const PACKS = [
  {
    name: "e2e-pack-alpha",
    version: "1.2.0",
    description: "the first fixture pack",
    category: "research",
    tags: ["web", "fetch"],
    signed: true,
    featured: true,
    downloads: 4200,
    skill_count: 2,
    mcp_count: 1,
    tool_count: 0,
    installed: false,
    marketplace: "",
    builtin: false,
  },
  {
    name: "e2e-pack-beta",
    version: "0.9.0",
    description: "the second fixture pack",
    category: "engineering",
    tags: ["git"],
    signed: false,
    downloads: 900,
    skill_count: 1,
    mcp_count: 0,
    tool_count: 3,
    installed: true,
    update_available: true,
    marketplace: "",
    builtin: false,
  },
];

const SOURCES = [
  { name: "e2e-hub", url: "https://hub.example/marketplace.json", pubkey: "ab12" },
];

const SHOW = {
  installed: false,
  installed_at: 0,
  mcp_count: 1,
  mcp_servers: ["fetch"],
  pack: { name: "e2e-pack-alpha", version: "1.2.0" },
  skill_count: 1,
  skills: [
    {
      name: "risky",
      description: "does things",
      skill_md: "---\nname: risky\n---\n\n# Risky\n\nBody text here.",
    },
  ],
  tool_count: 1,
  tools: ["rg"],
  vet: {
    verdict: "caution",
    findings: [
      { severity: "warn", where: "skill:risky", rule: "cred-path-read", detail: "reads ~/.ssh" },
    ],
  },
};

/** Set once the operator has uninstalled the second pack, so a reload agrees. */
let betaUninstalled = false;

function catalogueBody(): string {
  return JSON.stringify({
    count: PACKS.length,
    packs: PACKS.map((p) =>
      betaUninstalled && p.name === "e2e-pack-beta"
        ? { ...p, installed: false, update_available: false }
        : p,
    ),
  });
}

/** Answer the three reads the row makes, from the fixtures above. */
async function seedCatalogue(page: Page): Promise<void> {
  await page.route(
    (url) => url.pathname === "/api/market",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: catalogueBody(),
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/market/sources",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ count: SOURCES.length, sources: SOURCES }),
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/market/show",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(SHOW),
      }),
  );
}

async function openV2(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Marketplace", level: 1 })).toBeVisible();
}

async function openLegacy(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Marketplace", level: 2 })).toBeVisible();
}

test.beforeEach(() => {
  expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
  betaUninstalled = false;
});

test.describe("Agezt Web UI — the V2 Marketplace row", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its census and its pack table", async ({ page }) => {
    await seedCatalogue(page);
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "market");
    await expect(
      page.getByText("2 packs · 1 installed — browse, vet and install capability packs."),
    ).toBeVisible();

    // The census is drawn ABOVE the table: how much is there, before the
    // operator reads a row. The tiles are found by their tooltip, which is
    // unique per measurement — a bare "2" would match a row's cells too.
    await expect(
      page.locator('[title="Every capability pack the catalogue lists — built-in and remote"]'),
    ).toContainText("2");
    await expect(
      page.locator('[title="Packs whose skills and MCP servers this daemon already serves"]'),
    ).toContainText("1");
    await expect(
      page.locator('[title="Packs whose bytes a publisher attested to (Ed25519 over canonical bytes)"]'),
    ).toContainText("1");
    await expect(
      page.locator('[title="Installed packs whose catalogued version is newer than the one on disk"]'),
    ).toContainText("1");

    // The table says the same things the legacy card said, in one line each.
    const packs = page.getByRole("table", { name: "The capability packs the catalogue lists" });
    const alpha = packs.getByRole("row").filter({ hasText: "e2e-pack-alpha" });
    await expect(alpha).toHaveCount(1);
    await expect(alpha.getByText("1.2.0")).toBeVisible();
    await expect(alpha.getByText("research")).toBeVisible();
    await expect(alpha.getByText("4.2k")).toBeVisible();
    await expect(alpha.getByRole("button", { name: "Install" })).toBeVisible();
    // The trust posture is on the row, with the sentence that says what it means.
    await expect(alpha.getByTitle("Signed — publisher-attested bytes")).toBeVisible();

    const beta = packs.getByRole("row").filter({ hasText: "e2e-pack-beta" });
    await expect(beta.getByTitle("Unsigned — installable, but no publisher signature")).toBeVisible();
    await expect(beta.getByRole("button", { name: "Update" })).toBeVisible();
  });

  test("filters by search, by category chip and by the installed-only switch", async ({ page }) => {
    await seedCatalogue(page);
    await openV2(page);

    const packs = page.getByRole("table", { name: "The capability packs the catalogue lists" });
    await expect(packs.getByRole("row")).toHaveCount(3); // header + two packs

    await page.getByLabel("Search packs").fill("git");
    await expect(packs.getByRole("row")).toHaveCount(2);
    await expect(packs.getByRole("row").filter({ hasText: "e2e-pack-alpha" })).toHaveCount(0);

    await page.getByLabel("Search packs").fill("");
    await expect(packs.getByRole("row")).toHaveCount(3);

    const chips = page.getByRole("group", { name: "Filter packs by category" });
    await chips.getByRole("button", { name: "research" }).click();
    await expect(packs.getByRole("row")).toHaveCount(2);
    await expect(packs.getByRole("row").filter({ hasText: "e2e-pack-beta" })).toHaveCount(0);

    await chips.getByRole("button", { name: "all" }).click();
    await expect(packs.getByRole("row")).toHaveCount(3);

    await page.getByRole("switch", { name: "Installed only" }).click();
    await expect(packs.getByRole("row")).toHaveCount(2);
    await expect(packs.getByRole("row").filter({ hasText: "e2e-pack-alpha" })).toHaveCount(0);
  });

  test("the pack page is a real dialog: it says what the pack is, and Escape closes it", async ({ page }) => {
    await seedCatalogue(page);
    await openV2(page);

    await page.getByTitle("Open e2e-pack-alpha").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByRole("heading", { name: /e2e-pack-alpha/ })).toBeVisible();
    // The security review is on the page BEFORE an install, not after.
    await expect(dialog.getByText("Security review")).toBeVisible();
    await expect(dialog.getByText(/reads ~\/.ssh/)).toBeVisible();
    await expect(dialog.getByText(/Security: review/)).toBeVisible();
    // The contents columns carry the catalogue's own counts.
    await expect(dialog.getByText("Skills")).toBeVisible();
    // Each cell is named by its OWN exact text: "risky" also names the
    // finding's location (`skill:risky`) and the README's heading, so a loose
    // match would pass against the security review instead of the contents.
    await expect(dialog.getByText("skill:risky")).toBeVisible();
    await expect(dialog.getByText("does things")).toBeVisible();
    await expect(dialog.getByText("fetch", { exact: true })).toBeVisible();
    await expect(dialog.getByText("rg", { exact: true })).toBeVisible();
    // The README renders with its frontmatter stripped.
    await expect(dialog.getByText("Body text here.")).toBeVisible();

    // The behaviour the hand-rolled modal did not have at all: Escape closes it.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // …and the row it was opened from is still there.
    await expect(page.getByTitle("Open e2e-pack-alpha")).toBeVisible();
  });

  test("a catalogue read that failed is reported, and the retry is real", async ({ page }) => {
    let fail = true;
    await page.route(
      (url) => url.pathname === "/api/market",
      (route) =>
        fail
          ? route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ error: "market catalogue unavailable" }),
            })
          : route.fulfill({
              status: 200,
              contentType: "application/json",
              body: catalogueBody(),
            }),
    );
    await openV2(page);

    // Exactly ONE report — a page that blanked everything would be reporting a
    // failure the sources read did not have.
    await expect(page.getByText("market catalogue unavailable")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible();
    await expect(page.getByText("The catalogue is empty")).toHaveCount(0);

    fail = false;
    await page.getByRole("button", { name: /Try again/ }).click();
    await expect(
      page.getByRole("table", { name: "The capability packs the catalogue lists" }),
    ).toBeVisible();
    await expect(page.getByText("market catalogue unavailable")).toHaveCount(0);
  });

  test("uninstalling names its blast radius, declining changes nothing, and confirming streams to the end", async ({ page }) => {
    await seedCatalogue(page);
    // The stream ends WITHOUT its final blank line: the parser only hands back a
    // frame once it has seen the separator, so the terminal `done` frame — the
    // one the console reads the result out of — used to be dropped and the
    // operator was told nothing happened.
    await page.route(
      (url) => url.pathname === "/api/market/uninstall",
      (route) =>
        route.fulfill({
          status: 200,
          headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
          body:
            'data: {"kind":"market.uninstall.progress","payload":{"stage":"skill","name":"risky","ok":true}}\n\n' +
            'data: {"kind":"done","result":{}}',
        }),
    );
    await openV2(page);

    const packs = page.getByRole("table", { name: "The capability packs the catalogue lists" });
    const beta = packs.getByRole("row").filter({ hasText: "e2e-pack-beta" });
    await beta.getByTitle("Uninstall").click();

    // The confirmation names the target and what is left alone, before anything
    // durable changes.
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Uninstall e2e-pack-beta?" })).toBeVisible();
    await expect(
      dialog.getByText(
        "Its skills are quarantined and its MCP servers removed. Shared resources are left alone.",
      ),
    ).toBeVisible();

    // Declining changes nothing — on screen or in the daemon.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(beta.getByRole("button", { name: "Update" })).toBeVisible();

    // Confirming removes it, and the answer is the daemon's own.
    betaUninstalled = true;
    await beta.getByTitle("Uninstall").click();
    await page.getByRole("dialog").getByRole("button", { name: "Uninstall", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Uninstalled e2e-pack-beta" })).toBeVisible();
    await expect(
      packs.getByRole("row").filter({ hasText: "e2e-pack-beta" }).getByRole("button", { name: "Install" }),
    ).toBeVisible();
  });

  test("reads the real daemon's own sources, with no route in the way", async ({ page }) => {
    // Nothing is routed here: whatever this daemon has wired, the row says it
    // in the daemon's own words rather than drawing an empty panel.
    await openV2(page);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);

    await page.getByRole("button", { name: /Sources/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/\d+ configured source/)).toBeVisible();
  });
});

test.describe("Agezt Web UI — the legacy console asks the same question", () => {
  test.setTimeout(5 * 60_000);

  test("the legacy page opens the SAME pack page, and Escape closes it there too", async ({ page }) => {
    await seedCatalogue(page);
    await openLegacy(page);

    // The legacy page is still its own surface: a featured strip and a card
    // grid, not a table — and the same sentence about the catalogue.
    await expect(page.getByText("2 packs · 1 installed")).toBeVisible();
    // "Featured" also names the sort option in this page's own native select,
    // so the strip is found by the section that carries it, not by the word.
    const strip = page.locator("section").filter({ hasText: "Featured" });
    await expect(strip).toHaveCount(1);
    await expect(strip.getByText("Featured")).toBeVisible();
    await expect(strip.getByText("e2e-pack-alpha")).toBeVisible();
    // …and it curates: the pack that is not an editor's pick is not on it.
    await expect(strip.getByText("e2e-pack-beta")).toHaveCount(0);
    await expect(page.getByText("The rest of the library")).toBeVisible();

    // …and its pack page is the V2 dialog, not the hand-rolled modal it used
    // to carry: one implementation, two shells, so a fix reaches both.
    //
    // The strip's card is a clickable `div`, not a button — the legacy page's
    // own shape, and NOT something this slice changed (it is flagged in the
    // evidence document rather than fixed: the V2 row is the surface that
    // replaces it). So the pack is opened by clicking its name inside the strip.
    await strip.getByText("e2e-pack-alpha").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByText("Security review")).toBeVisible();
    await expect(dialog.getByText(/reads ~\/.ssh/)).toBeVisible();
    await expect(dialog.getByText("Body text here.")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
