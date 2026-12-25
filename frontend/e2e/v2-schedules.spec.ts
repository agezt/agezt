import { test, expect, type Page } from "@playwright/test";

// The Schedules page and its form. The harness planned one upkeep task (`catalog_sync`, every
// 24 hours), so the list has a row.
//
// Runs with `scripts/webui-e2e.sh` (or `make webui-e2e`), which starts a keyless demo daemon
// and sets `AGEZT_WEBUI_URL`.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/schedules"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/schedules") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Schedules row", () => {
  test.setTimeout(5 * 60_000);

  test("lists what is planned, and when", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "schedules");
    const row = page.getByRole("list", { name: "Schedules" }).getByRole("listitem").filter({ hasText: "Catalog sync" }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText(/every (day|24 hours)/i);
    await expect(row.getByRole("button", { name: /^Run now/ })).toBeVisible();
  });

  test("opens what else can be done with a row, and the form from there", async ({ page }) => {
    await openConsole(page);
    const row = page.getByRole("list", { name: "Schedules" }).getByRole("listitem").filter({ hasText: "Catalog sync" }).first();
    await row.getByRole("button", { name: /^More for/ }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Save changes" })).toBeVisible();
    // The closing menu must not take the focus away from the form.
    await dialog.getByRole("textbox", { name: "Name" }).fill("renamed");
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("renamed");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("counts the schedules on the filter chips", async ({ page }) => {
    await openConsole(page);

    const chips = page.getByRole("group", { name: "Filter the schedules" });
    await expect(chips).toBeVisible();
    // The count is the whole list, so it is never zero on a daemon that holds
    // schedules — the number itself belongs to the daemon, not to this spec.
    await expect(chips.getByRole("button", { name: /^All/ })).toHaveText(/All\s*[1-9]\d*/);
    await expect(chips.getByRole("button", { name: /^Upkeep/ })).toBeVisible();
  });

  test("keeps the Triggers row where it was", async ({ page }) => {
    await openConsole(page);

    const nav = page.getByRole("navigation");
    // The Triggers row is still a row — the migration moves a surface, it does
    // not rename one.
    await expect(nav.getByRole("button", { name: "Triggers", exact: true })).toHaveCount(1);

    // And it still lands on the Schedules view, which is where it always did.
    await nav.getByRole("button", { name: "Triggers", exact: true }).click();
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "schedules");
  });

});

test.describe("Agezt Web UI — the V2 schedule form", () => {
  test.setTimeout(5 * 60_000);

  test("opens the form in a real dialog", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    await page.getByRole("button", { name: /New schedule/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The target is a radio group, not a grid of styled buttons.
    await expect(dialog.getByRole("radio", { name: /Agent task/ })).toBeVisible();
    await expect(dialog.getByRole("radio", { name: /Workflow/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Create schedule/ })).toBeVisible();
  });

  test("creates a schedule through the form, and the list shows it", async ({ page }) => {
    await openConsole(page);

    await page.getByRole("button", { name: /New schedule/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Agent task").fill("v2 e2e brief");
    await dialog.getByRole("button", { name: /Create schedule/ }).click();

    // The dialog closes on success.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const list = page.getByRole("list", { name: "Schedules" });
    await expect(list.getByText("V2 e2e brief").first()).toBeVisible({ timeout: 20_000 });
  });

});
