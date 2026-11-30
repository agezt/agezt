import { test, expect, type Page } from "@playwright/test";

// The V2 Workflows row.
//
// WHY THIS SPEC EXISTS
//
// V2-3c-5 turns the Workflows LIST into a TABLE and gives the canvas an
// ADDRESS (`#workflows/<name>`). Four things have to hold in a real browser,
// not just in a unit test:
//
//   1. THE TABLE: the Workflows row is a real table — a caption, column
//      headers, one row per workflow — not a stack of badge-heavy cards.
//   2. THE COUNTS: the chain-kind chips carry the counts, so "scheduled 1" is
//      visible before the operator opens the bucket.
//   3. THE ADDRESS: opening a row navigates to `#workflows/<name>` and the
//      canvas opens there. The hand-off is an address because the V2 layer may
//      not import a feature (R2).
//   4. THE LEGACY CONSOLE IS UNTOUCHED: the legacy console still renders its
//      own list, and a bookmarked `#workflows/<name>` opens the same canvas
//      there.
//
// The harness seeds one workflow (`agt workflow save --file`), so the table
// has a row to render.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other
// specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/workflows"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/workflows"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openV2(page: Page, hash = "#/workflows") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

async function openLegacy(page: Page, hash = "#/workflows") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Workflows row", () => {
  test.setTimeout(5 * 60_000);

  test("shows the Workflows row as a real table", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "workflows");

    const table = page.getByRole("table", { name: "The workflows the daemon holds" });
    await expect(table).toBeVisible();

    // A table with no caption is a grid of numbers with no name.
    await expect(table.locator("caption")).toHaveCount(1);
    await expect(table.getByRole("columnheader", { name: /Status/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Workflow/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Trigger/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Size/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Last run/ })).toBeVisible();

    // The seeded workflow is a row, and the row answers the questions.
    await expect(table.getByText("e2e-workflow")).toBeVisible();
    await expect(table.getByText(/cron \(every 3600s\)/)).toBeVisible();
    await expect(table.getByText("1 node(s)")).toBeVisible();
    await expect(table.getByText("never run")).toBeVisible();
  });

  test("counts the buckets on the filter chips", async ({ page }) => {
    await openV2(page);

    const chips = page.getByRole("group", {
      name: "Filter the workflows by how they start",
    });
    await expect(chips).toBeVisible();
    await expect(chips.getByRole("button", { name: /^All/ })).toContainText(/All\s*[1-9]\d*/);
    await expect(chips.getByRole("button", { name: /^scheduled/ })).toContainText(/scheduled\s*1/);
  });

  test("opens the canvas by ADDRESS", async ({ page }) => {
    await openV2(page);

    const table = page.getByRole("table", { name: "The workflows the daemon holds" });
    await table.getByTitle("Open e2e-workflow on the canvas").click();

    // The address is the hand-off between the V2 table and the canvas.
    await expect(page).toHaveURL(/#workflows\/e2e-workflow/);
    // And the canvas opens there: the same canvas the legacy console shows.
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();
    await expect(page.getByText("1 node(s) · 0 edge(s)")).toBeVisible();

    // Leaving the canvas lands on the list — not on an empty address.
    await page.getByRole("button", { name: "Back to list" }).click();
    await expect(page).toHaveURL(/#workflows$/);
    await expect(page.getByRole("table", { name: "The workflows the daemon holds" })).toBeVisible();
  });

  test("a bookmarked workflow opens the same canvas", async ({ page }) => {
    await openV2(page, "#/workflows/e2e-workflow");
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();
    await expect(page.getByText("e2e-workflow")).toBeVisible();
  });

  test("the legacy console still renders its own list", async ({ page }) => {
    await openLegacy(page);
    // The legacy list is not a table — it is the card list it has always
    // been, and V2-3c-5 did not change it.
    await expect(page.getByText("e2e-workflow")).toBeVisible();
    await expect(page.getByRole("table", { name: "The workflows the daemon holds" })).toHaveCount(0);
  });
});
