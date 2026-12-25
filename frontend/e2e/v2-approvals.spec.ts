import { test, expect, type Page } from "@playwright/test";

// The Approvals page and the bell in the header, in a real browser.
//
// The harness cannot make an agent ask for something: its offline provider only answers
// with text and never calls a tool. The requests themselves are held by the unit tests
// (`src/v2approvals.test.tsx`); this holds the page around them.
//
// Run with `scripts/webui-e2e.sh` or `make webui-e2e`.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/approvals"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/approvals") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

/** The bell, scoped to the header — the nav has a row called "Approvals" too. */
function bell(page: Page) {
  return page.locator("aside").getByRole("button", { name: "Approvals, nothing is waiting" });
}

test.describe("Agezt Web UI — Approvals", () => {
  test.setTimeout(5 * 60_000);

  test("mounts with its two sections", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "approvals");
    await expect(page.getByRole("heading", { name: "Approvals", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Waiting for you" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Already decided" })).toBeVisible();
    await expect(page.getByText("Nothing waits for you", { exact: true })).toBeVisible();
  });

  test("counts the verdicts on the history chips", async ({ page }) => {
    await openConsole(page);

    const chips = page.getByRole("group", { name: "Filter the decisions by answer" });
    await expect(chips).toBeVisible();
    for (const label of ["All", "Approved", "Denied", "No answer"]) {
      await expect(chips.getByRole("button", { name: new RegExp(`^${label}`) })).toBeVisible();
    }

    // A bucket with no records says so, instead of showing a blank panel.
    await chips.getByRole("button", { name: /^No answer/ }).click();
    await expect(page.getByText("Every request got an answer.")).toBeVisible();
  });

  test("the bell is a real disclosure, and an empty one still opens", async ({ page }) => {
    await openConsole(page);

    const trigger = bell(page);
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText("Nothing waits for you.", { exact: true })).toBeVisible();

    // Escape closes it.
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("the bell's link reaches the Approvals page from anywhere", async ({ page }) => {
    await openConsole(page, "#/runs");

    await bell(page).click();
    await page.getByRole("dialog").getByRole("link", { name: "Open the page" }).click();

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "approvals");
  });
});

