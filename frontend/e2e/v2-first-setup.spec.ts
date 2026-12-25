import { test, expect, type Page } from "@playwright/test";

// First-run setup covers the whole window, and what it opens has to be drawn above it.
// A unit test cannot see that: jsdom has no layers. The provider's answers are mocked, so
// nothing leaves this computer.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

async function openProviderStep(page: Page) {
  await page.route("**/api/provider/oauth/status", (r) => r.fulfill({ json: { connected: false, status: "pending" } }));
  await page.route("**/api/provider/oauth/start", (r) =>
    r.fulfill({ json: { authorize_url: "https://chatgpt.invalid/authorize", state: "e2e" } }),
  );
  await page.route("**/api/provider/oauth/import", (r) => r.fulfill({ json: { connected: false } }));
  // As when the browser blocks the new tab.
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.goto(WEBUI_URL!, { waitUntil: "domcontentloaded" });
  const setup = page.getByRole("region", { name: "First setup" });
  await setup.getByRole("button", { name: "Get started" }).click();
  await setup.getByRole("button", { name: "Keep the current one" }).click();
  return setup;
}

for (const [name, size] of [
  ["desktop", { width: 1280, height: 720 }],
  ["phone", { width: 390, height: 700 }],
] as const) {
  test(`first setup: the ChatGPT question and its messages are above the setup screen (${name})`, async ({ page }) => {
    await page.setViewportSize(size);
    const setup = await openProviderStep(page);

    // A message about something that failed.
    await setup.getByRole("button", { name: "Import from Codex CLI" }).click();
    const message = page.getByText("no Codex CLI login found");
    await expect(message).toBeVisible();
    // Playwright presses only what is really on top at that point.
    await message.click({ trial: true });

    await setup.getByRole("button", { name: "Sign in with ChatGPT" }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in with ChatGPT?" });
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog).toBeHidden();

    // The page can be opened by hand when the browser did not open it.
    const link = setup.getByRole("link", { name: "Open the sign-in page" });
    await expect(link).toHaveAttribute("href", "https://chatgpt.invalid/authorize");
    await expect(link).toBeInViewport();
    await expect(setup.getByRole("button", { name: "Cancel ChatGPT sign-in" })).toBeInViewport({ ratio: 1 });
  });
}
