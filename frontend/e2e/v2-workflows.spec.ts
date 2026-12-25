import { test, expect, type Page } from "@playwright/test";

// The Workflows page, and the address of a workflow (`#workflows/<name>`). The harness saved
// one workflow, so the list has a row.
//
// Runs with `scripts/webui-e2e.sh` (or `make webui-e2e`), which starts a keyless demo daemon
// and sets `AGEZT_WEBUI_URL`.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/workflows"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/workflows") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Workflows row", () => {
  test.setTimeout(5 * 60_000);

  test("says what starts each one, how big it is and how it last went", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "workflows");
    const row = page.getByRole("list", { name: "Workflows" }).getByRole("listitem").filter({ hasText: "e2e-workflow" });
    await expect(row).toContainText("every hour");
    await expect(row).toContainText("1 step");
    await expect(row).toContainText("Never run");
  });

  test("counts the buckets on the filter chips", async ({ page }) => {
    await openConsole(page);

    const chips = page.getByRole("group", {
      name: "Filter the workflows by how they start",
    });
    await expect(chips).toBeVisible();
    await expect(chips.getByRole("button", { name: /^All/ })).toContainText(/All\s*[1-9]\d*/);
    await expect(chips.getByRole("button", { name: /^By the clock/ })).toContainText(/By the clock\s*1/);
  });

  test("opens the canvas by ADDRESS", async ({ page }) => {
    await openConsole(page);

    const list = page.getByRole("list", { name: "Workflows" });
    await list.getByRole("link", { name: "e2e-workflow" }).click();

    // The address is the hand-off between the list and the canvas.
    await expect(page).toHaveURL(/#workflows\/e2e-workflow/);
    // And the canvas opens there.
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();
    await expect(page.getByText("1 step, 0 links")).toBeVisible();

    // Leaving the canvas lands on the list — not on an empty address.
    await page.getByRole("button", { name: "Back to list" }).click();
    await expect(page).toHaveURL(/#workflows$/);
    await expect(page.getByRole("list", { name: "Workflows" })).toBeVisible();
  });

  test("a bookmarked workflow opens the same canvas", async ({ page }) => {
    await openConsole(page, "#/workflows/e2e-workflow");
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();
    await expect(page.getByText("e2e-workflow")).toBeVisible();
  });

});
