import { test, expect, type Page } from "@playwright/test";

// The V2 workflow canvas panels.
//
// WHY THIS SPEC EXISTS
//
// V2-3c-6a moves the Workflows canvas PANELS to the V2 layer: the node
// configuration form, the copilot, the run history and the create flow. They
// are written on the Radix primitives, and the legacy console renders THEM.
//
// A unit test can prove that a Radix Select renders a combobox. Only a real
// browser can prove the things that actually broke when a hand-rolled dialog
// was replaced:
//
//   1. THE DIALOG IS REALLY A DIALOG: the create flow and the copilot open a
//      Radix dialog — announced, focus-trapped, Escape-closable — and the
//      overlay does not swallow the clicks inside the panel. (A real defect
//      once sat in this console: the hand-rolled panel was UNDER its own
//      overlay, and every click inside it was eaten.)
//   2. THE NODE FORM IS REAL: a choice is a listbox, a boolean is a switch,
//      and every field is named by its label.
//   3. THE NAME REFUSAL IS BESIDE THE FIELD: the daemon's name rule shows
//      next to the input, not in a corner.
//
// The harness seeds one workflow (`agt workflow save --file`), so the canvas
// has a node to select.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other
// specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The legacy URL: the console as it is today, canvas and all. */
function legacyUrl(hash = "#/workflows"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openLegacy(page: Page, hash = "#/workflows") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 workflow canvas panels", () => {
  test.setTimeout(5 * 60_000);

  test("the create flow is a real dialog, and its refusal is beside the field", async ({
    page,
  }) => {
    await openLegacy(page);
    await page.getByRole("button", { name: /New workflow/ }).click();

    // A Radix dialog: it announces itself, and it owns the keyboard.
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Workflow name" })).toBeVisible();

    // The name rule's refusal lands NEXT TO THE FIELD — the field contract's
    // whole point. A toast in the corner is not an answer to "why?".
    await dialog.getByRole("textbox", { name: "Workflow name" }).fill("Not A Name");
    await dialog.getByRole("button", { name: "Create workflow" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/lowercase/);

    // The panel is still reachable: the overlay does not eat the clicks.
    await dialog.getByRole("textbox", { name: "Workflow name" }).fill("e2e-made");
    await expect(dialog.getByRole("textbox", { name: "Workflow name" })).toHaveValue("e2e-made");

    // Escape closes it.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("the node form is a real form: a listbox, a switch, and labelled fields", async ({
    page,
  }) => {
    await openLegacy(page, "#/workflows/e2e-workflow");
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();

    // Select the seeded trigger node on the canvas.
    const node = page.locator(".react-flow__node").first();
    await expect(node).toBeVisible();
    await node.click();

    // The node panel is the V2 one: its fields are named by their labels.
    await expect(page.getByLabel("Label")).toBeVisible();
    await expect(page.getByLabel("Interval seconds (cron)")).toBeVisible();

    // A choice is a REAL listbox — and it opens.
    const kind = page.getByRole("combobox", { name: "Kind" });
    await expect(kind).toBeVisible();
    await kind.click();
    const listbox = page.getByRole("listbox");
    await expect(listbox).toBeVisible();
    await expect(listbox.getByRole("option", { name: "cron" })).toBeVisible();
    await page.keyboard.press("Escape");

    // A boolean is a REAL switch.
    await expect(page.getByRole("switch")).toBeVisible();
  });

  test("the copilot is a real dialog", async ({ page }) => {
    await openLegacy(page, "#/workflows/e2e-workflow");
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();

    await page.getByRole("button", { name: "Toggle copilot" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Copilot description" })).toBeVisible();
    // The panel is not a picture you can look at and not touch.
    await dialog.getByRole("textbox", { name: "Copilot description" }).fill("a workflow that pings");
    await expect(dialog.getByRole("textbox", { name: "Copilot description" })).toHaveValue(
      "a workflow that pings",
    );
  });
});
