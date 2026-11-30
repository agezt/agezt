import { test, expect, type Page } from "@playwright/test";

// The V2 Autonomy row.
//
// WHY THIS SPEC EXISTS
//
// V2-3c-4 turns the Autonomy view into a TABLE and moves its pulse console
// onto the V2 primitives. Four things have to hold in a real browser, not
// just in a unit test:
//
//   1. THE TABLE: the Autonomy row is a real table — a caption, column
//      headers, one row per self-directed event — not a stack of cards.
//   2. THE COUNTS: the category chips carry the counts, so "skill 2" is
//      visible before the operator opens the bucket.
//   3. THE FORMS ARE DIALOGS: the disk watch opens in a real Radix dialog
//      with a labelled field — the legacy hand-rolled `role="dialog"` modal
//      is gone.
//   4. BOTH SURFACES SHARE ONE CONSOLE: the legacy console shows the same
//      pulse console. A copy would be a second implementation of the same
//      rules.
//
// The harness seeds one standing order (`agt standing add --name "e2e
// standing" --cron "0 8 * * *"`), and creating it is a self-directed event,
// so the feed has a row to render.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other
// specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/autonomy"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/autonomy"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openV2(page: Page, hash = "#/autonomy") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

async function openLegacy(page: Page, hash = "#/autonomy") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Autonomy row", () => {
  test.setTimeout(5 * 60_000);

  test("shows the Autonomy row as a real table", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "autonomy");

    const table = page.getByRole("table", {
      name: "The self-directed events the daemon recorded",
    });
    await expect(table).toBeVisible();

    // A table with no caption is a grid of numbers with no name.
    await expect(table.locator("caption")).toHaveCount(1);
    await expect(table.getByRole("columnheader", { name: /Category/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Event/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Detail/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /When/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Lineage/ })).toBeVisible();

    // The seeded standing order is a self-directed event, so the feed has a
    // row and the table is not empty.
    await expect(table.getByRole("row")).not.toHaveCount(1);
    await expect(table.getByText(/e2e standing/).first()).toBeVisible();
  });

  test("counts the categories on the filter chips", async ({ page }) => {
    await openV2(page);

    const chips = page.getByRole("group", {
      name: "Filter the autonomous events by category",
    });
    await expect(chips).toBeVisible();
    await expect(chips.getByRole("button", { name: /^All/ })).toContainText(/All\s*[1-9]\d*/);
    await expect(chips.getByRole("button", { name: /^standing/ })).toBeVisible();
  });

  test("shows the pulse console with a real radio group for the dial", async ({ page }) => {
    await openV2(page);

    await expect(page.getByText("Proactive heartbeat")).toBeVisible();
    await expect(page.getByRole("button", { name: /Beat now/ })).toBeVisible();
    // The dial is a radio group, not a row of pressed buttons.
    const dial = page.getByLabel("Proactivity dial");
    await expect(dial).toBeVisible();
    await expect(dial.getByRole("radio", { name: "balanced" })).toBeVisible();
    await expect(page.getByLabel("Heartbeat cadence")).toBeVisible();
  });
});

test.describe("Agezt Web UI — the V2 pulse console forms", () => {
  test.setTimeout(5 * 60_000);

  test("opens the disk watch in a real dialog", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await page.getByRole("button", { name: /a disk/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Watch disk" })).toBeVisible();
    // Every input is a Field: a real label points at the control.
    await expect(dialog.getByLabel("Disk path")).toBeVisible();
    await expect(dialog.getByLabel("Alert under %")).toBeVisible();
    // Close it again, so the next assertion is not behind an overlay.
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the legacy console shows the same pulse console", async ({ page }) => {
    await openLegacy(page);

    await expect(page.getByText("Proactive heartbeat")).toBeVisible();
    await expect(page.getByRole("button", { name: /Beat now/ })).toBeVisible();
    await expect(page.getByLabel("Proactivity dial")).toBeVisible();
    await expect(page.getByLabel("Heartbeat cadence")).toBeVisible();

    // And the form is the SAME dialog — a Radix one, with a labelled field.
    await page.getByRole("button", { name: /a disk/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Watch disk" })).toBeVisible();
    await expect(dialog.getByLabel("Disk path")).toBeVisible();
  });
});
