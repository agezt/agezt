import { test, expect, type Page } from "@playwright/test";

// The V2 Schedules row.
//
// WHY THIS SPEC EXISTS
//
// V2-3c-1 turns the Schedules list into a TABLE. Three things have to hold in
// a real browser, not just in a unit test:
//
//   1. THE TABLE: the Schedules row is a real table — a caption, column
//      headers, one row per schedule — not a stack of styled cards.
//   2. THE COUNTS: the filter chips carry the counts, so "Attention 3" is
//      visible before the operator opens the bucket.
//   3. THE NAV DOES NOT MOVE: the Triggers row still holds the same views.
//      A run of the migration must not rename a surface.
//
// The harness seeds one schedule (`agt schedule add --system-task
// catalog_sync --every 24h`), so the table has a row to render.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other
// specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/schedules"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/schedules"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openV2(page: Page, hash = "#/schedules") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

async function openLegacy(page: Page, hash = "#/schedules") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Schedules row", () => {
  test.setTimeout(5 * 60_000);

  test("shows the Schedules row as a real table", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "schedules");

    // The schedule table is named by its caption — the fire history is a
    // table too, and the two must not be confused.
    const table = page.getByRole("table", { name: /The schedules the daemon holds/ });
    await expect(table).toBeVisible();

    // A table with no caption is a grid of numbers with no name.
    await expect(table.locator("caption")).toHaveCount(1);
    await expect(table.getByRole("columnheader", { name: /Status/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Schedule/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Cadence/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Target/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Next fire/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Last/ })).toBeVisible();

    // The seeded schedule is a row, and it says what it runs.
    await expect(table.getByRole("row")).not.toHaveCount(1);
    await expect(table.getByText(/Catalog sync/).first()).toBeVisible();
  });

  test("counts the schedules on the filter chips", async ({ page }) => {
    await openV2(page);

    const chips = page.getByRole("group", { name: "Filter schedules by target" });
    await expect(chips).toBeVisible();
    // The count is the whole list, so it is never zero on a daemon that holds
    // schedules — the number itself belongs to the daemon, not to this spec.
    await expect(chips.getByRole("button", { name: /^All/ })).toHaveText(/All\s*[1-9]\d*/);
    await expect(chips.getByRole("button", { name: /^Attention/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^System task/ })).toBeVisible();
  });

  test("keeps the Triggers row where it was", async ({ page }) => {
    await openV2(page);

    const nav = page.getByRole("navigation");
    // The Triggers row is still a row — the migration moves a surface, it does
    // not rename one.
    await expect(nav.getByRole("button", { name: "Triggers", exact: true })).toHaveCount(1);

    // And it still lands on the Schedules view, which is where it always did.
    await nav.getByRole("button", { name: "Triggers", exact: true }).click();
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "schedules");
  });

  test("leaves the legacy console on its own Schedules page", async ({ page }) => {
    await openLegacy(page);
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "schedules");

    // The legacy view still creates schedules — the legacy page keeps
    // serving the legacy console, and it now opens the SAME V2 form.
    await expect(page.getByRole("button", { name: /New schedule/ })).toBeVisible();
    await expect(page.getByText(/Catalog sync/).first()).toBeVisible();
  });
});

// The V2 schedule form (V2-3c-2).
//
// What has to hold in a real browser, not just in a unit test:
//
//   1. THE FORM IS A DIALOG: a Radix dialog with the target as a real radio
//      group — the legacy hand-rolled `role="dialog"` div is gone.
//   2. IT CREATES: the operator fills the form and the daemon holds a new
//      schedule, which the table then prints.
//   3. BOTH SURFACES OPEN THE SAME FORM: the legacy console's "New
//      schedule" opens this dialog too. A copy would be a second
//      implementation of the same rules.
test.describe("Agezt Web UI — the V2 schedule form", () => {
  test.setTimeout(5 * 60_000);

  test("opens the form in a real dialog", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await page.getByRole("button", { name: /New schedule/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The target is a radio group, not a grid of styled buttons.
    await expect(dialog.getByRole("radio", { name: /Agent task/ })).toBeVisible();
    await expect(dialog.getByRole("radio", { name: /Workflow/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Create schedule/ })).toBeVisible();
  });

  test("creates a schedule through the form, and the table shows it", async ({ page }) => {
    await openV2(page);

    await page.getByRole("button", { name: /New schedule/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Agent task").fill("v2 e2e brief");
    await dialog.getByRole("button", { name: /Create schedule/ }).click();

    // The dialog closes on success.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const table = page.getByRole("table", { name: /The schedules the daemon holds/ });
    await expect(table.getByText("v2 e2e brief").first()).toBeVisible({ timeout: 20_000 });
  });

  test("the legacy console opens the same form", async ({ page }) => {
    await openLegacy(page);

    await page.getByRole("button", { name: /New schedule/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio", { name: /Agent task/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Create schedule/ })).toBeVisible();
  });
});
