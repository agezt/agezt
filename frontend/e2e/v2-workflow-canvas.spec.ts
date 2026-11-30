import { test, expect, type Page } from "@playwright/test";

// The V2 workflow canvas.
//
// WHY THIS SPEC EXISTS
//
// V2-3c-6a moved the Workflows canvas PANELS to the V2 layer: the node
// configuration form, the copilot, the run history and the create flow. They
// are written on the Radix primitives, and the legacy console renders THEM.
//
// V2-3c-6b moved the GRAPH: the React Flow host, the node card, the palette
// and the editor state around them (`components/v2/automate/workflow-graph.tsx`
// and `.../workflow-canvas.tsx`). Both consoles render THAT canvas now.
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
// And for the GRAPH (V2-3c-6b), only a browser can prove that the canvas
// really DRAWS: React Flow measures its container, and a node that was never
// measured is in the DOM but invisible.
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

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/workflows"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

async function openLegacy(page: Page, hash = "#/workflows") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

async function openV2(page: Page, hash = "#/workflows") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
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

test.describe("Agezt Web UI — the V2 workflow graph", () => {
  test.setTimeout(5 * 60_000);

  test("the canvas DRAWS the node card: its type, its name and its gist", async ({ page }) => {
    await openV2(page, "#/workflows/e2e-workflow");
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();

    // React Flow measures its container before a node becomes visible — so
    // this is a real browser assertion, not a DOM one.
    const node = page.locator(".react-flow__node").first();
    await expect(node).toBeVisible();
    // The TYPE of the node, and the one-line gist of its configuration.
    // (exact: the card also shows the node's own name — "trigger" — and
    // Playwright's text match is case-insensitive without it.)
    await expect(node.getByText("Trigger", { exact: true })).toBeVisible();
    await expect(node.getByText("cron every 3600s")).toBeVisible();
    // The card wears a TONE — a meaning the theme can change — not a raw hue.
    await expect(node.locator("> div").first()).toHaveClass(/border-status-good/);
  });

  test("the palette adds a node to the canvas", async ({ page }) => {
    await openV2(page, "#/workflows/e2e-workflow");
    await expect(page.getByText("1 node(s) · 0 edge(s)")).toBeVisible();

    await page.getByRole("button", { name: "Add Tool node" }).click();

    // The graph grew, and the toolbar says so.
    await expect(page.getByText("2 node(s) · 0 edge(s)")).toBeVisible();
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
    // The new node is selected, so its form opens on the right.
    await expect(page.getByRole("button", { name: "Apply node config" })).toBeVisible();
  });

  test("the legacy console draws the SAME graph", async ({ page }) => {
    await openLegacy(page, "#/workflows/e2e-workflow");
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();

    const node = page.locator(".react-flow__node").first();
    await expect(node).toBeVisible();
    await expect(node.getByText("cron every 3600s")).toBeVisible();
  });

  test("the address carries the operator from the table to the canvas", async ({ page }) => {
    await openV2(page);
    const table = page.getByRole("table", { name: "The workflows the daemon holds" });
    await table.getByTitle("Open e2e-workflow on the canvas").click();

    await expect(page).toHaveURL(/#workflows\/e2e-workflow/);
    await expect(page.locator(".react-flow__node").first()).toBeVisible();

    // Back to the list — and the list is the table again.
    await page.getByRole("button", { name: "Back to list" }).click();
    await expect(page).toHaveURL(/#workflows$/);
    await expect(page.getByRole("table", { name: "The workflows the daemon holds" })).toBeVisible();
  });
});
