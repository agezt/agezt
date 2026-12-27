import { test, expect, type Page } from "@playwright/test";

// The V2 Talk surface — Chat, the docked peek and the Voice mode.
//
// WHY THIS SPEC EXISTS
//
// V2-3a is the first slice where the strangler moves a SURFACE. Three things
// have to hold in a real browser, not just in a unit test:
//
//   1. THE FOLD: the Chat row has a Chat and a Jarvis tab — and no Voice,
//      because Voice is a MODE of Chat now.
//   2. THE ADDRESS: `#voice` still resolves. It lands on Chat, in voice mode.
//      A fold that dropped the id would break every old bookmark.
//   3. THE DOCKED PEEK: the peek is a COLUMN. It must not be a modal, and it
//      must not cover the page the operator is reading.
//
// Run with `scripts/nav-audit.ps1` (boots a keyless demo daemon on :18799) or
// `make webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the
// other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

function consoleUrl(hash = "#/chat"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

async function openConsole(page: Page, hash = "#/chat") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
}

test.describe("Agezt Web UI — the V2 Talk surface", () => {
  test.setTimeout(5 * 60_000);

  test("folds Voice into Chat in the nav", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page, "#/runs");

    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: "Chat", exact: true }).first().click();

    // Chat is the row, Jarvis a tab of it.
    await nav.getByRole("button", { name: "Chat", exact: true }).last().click();
    await expect(page.getByRole("tab")).toHaveText(["Chat", "Jarvis"]);
    // Voice is a MODE, neither a row nor a tab.
    await expect(nav.getByRole("button", { name: "Voice", exact: true })).toHaveCount(0);
  });

  test("keeps #voice addressable — it lands on Chat", async ({ page }) => {
    await openConsole(page, "#/voice");
    // The view is Chat…
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "chat");
    // …and the mode is Voice. (In voice mode the composer gives way to the
    // voice cockpit: one capability, one surface, one entry point.)
    await expect(page.getByRole("radio", { name: "Voice mode" })).toHaveAttribute("aria-checked", "true");
  });

  test("switches the mode through the address", async ({ page }) => {
    await openConsole(page, "#/chat");
    await page.getByRole("radio", { name: "Voice mode" }).click();
    await page.waitForFunction(() => window.location.hash.includes("voice"), undefined, {
      timeout: 20_000,
    });
  });

  test("docks the chat peek beside the content, not over it", async ({ page }) => {
    await openConsole(page, "#/runs");
    await expect(page.getByTestId("chat-peek")).toHaveCount(0);

    await page.getByRole("button", { name: "Open a chat beside the page" }).click();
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

  test("sends a picture with a message, small enough, and a question after it", async ({ page }) => {
    const sent: { intent: string; images?: string[] }[] = [];
    await page.route("**/api/run", async (route) => {
      sent.push(route.request().postDataJSON());
      await route.fulfill({
        contentType: "text/event-stream",
        body: `data: {"kind":"task.completed","payload":{"answer":"A red square."}}\n\ndata: {"kind":"done","result":{"answer":"A red square."}}\n\n`,
      });
    });
    await openConsole(page);
    // A noisy picture of the size of a photo: it is megabytes as a PNG.
    const png = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 2400;
      c.height = 1800;
      const pen = c.getContext("2d")!;
      const data = pen.createImageData(c.width, c.height);
      for (let i = 0; i < data.data.length; i++) data.data[i] = (i * 2654435761) >>> 24;
      pen.putImageData(data, 0, 0);
      return c.toDataURL("image/png").split(",")[1];
    });
    await page.getByTestId("picture-input").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await expect(page.getByRole("img", { name: "Picture 1 to send" })).toBeVisible();
    await page.getByRole("button", { name: "Send", exact: true }).click();

    await expect(page.getByRole("img", { name: "Picture 1 you sent" })).toBeVisible();
    await expect(page.getByText("A red square.").first()).toBeVisible();
    expect(sent[0].intent).toBe("What is in this picture?");
    expect(sent[0].images).toHaveLength(1);
    expect(sent[0].images![0]).toMatch(/^data:image\/jpeg;base64,/);
    expect(sent[0].images![0].length).toBeLessThanOrEqual(240_000);

    // The conversation travels as text, so the next question brings the picture again.
    await page.getByRole("textbox", { name: "Message the agent" }).fill("And its colour?");
    await page.keyboard.press("Enter");
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].images).toEqual(sent[0].images);
  });
});
