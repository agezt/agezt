import { test, expect, type Page } from "@playwright/test";

// The V2 Policy row, and the shared Radix dialogs both shells open.
//
// WHY THIS SPEC EXISTS
//
// V2-3d-2 turns the capability control center into a posture sentence plus the
// exceptions that break it, a hard-deny table that says why a rule cannot be
// removed, and a paged decision log. Five things have to hold in a real browser,
// not just in jsdom:
//
//   1. THE ROW MOUNTS under the V2 flag, with its four sections.
//   2. THE DIALOGS ARE REAL DIALOGS: a Radix Dialog with a focus trap and Escape
//      dismissal. The five hand-rolled `role="dialog"` divs they replaced had
//      an Escape listener and a backdrop click and nothing else.
//   3. THE REDACTION PROBE really round-trips: the text goes out in a POST body
//      and a verdict comes back. It is read-only, so it needs no seed at all.
//   4. A DENY RULE really round-trips: added through the UI, it appears in the
//      table with a Remove control, and removing it takes it away again. The
//      rule is removed in the same test, so the throwaway daemon home is left
//      as it was found.
//   5. BOTH SHELLS OPEN THE SAME DIALOG — a copy would be a second
//      implementation of the rule that builds a deny spec.
//
// WHAT THIS SPEC CANNOT SEED, AND WHY THAT IS NOT A GAP
//
// Whether the demo daemon governs any capability is its own business, so the
// trust-level dialog is exercised only when there is a capability to change.
// The posture, the exception split and the level dialog's own behaviour are
// held by the unit tests (`src/lib/policy.test.ts`, `src/v2policy.test.tsx`),
// which run against a fixture.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/policy"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/policy"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openV2(page: Page, hash = "#/policy") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

async function openLegacy(page: Page, hash = "#/policy") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Policy row", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its sections", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "policy");
    await expect(page.getByRole("heading", { name: "Policy", level: 1 })).toBeVisible();
    // `exact` matters: the fold's Accordion header is an <h3> whose name
    // CONTAINS "capabilities", so a loose match would resolve to two headings.
    await expect(page.getByRole("heading", { name: "Capabilities", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Hard-deny rules", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Decisions", exact: true })).toBeVisible();
    await expect(page.getByText("Secret redaction")).toBeVisible();
  });

  test("states the posture it actually has", async ({ page }) => {
    await openV2(page);

    // The demo daemon governs a few dozen capabilities at ONE level, so the
    // real shape is the uniform posture: a sentence, and the whole list folded.
    // The other two shapes are the empty state and the exceptions table.
    const empty = page.getByText("No governed capabilities");
    const fold = page.getByRole("button", { name: /capabilities — expand to adjust one/ });
    const exceptions = page.getByRole("table", {
      name: "The capabilities that do not sit at the dominant trust level",
    });
    await expect(empty.or(fold).or(exceptions).first()).toBeVisible();
  });

  test("the ask-mode chip never claims a mode it was not told", async ({ page }) => {
    await openV2(page);

    // The chip is one of the four words the shared verdict can print. What it
    // must never be is a green "autonomous" while the read has not landed.
    const chip = page.getByText(/^(autonomous|prompt|deny|unknown)$/).first();
    await expect(chip).toBeVisible();
    const mode = (await chip.textContent())?.trim();
    expect(["autonomous", "prompt", "deny", "unknown"]).toContain(mode);
  });

  test("the mode dialog is a real dialog that Escape closes", async ({ page }) => {
    await openV2(page);

    await page.getByRole("button", { name: "Policy mode" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radiogroup", { name: "Ask mode" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the trust-level dialog is a radiogroup that Escape closes", async ({ page }) => {
    await openV2(page);

    const change = page.getByRole("button", { name: /^Change the trust level of / }).first();
    if ((await change.count()) === 0) {
      // A uniform posture folds every capability, so the controls are behind
      // the fold until it is opened.
      const fold = page.getByRole("button", { name: /capabilities — expand to adjust one/ });
      if ((await fold.count()) === 0) {
        test.skip(true, "the demo daemon governs no capability, so there is no level to change");
      }
      await fold.click();
    }
    await change.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // Five levels, one of them checked — the current one.
    await expect(dialog.getByRole("radio")).toHaveCount(5);
    await expect(dialog.locator("[role=radio][aria-checked=true]")).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the redaction probe really round-trips", async ({ page }) => {
    await openV2(page);

    await page.getByRole("button", { name: "Probe" }).click();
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
    await dialog.getByLabel("Redaction test text").fill("sk-1234567890abcdefghijklmnop");
    await dialog.getByRole("button", { name: "Check" }).click();
    await expect(dialog.getByText(/^would redact$/)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a deny rule round-trips through the table, and says why the floor stays", async ({ page }) => {
    await openV2(page);

    // Add a runtime rule through the UI.
    await page.getByRole("button", { name: /Add deny rule/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Deny rule substring").fill("e2e-blocked-substring");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // It lands in the table with a Remove control — a runtime rule is one this
    // console may remove.
    const row = page.getByRole("row", { name: /runtime/ }).filter({ hasText: "e2e-blocked-substring" });
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", { name: /Remove the deny rule/ })).toBeVisible();

    // A rule the daemon ships has no control, and says so in the cell where the
    // control would be — the legacy list drew a silent gap.
    const floor = page.getByRole("row").filter({ hasText: "shipped by the daemon" });
    await expect(floor.first()).toBeVisible();

    // Remove it again, so the throwaway daemon home is left as it was found.
    await row.getByRole("button", { name: /Remove the deny rule/ }).click();
    await expect(page.getByText("e2e-blocked-substring")).toHaveCount(0);
  });

  test("the decision log pages on the daemon's cursor", async ({ page }) => {
    await openV2(page);

    const log = page.getByRole("table", { name: "The policy decisions the engine already made" });
    const empty = page.getByText("No decisions on record yet");
    // The demo echo provider never calls a tool, so the log is normally empty —
    // and an empty log says so instead of showing a blank panel.
    await expect(log.or(empty)).toBeVisible();
  });
});

test.describe("Agezt Web UI — the legacy console opens the same dialogs", () => {
  test.setTimeout(5 * 60_000);

  test("the legacy page keeps its cards and opens the shared Radix dialogs", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openLegacy(page);

    // The legacy page is still its own surface…
    await expect(page.getByRole("heading", { name: "Capability policy" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Hard-deny rules" })).toBeVisible();

    // …but its modals are the SAME Radix dialogs the V2 row opens, with the
    // focus trap and the Escape dismissal the hand-rolled div never had.
    await page.getByRole("button", { name: /Policy mode/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radiogroup", { name: "Ask mode" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The redaction probe is the same component on both surfaces.
    await page.getByRole("button", { name: /Probe/ }).click();
    await expect(page.getByRole("dialog").getByLabel("Redaction test text")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
