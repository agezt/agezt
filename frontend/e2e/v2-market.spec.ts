import { test, expect, type Page } from "@playwright/test";

// The Marketplace in a real browser: the list, one pack's dialog, a failed read, an uninstall.
//
// The catalogue, the sources and a pack's contents are answered by `page.route`: one signed pack
// that is not installed, one unsigned pack that is, and a review with one finding. The last test
// routes nothing and reads the real daemon.
//
// Run with `scripts/webui-e2e.sh` or `make webui-e2e`; it reads `AGEZT_WEBUI_URL`.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/market"): string {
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

async function openConsole(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Marketplace", level: 1 })).toBeVisible();
}

test.beforeEach(() => {
  expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
  betaUninstalled = false;
});

test.describe("Agezt Web UI: the Marketplace", () => {
  test.setTimeout(5 * 60_000);

  test("shows the packs, what is in each, and one word when one is installed", async ({ page }) => {
    await seedCatalogue(page);
    await openConsole(page);
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "market");
    await expect(page.getByText("2 packs, 1 installed, 1 update waiting.")).toBeVisible();

    const packs = page.getByRole("list", { name: "Packs" });
    const alpha = packs.getByRole("listitem").filter({ hasText: "e2e-pack-alpha" });
    await expect(alpha).toHaveCount(1);
    await expect(alpha.getByText(/version 1\.2\.0, signed.*installed 4\.2k times/i)).toBeVisible();
    await expect(alpha.getByRole("button", { name: "Install" })).toBeVisible();

    const beta = packs.getByRole("listitem").filter({ hasText: "e2e-pack-beta" });
    await expect(beta.getByText("Update ready")).toBeVisible();
    await expect(beta.getByRole("button", { name: "Update" })).toBeVisible();
  });

  test("filters by search, by category chip and by the installed-only switch", async ({ page }) => {
    await seedCatalogue(page);
    await openConsole(page);

    const packs = page.getByRole("list", { name: "Packs" });
    await expect(packs.getByRole("listitem")).toHaveCount(2);

    await page.getByLabel("Search packs").fill("git");
    await expect(packs.getByRole("listitem")).toHaveCount(1);
    await expect(packs.getByRole("listitem").filter({ hasText: "e2e-pack-alpha" })).toHaveCount(0);

    await page.getByLabel("Search packs").fill("");
    await expect(packs.getByRole("listitem")).toHaveCount(2);

    const chips = page.getByRole("group", { name: "Filter packs by category" });
    await chips.getByRole("button", { name: "Research" }).click();
    await expect(packs.getByRole("listitem")).toHaveCount(1);
    await expect(packs.getByRole("listitem").filter({ hasText: "e2e-pack-beta" })).toHaveCount(0);

    await chips.getByRole("button", { name: "All" }).click();
    await expect(packs.getByRole("listitem")).toHaveCount(2);

    await page.getByRole("switch", { name: "Installed only" }).click();
    await expect(packs.getByRole("listitem")).toHaveCount(1);
    await expect(packs.getByRole("listitem").filter({ hasText: "e2e-pack-alpha" })).toHaveCount(0);
  });

  test("the pack page is a real dialog: it says what the pack is, and Escape closes it", async ({ page }) => {
    await seedCatalogue(page);
    await openConsole(page);

    await page.getByTitle("Open e2e-pack-alpha").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByRole("heading", { name: /e2e-pack-alpha/ })).toBeVisible();
    // The security review is on the page BEFORE an install, not after.
    await expect(dialog.getByText("Security review")).toBeVisible();
    await expect(dialog.getByText(/reads ~\/.ssh/)).toBeVisible();
    await expect(dialog.getByText("Worth a look")).toBeVisible();
    // The contents columns carry the catalogue's own counts.
    await expect(dialog.getByRole("heading", { name: /^Skills/ })).toBeVisible();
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
    await openConsole(page);

    // Exactly ONE report — a page that blanked everything would be reporting a
    // failure the sources read did not have.
    await expect(page.getByText("market catalogue unavailable")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible();
    await expect(page.getByText("No packs yet")).toHaveCount(0);

    fail = false;
    await page.getByRole("button", { name: /Try again/ }).click();
    await expect(
      page.getByRole("list", { name: "Packs" }),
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
    await openConsole(page);

    const packs = page.getByRole("list", { name: "Packs" });
    const beta = packs.getByRole("listitem").filter({ hasText: "e2e-pack-beta" });
    await beta.getByRole("button", { name: "Uninstall" }).click();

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
    await beta.getByRole("button", { name: "Uninstall" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Uninstall", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Uninstalled e2e-pack-beta" })).toBeVisible();
    await expect(
      packs.getByRole("listitem").filter({ hasText: "e2e-pack-beta" }).getByRole("button", { name: "Install" }),
    ).toBeVisible();
  });

  test("reads the real daemon's own sources, with no route in the way", async ({ page }) => {
    // Nothing is routed here: whatever this daemon has wired, the row says it
    // in the daemon's own words rather than drawing an empty panel.
    await openConsole(page);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);

    await page.getByRole("button", { name: /Sources/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Marketplace URL")).toBeVisible();
  });
});

