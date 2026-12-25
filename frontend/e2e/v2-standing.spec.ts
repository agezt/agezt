import { test, expect, type Page } from "@playwright/test";

// The Standing orders page and its form. The harness made one order ("e2e standing", at 08:00
// every day), so the list has a row.
//
// Runs with `scripts/webui-e2e.sh` (or `make webui-e2e`), which starts a keyless demo daemon
// and sets `AGEZT_WEBUI_URL`.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/standing"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/standing") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Standing orders row", () => {
  test.setTimeout(5 * 60_000);

  test("lists the orders with what wakes each one", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "standing");
    const row = page.getByRole("list", { name: "Standing orders" }).getByRole("listitem").filter({ hasText: "e2e standing" }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText("every day at 08:00");
  });

  test("counts the standing orders on the filter chips", async ({ page }) => {
    await openConsole(page);

    const chips = page.getByRole("group", { name: "Filter standing orders" });
    await expect(chips).toBeVisible();
    // The count is the whole list, so it is never zero on a daemon that holds
    // an order — the number itself belongs to the daemon, not to this spec.
    await expect(chips.getByRole("button", { name: /^All/ })).toHaveText(/All\s*[1-9]\d*/);
    await expect(chips.getByRole("button", { name: /^Needs attention/ })).toBeVisible();
  });

  test("keeps the Triggers row where it was", async ({ page }) => {
    await openConsole(page);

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
    await openConsole(page);

    await page.getByRole("button", { name: /New order/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The trigger kind is a radio group, not a grid of styled buttons.
    await expect(dialog.getByRole("radio", { name: "A time" })).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "Something that happens" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Create order/ })).toBeVisible();
  });

  test("creates a standing order through the form, and the list shows it", async ({ page }) => {
    await openConsole(page);

    await page.getByRole("button", { name: /New order/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: /^Name/ }).fill("v2 e2e standing");
    await dialog.getByRole("textbox", { name: /^When/ }).fill("0 9 * * *");
    await dialog.getByRole("button", { name: /Create order/ }).click();

    // The dialog closes on success.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const list = page.getByRole("list", { name: "Standing orders" });
    await expect(list.getByText("v2 e2e standing").first()).toBeVisible({ timeout: 20_000 });
  });

});
