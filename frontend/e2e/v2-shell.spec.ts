import { test, expect, type Page } from "@playwright/test";

// The V2 shell — the console's frame (V2-4 deleted the old shell and its flag).
//
// WHY THIS SPEC EXISTS
//
// The shell is only safe if it is navigable: the same navigation landmark, the
// same section and row buttons, the same tab strip, the same view addresses,
// the same deep links. If the shell renders a prettier frame that cannot be
// driven the way the console is driven, it is not a redesign — it is a
// different application.
//
// So this spec drives the shell through the SAME selectors the other specs use,
// and checks the three things that make it the console:
//
//   1. the navigation landmark holds the section buttons and the row buttons,
//      in that order, with the same accessible names;
//   2. a deep link still lands on the same view, and the view body is marked
//      with `data-view-root`;
//   3. the command palette is a real dialog that answers ⌘K.
//
// It is deliberately SHORT: the exhaustive 37-view walk already exists in
// nav-audit.spec.ts, and this spec is about the shell, not about the views.
//
// Run with `scripts/nav-audit.ps1` (boots a keyless demo daemon on :18799) or
// `make webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the
// other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

const GROUP_LABELS = ["Home", "Chat", "Work", "Agents", "Knowledge", "Connections", "Settings"];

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

test.describe("Agezt Web UI — the V2 shell", () => {
  test.setTimeout(5 * 60_000);

  test("has one navigation landmark holding the sections and the rows", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    const nav = page.getByRole("navigation");
    // Exactly ONE landmark: the specs read the nav without `.first()`, so a
    // second one would make every nav assertion ambiguous.
    await expect(nav).toHaveCount(1);

    // The section buttons come first, each named after its section.
    for (const label of GROUP_LABELS) {
      await expect(nav.getByRole("button", { name: label, exact: true }).first()).toBeVisible();
    }

    // And the rows of the open section follow them.
    const buttons = nav.getByRole("button");
    const count = await buttons.count();
    expect(count).toBeGreaterThan(GROUP_LABELS.length);
  });

  test("navigates between sections and rows", async ({ page }) => {
    await openConsole(page);
    const nav = page.getByRole("navigation");

    await nav.getByRole("button", { name: "Work", exact: true }).first().click();
    await nav.getByRole("button", { name: "Runs", exact: true }).last().click();
    await page.waitForFunction(() => document.querySelector("[data-view-root]")?.getAttribute("data-view") === "runs", undefined, {
      timeout: 20_000,
    });
  });

  test("keeps the deep link, the view marker and the tab strip", async ({ page }) => {
    await openConsole(page, "#/runs");
    const root = page.locator("[data-view-root]");
    await expect(root).toHaveAttribute("data-view", "runs");
    await expect(root).not.toHaveText("");

    // A row with several views renders a tab strip, and the strip is a real
    // tablist — the same contract the other specs read.
    const tabs = page.getByRole("tab");
    if ((await tabs.count()) > 0) {
      await expect(tabs.first()).toHaveAttribute("aria-selected", /true|false/);
    }
  });

  // "Visible" is not enough here: a panel below the fold is visible to Playwright and
  // to nobody else.
  for (const [width, height] of [[1280, 720], [390, 844]]) {
    test(`opens every kind of dialog inside a ${width}x${height} window`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openConsole(page, "#/schedules");
      const inside = async (what: string) => {
        const dialog = page.getByRole("dialog");
        await expect(dialog, what).toBeVisible();
        await expect
          .poll(async () => {
            const b = (await dialog.boundingBox())!;
            return b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height;
          }, { message: `${what} lies inside the window` })
          .toBe(true);
        await page.keyboard.press("Escape");
        await expect(dialog, what).toHaveCount(0);
      };

      await page.keyboard.press("ControlOrMeta+k");
      await inside("the palette");
      await page.getByRole("button", { name: "New schedule" }).first().click();
      await inside("a form");
      if (width < 1024) {
        await page.getByRole("button", { name: "Open navigation menu" }).click();
        await inside("the navigation");
        return;
      }
      await page.getByRole("button", { name: "Stop everything" }).click();
      await inside("a question");
    });
  }

  test("answers ⌘K with a real dialog", async ({ page }) => {
    await openConsole(page);
    await page.keyboard.press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("combobox")).toBeVisible();

    await dialog.getByRole("combobox").fill("runs");
    await expect(dialog.getByRole("option").first()).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});
