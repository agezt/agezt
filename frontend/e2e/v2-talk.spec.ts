import { test, expect, type Page } from "@playwright/test";

// The V2 Talk surface — Chat, the docked peek and the Voice mode.
//
// WHY THIS SPEC EXISTS
//
// V2-3a is the first slice where the strangler moves a SURFACE. Three things
// have to hold in a real browser, not just in a unit test:
//
//   1. THE FOLD: the Talk section shows Jarvis and Chat — and no Voice row,
//      because Voice is a MODE of Chat now. The legacy console still shows
//      all three, so this spec must be able to tell the two apart.
//   2. THE ADDRESS: `#voice` still resolves. It lands on Chat, in voice mode.
//      A fold that dropped the id would break every old bookmark.
//   3. THE DOCKED PEEK: the peek is a COLUMN. It must not be a modal, and it
//      must not cover the page the operator is reading.
//
// Run with `scripts/nav-audit.ps1` (boots a keyless demo daemon on :18799) or
// `make webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the
// other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

function v2Url(hash = "#/chat"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

async function openV2(page: Page, hash = "#/chat") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Talk surface", () => {
  test.setTimeout(5 * 60_000);

  test("folds Voice into Chat in the nav", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page, "#/runs");

    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: "Talk", exact: true }).first().click();

    // Jarvis and Chat are rows.
    await expect(nav.getByRole("button", { name: "Jarvis", exact: true }).last()).toBeVisible();
    await expect(nav.getByRole("button", { name: "Chat", exact: true }).last()).toBeVisible();
    // Voice is a MODE, not a row.
    await expect(nav.getByRole("button", { name: "Voice", exact: true })).toHaveCount(0);
  });

  test("keeps #voice addressable — it lands on Chat", async ({ page }) => {
    await openV2(page, "#/voice");
    // The view is Chat…
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "chat");
    // …and the mode is Voice. (In voice mode the composer gives way to the
    // voice cockpit: one capability, one surface, one entry point.)
    await expect(page.getByRole("radio", { name: "Voice mode" })).toHaveAttribute("aria-checked", "true");
  });

  test("switches the mode through the address", async ({ page }) => {
    await openV2(page, "#/chat");
    await page.getByRole("radio", { name: "Voice mode" }).click();
    await page.waitForFunction(() => window.location.hash.includes("voice"), undefined, {
      timeout: 20_000,
    });
  });

  test("docks the chat peek beside the content, not over it", async ({ page }) => {
    await openV2(page, "#/runs");
    await expect(page.getByTestId("chat-peek")).toHaveCount(0);

    // The header's Chat button opens the peek.
    await page.getByRole("button", { name: "Chat", exact: true }).first().click();
    const peek = page.getByTestId("chat-peek");
    await expect(peek).toBeVisible();

    // It is NOT a modal: nothing is dimmed and the focus is not trapped.
    await expect(peek).not.toHaveAttribute("aria-modal", /.*/);

    // The content the operator was reading is still there, beside it.
    await expect(page.locator("[data-view-root]")).toBeVisible();

    // And Escape closes it.
    await page.keyboard.press("Escape");
    await expect(peek).toHaveCount(0);
  });
});
