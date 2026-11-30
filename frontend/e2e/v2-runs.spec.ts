import { test, expect, type Page } from "@playwright/test";

// The V2 Runs row and a run's own address.
//
// WHY THIS SPEC EXISTS
//
// V2-3b2 turns the Runs list into a TABLE and gives every run an address of
// its own: `#runs/<correlation_id>`. Four things have to hold in a real
// browser, not just in a unit test:
//
//   1. THE TABLE: the Runs row is a real table — a caption, column headers,
//      one row per run — not a stack of styled divs.
//   2. THE ADDRESS: a run's row is a LINK to `#runs/<id>`, and that address
//      opens the run's own page. A detail with no address cannot be
//      bookmarked, shared, or linked to.
//   3. THE ROW DOES NOT MOVE: the address is a hash PREFIX, not a view id.
//      The nav still shows the Runs row and no row per run, and the Runs row
//      stays the current destination while a run is open.
//   4. THE LEGACY CONSOLE IS UNCHANGED: the legacy console has no run page, so
//      a legacy `#runs/<id>` lands on the Runs list rather than on a blank
//      page.
//
// The harness seeds one run (`agt run "hello e2e" -q`), so the table has a
// row to click.
//
// Run with `scripts/nav-audit.ps1` (boots a keyless demo daemon on :18799) or
// `make webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the
// other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/runs"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/runs"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openV2(page: Page, hash = "#/runs") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

async function openLegacy(page: Page, hash = "#/runs") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Runs row and a run's address", () => {
  test.setTimeout(5 * 60_000);

  test("shows the Runs row as a real table", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "runs");
    const table = page.getByRole("table");
    await expect(table).toBeVisible();

    // A table with no caption is a grid of numbers with no name.
    await expect(table.locator("caption")).toHaveCount(1);
    await expect(table.getByRole("columnheader", { name: /Status/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Intent/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Phase/ })).toBeVisible();
  });

  test("gives every run a link to its own address", async ({ page }) => {
    await openV2(page);

    const link = page.getByRole("table").getByRole("link").first();
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    expect(href, "a run's row must link to its own address").toMatch(/^#runs\/.+/);
  });

  test("opens the run's own page at that address", async ({ page }) => {
    await openV2(page);

    const link = page.getByRole("table").getByRole("link").first();
    const href = (await link.getAttribute("href"))!;
    await link.click();

    // The address is in the URL — bookmarkable, shareable.
    await expect(page).toHaveURL(new RegExp(`${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "run");

    // The run's own page: the phases, and a way back to the list.
    await expect(page.getByRole("heading", { name: "Phases" })).toBeVisible();
    const back = page.getByRole("link", { name: /All runs/ });
    await expect(back).toHaveAttribute("href", "#runs");
  });

  test("keeps the Runs row as the destination — the address is a prefix, not a view", async ({ page }) => {
    await openV2(page);

    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: "Observe", exact: true }).first().click();

    // The Runs row is still ONE row — a run is a thing, not a destination.
    await expect(nav.getByRole("button", { name: "Runs", exact: true })).toHaveCount(1);

    // And the address is in the URL, so the browser's back button works.
    const link = page.getByRole("table").getByRole("link").first();
    await link.click();
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "run");
    await page.goBack();
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "runs");
  });

  test("leaves the legacy console on the Runs list", async ({ page }) => {
    await openLegacy(page);
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "runs");

    // The legacy console has no run page, so the same address lands on the
    // list — the closest real thing, not on nothing.
    await page.evaluate(() => {
      location.hash = "#runs/legacy-correlation-id";
    });
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "runs");
    await expect(page.locator("[data-view-root]")).not.toHaveText("");
  });
});
