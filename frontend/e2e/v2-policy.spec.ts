import { test, expect, type Page } from "@playwright/test";

// The Policy page in a real browser: it mounts, says what agents may do, its dialogs close
// with Escape, and the two questions and a blocked phrase go to the daemon and back. The
// phrase is removed in the same test, so the daemon's home is left as it was found.
//
// What the demo daemon governs is its own business, so the dialog for one action is opened
// only when there is one. Every other state is held by `src/v2policy.test.tsx`.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make webui-e2e`; it
// reads `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/policy"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/policy") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI: Policy", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its sections", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "policy");
    await expect(page.getByRole("heading", { name: "Policy", level: 1 })).toBeVisible();
    for (const name of ["Always blocked", "Try it", "What was decided"]) {
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    }
  });

  test("says in a sentence what agents may do", async ({ page }) => {
    await openConsole(page);
    // Either nothing is governed, or the sentence and the fold with the rest are there.
    const empty = page.getByText("Nothing is under a policy yet");
    const fold = page.getByRole("button", { name: /^(All \d+ things agents can do|The other \d+: )/ });
    await expect(empty.or(fold).first()).toBeVisible();
  });

  test("never claims an answer it was not told", async ({ page }) => {
    await openConsole(page);
    const line = page.getByText(/^When something needs your yes:/);
    await expect(line).toHaveText(
      /: (AGEZT asks you and waits|It runs without asking|It is refused|Not known yet)$/,
    );
  });

  test("the mode dialog is a real dialog that Escape closes", async ({ page }) => {
    await openConsole(page);

    await page.getByRole("button", { name: "Change what happens when something needs your yes" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(3);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the dialog for one action offers three answers and Escape closes it", async ({ page }) => {
    await openConsole(page);

    // The list of all actions is folded, and what is folded cannot be clicked.
    const fold = page.getByRole("button", { name: /^(All \d+ things agents can do|The other \d+: )/ });
    const nothing = page.getByText("Nothing is under a policy yet");
    await expect(nothing.or(fold).first()).toBeVisible();
    if (await nothing.isVisible()) {
      test.skip(true, "the demo daemon governs no action, so there is nothing to change");
    }
    await fold.click();
    await page.getByRole("list", { name: "Set like most" }).getByRole("button", { name: /^Change / }).first().click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // One of the three is checked: the one that counts now.
    await expect(dialog.getByRole("radio")).toHaveCount(3);
    await expect(dialog.locator("[role=radio][aria-checked=true]")).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the redaction probe really round-trips", async ({ page }) => {
    await openConsole(page);

    await page.getByRole("button", { name: "Would this secret be removed?" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // The text rides the POST body, never a URL, so the secret cannot land in
    // an access log — and the answer is a verdict, not the matched secret.
    //
    // The fixture is a BARE key, and that is load-bearing twice. The daemon's
    // own rule wants sk- followed by at least twenty characters, so a shorter
    // one is not a secret to it at all — the first version of this test sent a
    // sixteen-character key and the probe answered "no match", which the
    // assertion below used to accept. And a labelled assignment is the exact
    // shape the repository's secret scan refuses to carry in a file, so the
    // fixture is written the way a real key appears in a log line, not the way
    // it appears in a config.
    //
    // So this test demands the POSITIVE verdict. Both e2e runners boot the
    // daemon without AGEZT_REDACT=off, which is the default, so a live redactor
    // is always there; a "no match" here would mean the fixture stopped being a
    // secret, and a "redactor OFF" would mean the run could no longer prove
    // anything at all. Neither is a pass.
    await dialog.getByLabel("Text to check").fill("sk-1234567890abcdefghijklmnop");
    await dialog.getByRole("button", { name: "Check" }).click();
    await expect(dialog.getByText("It would be removed", { exact: true })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a blocked phrase goes to the daemon and back, and the ones AGEZT ships stay", async ({ page }) => {
    await openConsole(page);

    await page.getByRole("button", { name: "Block a phrase" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Phrase to block").fill("e2e-blocked-phrase");
    await dialog.getByRole("button", { name: "Block it" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const own = page.getByRole("list", { name: "Phrases you blocked" });
    await expect(own.getByText("e2e-blocked-phrase")).toBeVisible();

    // The ones AGEZT ships are listed without a button.
    await page.getByRole("button", { name: /blocked by AGEZT itself$/ }).click();
    const shipped = page.getByRole("list", { name: "Phrases blocked by AGEZT itself" });
    await expect(shipped.getByRole("listitem").first()).toBeVisible();
    await expect(shipped.getByRole("button")).toHaveCount(0);

    // Removed again, so the daemon's home is left as it was found.
    await page.getByRole("button", { name: "Stop blocking “e2e-blocked-phrase”" }).click();
    await expect(page.getByRole("list", { name: "Phrases you blocked" })).toHaveCount(0);
  });

  test("lists what was decided, or says that nothing was", async ({ page }) => {
    await openConsole(page);
    const log = page.getByRole("list", { name: "Decisions" });
    const empty = page.getByText(/^No decision yet\./);
    // The demo provider never calls a tool, so there is normally nothing.
    await expect(log.or(empty)).toBeVisible();
  });
});

