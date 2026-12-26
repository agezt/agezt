import { test, expect, type Page } from "@playwright/test";

// The Autonomy page: what happened by itself, and the heartbeat with its dialogs. The harness
// made a standing order, which is such an event, so the list has a row.
//
// Runs with `scripts/webui-e2e.sh` (or `make webui-e2e`), which starts a keyless demo daemon
// and sets `AGEZT_WEBUI_URL`.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/autonomy"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/autonomy") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Autonomy row", () => {
  test.setTimeout(5 * 60_000);

  test("lists what happened by itself", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "autonomy");
    const list = page.getByRole("list", { name: "What it did" });
    await expect(list).toBeVisible();
    await expect(list.getByText(/e2e standing/).first()).toBeVisible();
  });

  test("counts the categories on the filter chips", async ({ page }) => {
    await openConsole(page);

    const chips = page.getByRole("group", {
      name: "Filter by kind",
    });
    await expect(chips).toBeVisible();
    await expect(chips.getByRole("button", { name: /^All/ })).toContainText(/All\s*[1-9]\d*/);
    await expect(chips.getByRole("button", { name: /^Standing orders/ })).toBeVisible();
  });

  test("shows the pulse console with a real radio group for the dial", async ({ page }) => {
    await openConsole(page);

    await expect(page.getByRole("heading", { name: "Heartbeat" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Look now" })).toBeVisible();
    // The dial is a radio group, not a row of pressed buttons.
    const dial = page.getByRole("radiogroup", { name: "What it tells you" });
    await expect(dial).toBeVisible();
    await expect(dial.getByRole("radio", { name: "What matters" })).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "How often it looks around" })).toBeVisible();
  });
});

test.describe("Agezt Web UI — the page of a repair", () => {
  test.setTimeout(5 * 60_000);

  test("opens from the list, says what happened, and the repair left the agent as it was", async ({ page, request }) => {
    const base = new globalThis.URL(WEBUI_URL!);
    const headers = { Authorization: `Bearer ${base.searchParams.get("token")}` };
    const guardian = async () => {
      const { profiles } = await (await request.get(`${base.origin}/api/agents`, { headers })).json();
      return profiles.find((p: { slug: string }) => p.slug === "guardian-health");
    };
    const before = await guardian();
    // The demo model repeats what it is asked, example included.
    const asked = await request.post(`${base.origin}/api/agents/repair`, {
      headers,
      data: { ref: "guardian-health", reason: "e2e asked for it", incident_id: "e2e-repair", root_incident_id: "e2e-repair" },
    });
    expect(asked.ok()).toBeTruthy();

    await openConsole(page);
    await page.getByRole("button", { name: /^How the repairs went/ }).click();
    await page.getByRole("list", { name: "Repairs" }).getByRole("button", { name: `Open the repair of ${before.name}` }).click();
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "incident");
    await expect(page.getByRole("heading", { name: `Repair of ${before.name}` })).toBeVisible();
    const steps = page.getByRole("list", { name: "What happened" });
    await expect(steps.getByText("e2e asked for it").first()).toBeVisible();
    await expect(steps.getByText(`The repair of ${before.name} that you asked for is done`)).toBeVisible({ timeout: 30_000 });

    const after = await guardian();
    expect({ soul: after.soul, model: after.model, task_type: after.task_type }).toEqual({
      soul: before.soul,
      model: before.model,
      task_type: before.task_type,
    });
  });
});

test.describe("Agezt Web UI — the V2 pulse console forms", () => {
  test.setTimeout(5 * 60_000);

  test("opens the disk watch in a real dialog", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);

    await page.getByRole("button", { name: "Watch a disk" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Watch a disk" })).toBeVisible();
    // Every input is a Field: a real label points at the control.
    await expect(dialog.getByLabel("Disk or folder")).toBeVisible();
    await expect(dialog.getByLabel("Warn when less than this is free, in percent")).toBeVisible();
    // Close it again, so the next assertion is not behind an overlay.
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

});
