import { test, expect, type Page } from "@playwright/test";

// The Runs page and the address of a run (`#runs/<id>`). The harness ran one intent, so the
// list has a row to open.
//
// Runs with `scripts/webui-e2e.sh` (or `make webui-e2e`), which starts a keyless demo daemon
// and sets `AGEZT_WEBUI_URL`.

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

  test("lists the runs by what they were for", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "runs");
    const list = page.getByRole("list", { name: "Runs", exact: true });
    await expect(list).toBeVisible();
    await expect(list.getByRole("listitem").filter({ hasText: "hello e2e" }).first()).toBeVisible();
  });

  test("gives every run a link to its own address", async ({ page }) => {
    await openConsole(page);

    const link = page.getByRole("list", { name: "Runs", exact: true }).getByRole("link").first();
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    expect(href, "a run's row must link to its own address").toMatch(/^#runs\/.+/);
  });

  test("opens the run's own page at that address", async ({ page }) => {
    await openConsole(page);

    const link = page.getByRole("list", { name: "Runs", exact: true }).getByRole("link").first();
    const href = (await link.getAttribute("href"))!;
    await link.click();

    // The address is in the URL — bookmarkable, shareable.
    await expect(page).toHaveURL(new RegExp(`${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "run");

    // The run's own page: its steps, and a way back to the list.
    await expect(page.getByRole("heading", { name: "How it went" })).toBeVisible();
    const back = page.getByRole("link", { name: /All runs/ });
    await expect(back).toHaveAttribute("href", "#runs");
  });

  test("keeps the Runs row as the destination — the address is a prefix, not a view", async ({ page }) => {
    await openConsole(page);

    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: "Work", exact: true }).first().click();

    // The Runs row is still ONE row — a run is a thing, not a destination.
    await expect(nav.getByRole("button", { name: "Runs", exact: true })).toHaveCount(1);

    // And the address is in the URL, so the browser's back button works.
    const link = page.getByRole("list", { name: "Runs", exact: true }).getByRole("link").first();
    await link.click();
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "run");
    await page.goBack();
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "runs");
  });

});
