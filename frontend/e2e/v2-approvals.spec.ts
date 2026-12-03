import { test, expect, type Page } from "@playwright/test";

// The V2 Approvals row, and the bell BOTH shells render.
//
// WHY THIS SPEC EXISTS
//
// V2-3d-1 turns the human-in-the-loop queue into two tables and moves the
// header bell onto a Radix Popover. Four things have to hold in a real browser,
// not just in jsdom:
//
//   1. THE ROW MOUNTS under the V2 flag, with its two sections — what is
//      waiting and what was decided — and the verdict counts on the chips.
//   2. THE BELL IS A DISCLOSURE: `aria-haspopup`, `aria-expanded`, Escape to
//      close. The hand-positioned panel it replaced had none of them.
//   3. AN EMPTY BELL STILL OPENS: it answers "is anything waiting on me?"
//      without leaving the page, and its Open action still reaches the row.
//   4. BOTH SHELLS RENDER THE SAME BELL — a copy would be a second
//      implementation of the decision rules, and the two would drift.
//
// WHAT THIS SPEC CANNOT SEED, AND WHY THAT IS NOT A GAP
//
// A pending approval exists only when a tool call lands on an ask-class
// capability under AskPolicy=AskPrompt. The e2e daemon runs the offline demo
// echo provider (`AGEZT_DEMO_ECHO=1`), which answers with text and never calls
// a tool, so no request can be queued from the harness. The QUEUE ROWS — the
// label, the tool line, the effect class, the decision context, grant and deny
// — are therefore held by the unit tests (`src/v2approvals.test.tsx`), and this
// spec holds everything that does not depend on a seeded request.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other
// specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/approvals"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/approvals"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openV2(page: Page, hash = "#/approvals") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

async function openLegacy(page: Page, hash = "#/approvals") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

/** The bell, scoped to the header — the nav has a row called "Approvals" too. */
function bell(page: Page) {
  return page.locator("header").getByRole("button", { name: "Approvals — nothing is waiting" });
}

test.describe("Agezt Web UI — the V2 Approvals row", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its two sections", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "approvals");
    await expect(page.getByRole("heading", { name: "Approvals", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Waiting on you" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Decisions on record" })).toBeVisible();
    // With nothing queued, the queue says what that means — it does not print a
    // bare zero.
    await expect(page.getByText(/No agent is waiting on your eyes/)).toBeVisible();
  });

  test("counts the verdicts on the history chips", async ({ page }) => {
    await openV2(page);

    const chips = page.getByRole("group", { name: "Filter the decisions by verdict" });
    await expect(chips).toBeVisible();
    for (const label of ["All", "Granted", "Denied", "Timed out"]) {
      await expect(chips.getByRole("button", { name: new RegExp(`^${label}`) })).toBeVisible();
    }

    // A bucket with no records says so, instead of showing a blank panel.
    await chips.getByRole("button", { name: /^Timed out/ }).click();
    await expect(page.getByText("No timeout decisions on record yet")).toBeVisible();
  });

  test("the bell is a real disclosure, and an empty one still opens", async ({ page }) => {
    await openV2(page);

    const trigger = bell(page);
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText(/Nothing is waiting on you/)).toBeVisible();

    // Escape closes it — the hand-rolled panel had no keyboard dismissal at all.
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("the bell's Open action reaches the Approvals row from anywhere", async ({ page }) => {
    await openV2(page, "#/runs");

    await bell(page).click();
    await page.getByRole("dialog").getByRole("button", { name: "Open", exact: true }).click();

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "approvals");
  });
});

test.describe("Agezt Web UI — the legacy console shows the same bell", () => {
  test.setTimeout(5 * 60_000);

  test("the legacy header renders the V2 bell, and the legacy page keeps its cards", async ({
    page,
  }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openLegacy(page);

    // The SAME widget, not a copy: the legacy header's bell is the Radix
    // popover with the same disclosure attributes.
    const trigger = bell(page);
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    await trigger.click();
    await expect(page.getByText(/Nothing is waiting on you/)).toBeVisible();
    await page.keyboard.press("Escape");

    // And the legacy page is still its own surface, with its own two cards.
    await expect(page.getByRole("heading", { name: "Pending" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
    await expect(page.getByText(/No agent is waiting on your eyes/)).toBeVisible();
  });
});
