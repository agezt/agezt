import { test, expect, type Page } from "@playwright/test";

// The workflow canvas in a real browser: its dialogs own the keyboard and their clicks, the
// form of a step is a real form, and React Flow measures and draws the cards (a card that was
// never measured is in the page but invisible). The harness saved one workflow with one step.
//
// Runs with `scripts/webui-e2e.sh` (or `make webui-e2e`), which starts a keyless demo daemon
// and sets `AGEZT_WEBUI_URL`.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/workflows"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/workflows") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 workflow canvas panels", () => {
  test.setTimeout(5 * 60_000);

  test("the create flow is a real dialog, and its refusal is beside the field", async ({
    page,
  }) => {
    await openConsole(page);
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
    await openConsole(page, "#/workflows/e2e-workflow");
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();

    // Select the seeded trigger node on the canvas.
    const node = page.locator(".react-flow__node").first();
    await expect(node).toBeVisible();
    await node.click();

    // The node panel is the V2 one: its fields are named by their labels.
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
    await expect(page.getByLabel("Every how many seconds")).toBeVisible();

    // A choice is a REAL listbox — and it opens.
    const kind = page.getByRole("combobox", { name: "What starts it" });
    await expect(kind).toBeVisible();
    await kind.click();
    const listbox = page.getByRole("listbox");
    await expect(listbox).toBeVisible();
    // The switch belongs to a web call only.
    await listbox.getByRole("option", { name: "A web call" }).click();

    // A boolean is a REAL switch.
    await expect(page.getByRole("switch")).toBeVisible();
  });

  test("the copilot is a real dialog", async ({ page }) => {
    await openConsole(page, "#/workflows/e2e-workflow");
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
    await openConsole(page, "#/workflows/e2e-workflow");
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();

    // React Flow measures its container before a node becomes visible — so
    // this is a real browser assertion, not a DOM one.
    const node = page.locator(".react-flow__node").first();
    await expect(node).toBeVisible();
    // The TYPE of the node, and the one-line gist of its configuration.
    // (exact: the card also shows the node's own name — "trigger" — and
    // Playwright's text match is case-insensitive without it.)
    await expect(node.getByText("Start", { exact: true })).toBeVisible();
    await expect(node.getByText("Starts every hour")).toBeVisible();
    // The card wears a TONE — a meaning the theme can change — not a raw hue.
    await expect(node.locator("> div").first()).toHaveClass(/border-status-good/);
  });

  test("the palette adds a node to the canvas", async ({ page }) => {
    await openConsole(page, "#/workflows/e2e-workflow");
    await expect(page.getByText("1 step, 0 links")).toBeVisible();

    await page.getByRole("button", { name: "Add Tool node" }).click();

    // The graph grew, and the toolbar says so.
    await expect(page.getByText("2 steps, 0 links")).toBeVisible();
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
    // The new node is selected, so its form opens on the right.
    await expect(page.getByRole("button", { name: "Apply node config" })).toBeVisible();
  });

  test("the address carries the operator from the list to the canvas", async ({ page }) => {
    await openConsole(page);
    const list = page.getByRole("list", { name: "Workflows" });
    await list.getByRole("link", { name: "e2e-workflow" }).click();

    await expect(page).toHaveURL(/#workflows\/e2e-workflow/);
    await expect(page.locator(".react-flow__node").first()).toBeVisible();

    // Back to the list — and the list is there again.
    await page.getByRole("button", { name: "Back to list" }).click();
    await expect(page).toHaveURL(/#workflows$/);
    await expect(page.getByRole("list", { name: "Workflows" })).toBeVisible();
  });
});
