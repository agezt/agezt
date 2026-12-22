import { test, expect, type Page } from "@playwright/test";

// The V2 Runs row and a run's own address.
//
// WHY THIS SPEC EXISTS
//
// V2-3b2 turns the Runs list into a TABLE and gives every run an address of
// its own: `#runs/<correlation_id>`. Three things have to hold in a real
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
//
// The harness seeds one run (`agt run "hello e2e" -q`), so the table has a
// row to click.
//
// Run with `scripts/nav-audit.ps1` (boots a keyless demo daemon on :18799) or
// `make webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the
// other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/runs"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/runs") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Runs row and a run's address", () => {
  test.setTimeout(5 * 60_000);

  test("shows the Runs row as a real table", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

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
    await openConsole(page);

    const link = page.getByRole("table").getByRole("link").first();
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    expect(href, "a run's row must link to its own address").toMatch(/^#runs\/.+/);
  });

  test("opens the run's own page at that address", async ({ page }) => {
    await openConsole(page);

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
    await openConsole(page);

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

});
