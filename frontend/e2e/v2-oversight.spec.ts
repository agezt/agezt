import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

// The Overseer against the real daemon: four parts, a failed read, a call for help that arrives
// while the page is open, and an agent that is retired and brought back.
//
// WHAT THIS SPEC SEEDS, AND WHY
//
// `scripts/webui-e2e.sh` seeds a run, a schedule, a standing order and a
// workflow — and no agent and no call for help, because the other rows need
// neither. So this spec seeds its own through the console's own API, using the
// token the harness hands it in `AGEZT_WEBUI_URL`, and takes back what it made:
// a throwaway daemon home is left as it was found.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/overseer"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

/**
 * The console's origin and its bearer token — the credential the page itself
 * sends, taken from the one place the harness put it.
 */
function consoleAuth(): { origin: string; headers: Record<string, string> } {
  const base = new globalThis.URL(WEBUI_URL!);
  const token = base.searchParams.get("token") || "";
  return { origin: base.origin, headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

/** One console write, authenticated the way the browser authenticates. */
async function call(request: APIRequestContext, path: string, body: Record<string, unknown>) {
  const { origin, headers } = consoleAuth();
  return request.post(`${origin}${path}`, { headers, data: body });
}

/** Put a roster agent on the daemon. `enabled` is explicit: an omitted flag is not one. */
async function addAgent(request: APIRequestContext, slug: string) {
  const res = await call(request, "/api/agents/add", {
    profile: { slug, soul: "Seeded by the Web UI e2e suite.", enabled: true },
  });
  expect(res.ok(), `POST /api/agents/add ${slug} → ${res.status()} ${await res.text()}`).toBeTruthy();
}

/** Take a roster agent off the daemon again. Best effort — the home is throwaway. */
async function removeAgent(request: APIRequestContext, slug: string) {
  await call(request, "/api/agents/remove", { ref: slug }).catch(() => undefined);
}

async function openConsole(page: Page, hash = "#/overseer") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Overseer", level: 1 })).toBeVisible();
}

test.describe("Agezt Web UI: the Overseer", () => {
  test.setTimeout(5 * 60_000);

  test("shows its four parts", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openConsole(page);
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "overseer");
    for (const name of ["Asking for help", "Working now", "Just now", "Everybody"]) {
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    }
  });

  test("a read that failed is reported by its own section, and the others still answer", async ({ page }) => {
    const help = (url: URL) => url.pathname === "/api/board/help";
    await page.route(help, (route) => route.abort());
    await openConsole(page);

    // The section that broke says so, and says what silence would have meant.
    await expect(page.getByText("The calls for help could not be read")).toBeVisible();
    await expect(page.getByText("Nobody needs help.")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

    // The two reads that DID answer are still drawn. A page that blanked all
    // three would be reporting three failures when one happened.
    await expect(page.getByRole("heading", { name: "Working now", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Everybody", exact: true })).toBeVisible();

    // And the retry is real: the route comes back and the section recovers.
    await page.unroute(help);
    await page.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByText("The calls for help could not be read")).toHaveCount(0);
  });

  test("a call for help lands in Needs attention and in the live feed", async ({ page, request }) => {
    await openConsole(page);

    const text = "the overseer e2e needs a human";
    const res = await call(request, "/api/board/send", {
      from: "e2e-oversight",
      to: "*",
      text,
      help: true,
    });
    expect(res.ok(), `board/send → ${res.status()} ${await res.text()}`).toBeTruthy();
    const id = (await res.json()).sent.id as string;

    // "Needs attention" is a REFETCH the board.posted event triggered — the
    // 15s poll would not have arrived yet.
    const attention = page.getByRole("list", { name: "Asking for help" });
    await expect(attention.getByRole("listitem").filter({ hasText: text })).toBeVisible();

    // "Recent activity" is the event itself, printed by the shared rule.
    const feed = page.getByRole("list", { name: "Just now" });
    await expect(feed.getByRole("listitem").filter({ hasText: "Help requested by e2e-oversight" })).toBeVisible();

    // A help request stays open until something ANSWERS it (an ack does not
    // close it). The reply is another board.posted event, so the section
    // refetches on its own and the call leaves the table.
    const reply = await call(request, "/api/board/send", {
      from: "e2e-operator",
      reply_to: id,
      text: "answered by the e2e suite",
    });
    expect(reply.ok(), `board/send reply → ${reply.status()} ${await reply.text()}`).toBeTruthy();
    await expect(attention.getByRole("listitem").filter({ hasText: text })).toHaveCount(0);
  });

  test("a retirement round-trips through the graveyard, and reports what it paused", async ({ page, request }) => {
    const slug = `e2e-oversight-${Date.now().toString(36)}`;
    await addAgent(request, slug);
    try {
      await openConsole(page);

      const fleet = page.getByRole("list", { name: "Everybody" });
      const row = fleet.getByRole("listitem").filter({ hasText: slug });
      await expect(row).toBeVisible();
      await expect(row.getByRole("switch", { name: `Pause ${slug}` })).toBeVisible();

      await row.getByRole("button", { name: `Actions for ${slug}` }).click();
      await page.getByRole("menuitem", { name: "Retire" }).click();

      // The confirmation names the target and the blast radius before anything
      // durable changes.
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: `Retire ${slug}?` })).toBeVisible();
      await expect(dialog.getByText(`Agent ${slug}`)).toBeVisible();
      await expect(
        dialog.getByText("Stops new wakes and delegation, and pauses its standing orders and schedules."),
      ).toBeVisible();
      await expect(dialog.getByText(/identity and history are preserved/)).toBeVisible();

      await dialog.getByRole("button", { name: "Retire agent" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // The answer is the daemon's own numbers, not a bare "done".
      await expect(page.getByRole("status").filter({ hasText: `Retired ${slug}` })).toBeVisible();

      // It is in the graveyard now, and the bucket filter really filters.
      await expect(row.getByText("Retired", { exact: true })).toBeVisible();
      const chips = page.getByRole("group", { name: "Show agents" });
      await chips.getByRole("button", { name: /^Retired/ }).click();
      await expect(fleet.getByRole("listitem").filter({ hasText: slug })).toBeVisible();

      // Revive takes it out again — and out of the bucket it was just in.
      await fleet.getByRole("button", { name: `Bring ${slug} back` }).click();
      await expect(fleet.getByRole("listitem").filter({ hasText: slug })).toHaveCount(0);

      // …but a revival does NOT resume the agent. The daemon pauses an agent
      // when it retires it and leaves it paused, so the row comes back paused
      // and the report has to say so instead of claiming nothing is left.
      await chips.getByRole("button", { name: /^All/ }).click();
      await expect(row.getByText("Paused", { exact: true })).toBeVisible();
      const revived = page.getByRole("status").filter({ hasText: `${slug} is back` });
      await expect(revived).toBeVisible();
      await expect(revived).toContainText("The agent is paused");

      // The way back is one control away, and it is the same control the row
      // offers for any paused agent.
      const resume = row.getByRole("switch", { name: `Resume ${slug}` });
      await expect(resume).toBeVisible();
      await resume.click();
      await expect(row.getByText("Paused", { exact: true })).toHaveCount(0);
      await expect(row.getByRole("switch", { name: `Pause ${slug}` })).toBeVisible();
    } finally {
      await removeAgent(request, slug);
    }
  });

  test("the roster root is not offered a retirement, and the cell says why", async ({ page, request }) => {
    const { origin, headers } = consoleAuth();
    const list = await request.get(`${origin}/api/agents?limit=200`, { headers });
    expect(list.ok(), `GET /api/agents → ${list.status()}`).toBeTruthy();
    const profiles = (await list.json()).profiles as Array<{ slug?: string }> | null;
    const shipped = (profiles ?? []).some((p) => p.slug === "owner");
    // A bare demo daemon may ship no `owner` at all; the guard is about the
    // identity, so this test makes sure one exists either way.
    if (!shipped) await addAgent(request, "owner");

    try {
      await openConsole(page);

      const fleet = page.getByRole("list", { name: "Everybody" });
      const row = fleet.getByRole("listitem").filter({ has: page.locator('a[title="owner"]') });
      await expect(row).toHaveCount(1);

      // No control — and not a silent gap where the control would be.
      await row.getByRole("button", { name: /^Actions for/ }).click();
      const retire = page.getByRole("menuitem", { name: /^Retire/ });
      await expect(retire).toBeDisabled();
      await expect(retire).toContainText("The others report to it, so it stays.");
    } finally {
      if (!shipped) await removeAgent(request, "owner");
    }
  });
});

