import { test, expect, type Page } from "@playwright/test";

// The V2 Standing orders row.
//
// WHY THIS SPEC EXISTS
//
// V2-3c-3 turns the Standing orders view into a TABLE and moves its forms
// onto the V2 primitives. Four things have to hold in a real browser, not
// just in a unit test:
//
//   1. THE TABLE: the Standing orders row is a real table — a caption, column
//      headers, one row per wake rule — not a stack of styled cards.
//   2. THE COUNTS: the filter chips carry the counts, so "Attention 3" is
//      visible before the operator opens the bucket.
//   3. THE FORM IS A DIALOG: a Radix dialog with the trigger kind as a real
//      radio group — the legacy hand-rolled `role="dialog"` modal is gone.
//   4. BOTH SURFACES OPEN THE SAME FORM: the legacy console's "New order"
//      opens this dialog too. A copy would be a second implementation of the
//      same rules.
//
// The harness seeds one standing order (`agt standing add --name "e2e
// standing" --cron "0 8 * * *"`), so the table has a row to render.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other
// specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/standing"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/standing"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openV2(page: Page, hash = "#/standing") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

async function openLegacy(page: Page, hash = "#/standing") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Standing orders row", () => {
  test.setTimeout(5 * 60_000);

  test("shows the Standing orders row as a real table", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "standing");

    const table = page.getByRole("table", { name: /The standing orders the daemon holds/ });
    await expect(table).toBeVisible();

    // A table with no caption is a grid of numbers with no name.
    await expect(table.locator("caption")).toHaveCount(1);
    await expect(table.getByRole("columnheader", { name: /Status/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Order/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Wake rule/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Autonomy/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Runs as/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Attention/ })).toBeVisible();

    // The seeded standing order is a row, and it says what wakes it.
    await expect(table.getByRole("row")).not.toHaveCount(1);
    await expect(table.getByText(/e2e standing/).first()).toBeVisible();
    await expect(table.getByText("0 8 * * *").first()).toBeVisible();
  });

  test("counts the standing orders on the filter chips", async ({ page }) => {
    await openV2(page);

    const chips = page.getByRole("group", { name: "Filter standing orders" });
    await expect(chips).toBeVisible();
    // The count is the whole list, so it is never zero on a daemon that holds
    // an order — the number itself belongs to the daemon, not to this spec.
    await expect(chips.getByRole("button", { name: /^All/ })).toHaveText(/All\s*[1-9]\d*/);
    await expect(chips.getByRole("button", { name: /^Attention/ })).toBeVisible();
  });

  test("keeps the Triggers row where it was", async ({ page }) => {
    await openV2(page);

    const nav = page.getByRole("navigation");
    // The Triggers row is still a row — the migration moves a surface, it does
    // not rename one.
    await expect(nav.getByRole("button", { name: "Triggers", exact: true })).toHaveCount(1);
  });
});

test.describe("Agezt Web UI — the V2 standing order form", () => {
  test.setTimeout(5 * 60_000);

  test("opens the form in a real dialog", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await page.getByRole("button", { name: /New order/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The trigger kind is a radio group, not a grid of styled buttons.
    await expect(dialog.getByRole("radio", { name: "schedule" })).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "event" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Create order/ })).toBeVisible();
  });

  test("creates a standing order through the form, and the table shows it", async ({ page }) => {
    await openV2(page);

    await page.getByRole("button", { name: /New order/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Order name").fill("v2 e2e standing");
    await dialog.getByLabel("Trigger value").fill("0 9 * * *");
    await dialog.getByRole("button", { name: /Create order/ }).click();

    // The dialog closes on success.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const table = page.getByRole("table", { name: /The standing orders the daemon holds/ });
    await expect(table.getByText("v2 e2e standing").first()).toBeVisible({ timeout: 20_000 });
  });

  test("the legacy console opens the same form", async ({ page }) => {
    await openLegacy(page);

    await page.getByRole("button", { name: /New order/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "schedule" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Create order/ })).toBeVisible();
  });
});
