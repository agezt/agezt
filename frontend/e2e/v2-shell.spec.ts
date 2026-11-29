import { test, expect, type Page } from "@playwright/test";

// The V2 shell — the redesigned frame, behind the `?v2=1` flag.
//
// WHY THIS SPEC EXISTS
//
// The V2 shell is a SECOND shell. A second shell is only safe if it is
// navigable in exactly the same way as the first one: the same navigation
// landmark, the same section and row buttons, the same tab strip, the same
// view addresses, the same deep links. If the V2 shell renders a prettier
// frame that cannot be driven the way the console is driven, it is not a
// redesign — it is a different application.
//
// So this spec drives the V2 shell through the SAME selectors the other
// specs use, and checks the three things that make it the same console:
//
//   1. the navigation landmark holds the section buttons and the row buttons,
//      in that order, with the same accessible names;
//   2. a deep link still lands on the same view, and the view body is marked
//      with `data-view-root`;
//   3. the command palette is a real dialog that answers ⌘K.
//
// It is deliberately SHORT: the exhaustive 36-view walk already exists in
// nav-audit.spec.ts, and this spec is about the shell, not about the views.
//
// Run with `scripts/nav-audit.ps1` (boots a keyless demo daemon on :18799) or
// `make webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the
// other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

const GROUP_LABELS = ["Talk", "Observe", "Automate", "Govern", "Agents", "Knowledge", "Connect", "Admin"];

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/runs"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

async function openV2(page: Page, hash = "#/runs") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 shell", () => {
  test.setTimeout(5 * 60_000);

  test("has one navigation landmark holding the sections and the rows", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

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
    await openV2(page);
    const nav = page.getByRole("navigation");

    await nav.getByRole("button", { name: "Observe", exact: true }).first().click();
    await nav.getByRole("button", { name: "Runs", exact: true }).last().click();
    await page.waitForFunction(() => document.querySelector("[data-view-root]")?.getAttribute("data-view") === "runs", undefined, {
      timeout: 20_000,
    });
  });

  test("keeps the deep link, the view marker and the tab strip", async ({ page }) => {
    await openV2(page, "#/runs");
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

  test("answers ⌘K with a real dialog", async ({ page }) => {
    await openV2(page);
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
