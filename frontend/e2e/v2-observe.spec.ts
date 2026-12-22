import { test, expect, type Page } from "@playwright/test";

// The V2 Observe surfaces — the Mission Control cockpit, the Live Stream and
// the new Timeline.
//
// WHY THIS SPEC EXISTS
//
// V2-3b moves the Observe section and ADDS a surface to it. Four things have
// to hold in a real browser, not just in a unit test:
//
//   1. THE TIMELINE IS A ROW: the V2 nav shows it in the Observe section.
//   2. THE ADDRESS: `#/timeline` renders the Timeline. A new surface with no
//      deep link is a surface nobody can bookmark, share or link to.
//   3. O4 — BESIDE, NOT INSTEAD: the Live Stream keeps its own row and its
//      own tab. The Timeline is a second reading of the same events, not a
//      replacement for the raw one.
//   4. NOT A SECOND SURFACE: Timeline is a row of its own beside the Live
//      Stream, and `#/mission` still opens Mission Control.
//
// Run with `scripts/nav-audit.ps1` (boots a keyless demo daemon on :18799) or
// `make webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the
// other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/mission"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/mission") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Observe surfaces", () => {
  test.setTimeout(5 * 60_000);

  test("shows the Timeline in the Observe section", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: "Observe", exact: true }).first().click();

    // The Monitor row keeps both its facets…
    await expect(nav.getByRole("button", { name: "Monitor", exact: true }).last()).toBeVisible();
    // …the Timeline is a row of its own…
    await expect(nav.getByRole("button", { name: "Timeline", exact: true }).last()).toBeVisible();
    // …and Runs is still there.
    await expect(nav.getByRole("button", { name: "Runs", exact: true }).last()).toBeVisible();
  });

  test("keeps #/timeline addressable", async ({ page }) => {
    await openConsole(page, "#/timeline");
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "timeline");
    await expect(page.getByRole("heading", { name: "Timeline", level: 1 })).toBeVisible();

    // The phase chips are the Timeline's own vocabulary.
    await expect(page.getByRole("button", { name: /^Wake/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Outcome/ })).toBeVisible();
  });

  test("keeps the Live Stream beside the Timeline (O4)", async ({ page }) => {
    await openConsole(page, "#/timeline");

    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: "Observe", exact: true }).first().click();
    await nav.getByRole("button", { name: "Monitor", exact: true }).last().click();

    // The Monitor row still holds both facets — the raw one did not die.
    await expect(page.getByRole("tab", { name: "Mission Control", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Live Stream", exact: true })).toBeVisible();
  });

  test("shows the V2 cockpit on the Monitor row", async ({ page }) => {
    await openConsole(page, "#/mission");
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "mission");
    await expect(page.getByRole("heading", { name: "Mission Control", level: 1 })).toBeVisible();

    // The four cockpit questions.
    await expect(page.getByText("Events/sec")).toBeVisible();
    await expect(page.getByText("Runs in flight")).toBeVisible();
    await expect(page.getByText("Awaiting you")).toBeVisible();
    await expect(page.getByText("Spend today")).toBeVisible();
  });

});
