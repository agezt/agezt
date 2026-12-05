import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

// The V2 Overseer row, and the legacy page it shares every rule with.
//
// WHY THIS SPEC EXISTS
//
// V2-3d-3 turns the supervisory dashboard into four scannable tables and moves
// every rule it draws into `lib/oversight.ts`. Five things have to hold against
// the REAL daemon, in a real browser — not in jsdom:
//
//   1. THE ROW MOUNTS under the V2 flag, with its four sections and its tiles.
//   2. A READ THAT FAILED IS REPORTED. The legacy page caught each rejection and
//      rendered an empty list, which is how a dead `/api/board/help` read as
//      "nobody needs help". The V2 row reads the three routes with `allSettled`
//      and each section reports its own failure — so this spec kills ONE route
//      and asserts the other two still answer.
//   3. THE LIVE STREAM IS THE FEED'S ONLY SOURCE, and the shared rule turns one
//      event into one sentence. A call for help raised while the page is open
//      has to appear in "Needs attention" (a refetch the event triggers) AND in
//      "Recent activity" (the event itself).
//   4. THE GUARDED RETIREMENT ROUND-TRIPS: the confirmation names the target and
//      the blast radius, the daemon's own numbers come back as a sentence, the
//      agent lands in the graveyard bucket, and Revive takes it out again —
//      PAUSED, because the daemon leaves a revived agent paused and a report
//      that said otherwise would be false.
//   5. THE TWO SHELLS ASK THE SAME QUESTION. A copy of the confirmation would be
//      a second implementation of the rule that builds it; the legacy page has
//      to open the SAME words — and declining them must change nothing.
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

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/overseer"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/overseer"): string {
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

async function openV2(page: Page, hash = "#/overseer") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Overseer", level: 1 })).toBeVisible();
}

async function openLegacy(page: Page, hash = "#/overseer") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Overseer", level: 2 })).toBeVisible();
}

test.describe("Agezt Web UI — the V2 Overseer row", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its four sections and its tiles", async ({ page }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "overseer");
    // `exact` matters: "Active runs" is both a tile label and a section heading,
    // and the tile is spelled in lower case.
    for (const name of ["Needs attention", "Active runs", "Agent fleet", "Recent activity"]) {
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    }

    // The four tiles. `.first()` is the tile, not a row badge that happens to
    // read the same word: the tile grid is drawn above every section.
    await expect(page.getByText("active runs", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("agents enabled / total", { exact: true })).toBeVisible();
    await expect(page.getByText("retired", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("open help requests", { exact: true })).toBeVisible();

    // The stream badge never claims a connection it was not told about.
    const badge = page.getByText(/^(live|offline)$/).first();
    await expect(badge).toBeVisible();
    expect(["live", "offline"]).toContain((await badge.textContent())?.trim());
  });

  test("a read that failed is reported by its own section, and the others still answer", async ({ page }) => {
    const help = (url: URL) => url.pathname === "/api/board/help";
    await page.route(help, (route) => route.abort());
    await openV2(page);

    // The section that broke says so, and says what silence would have meant.
    await expect(page.getByText("The open help requests could not be read")).toBeVisible();
    await expect(page.getByText(/an empty list here would mean nobody needs you/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

    // The two reads that DID answer are still drawn. A page that blanked all
    // three would be reporting three failures when one happened.
    await expect(page.getByRole("heading", { name: "Active runs", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Agent fleet", exact: true })).toBeVisible();

    // And the retry is real: the route comes back and the section recovers.
    await page.unroute(help);
    await page.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByText("The open help requests could not be read")).toHaveCount(0);
  });

  test("a call for help lands in Needs attention and in the live feed", async ({ page, request }) => {
    await openV2(page);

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
    const attention = page.getByRole("table", { name: "The calls for help no agent has answered" });
    await expect(attention.getByRole("row").filter({ hasText: text })).toBeVisible();

    // "Recent activity" is the event itself, printed by the shared rule.
    const feed = page.getByRole("table", {
      name: "The most recent supervisory events the live stream delivered",
    });
    await expect(feed.getByRole("row").filter({ hasText: "Help requested by e2e-oversight" })).toBeVisible();

    // A help request stays open until something ANSWERS it (an ack does not
    // close it). The reply is another board.posted event, so the section
    // refetches on its own and the call leaves the table.
    const reply = await call(request, "/api/board/send", {
      from: "e2e-operator",
      reply_to: id,
      text: "answered by the e2e suite",
    });
    expect(reply.ok(), `board/send reply → ${reply.status()} ${await reply.text()}`).toBeTruthy();
    await expect(attention.getByRole("row").filter({ hasText: text })).toHaveCount(0);
  });

  test("a retirement round-trips through the graveyard, and reports what it paused", async ({ page, request }) => {
    const slug = `e2e-oversight-${Date.now().toString(36)}`;
    await addAgent(request, slug);
    try {
      await openV2(page);

      const fleet = page.getByRole("table", {
        name: "The agents on the roster, with the quick actions this console offers",
      });
      const row = fleet.getByRole("row").filter({ hasText: slug });
      await expect(row).toBeVisible();
      await expect(row.getByRole("switch", { name: `Pause ${slug}` })).toBeVisible();

      await row.getByRole("button", { name: `Retire ${slug}` }).click();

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
      await expect(row.getByText("retired", { exact: true })).toBeVisible();
      const chips = page.getByRole("group", { name: "Filter the fleet by state" });
      await chips.getByRole("button", { name: /^Retired/ }).click();
      await expect(fleet.getByRole("row").filter({ hasText: slug })).toBeVisible();

      // Revive takes it out again — and out of the bucket it was just in.
      await fleet.getByRole("button", { name: `Revive ${slug}` }).click();
      await expect(fleet.getByRole("row").filter({ hasText: slug })).toHaveCount(0);

      // …but a revival does NOT resume the agent. The daemon pauses an agent
      // when it retires it and leaves it paused, so the row comes back paused
      // and the report has to say so instead of claiming nothing is left.
      await chips.getByRole("button", { name: /^All/ }).click();
      await expect(row.getByText("paused", { exact: true })).toBeVisible();
      const revived = page.getByRole("status").filter({ hasText: `Revived ${slug}` });
      await expect(revived).toBeVisible();
      await expect(revived).toContainText("the agent is paused");

      // The way back is one control away, and it is the same control the row
      // offers for any paused agent.
      const resume = row.getByRole("switch", { name: `Resume ${slug}` });
      await expect(resume).toBeVisible();
      await resume.click();
      await expect(row.getByText("enabled", { exact: true })).toBeVisible();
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
      await openV2(page);

      const fleet = page.getByRole("table", {
        name: "The agents on the roster, with the quick actions this console offers",
      });
      const row = fleet.getByRole("row").filter({ has: page.getByText("owner", { exact: true }) });
      await expect(row).toHaveCount(1);

      // No control — and not a silent gap where the control would be.
      await expect(row.getByRole("button", { name: "Retire owner" })).toHaveCount(0);
      const reason = row.getByText("the roster root");
      await expect(reason).toBeVisible();
      await expect(reason).toHaveAttribute("title", /report to/);
    } finally {
      if (!shipped) await removeAgent(request, "owner");
    }
  });
});

test.describe("Agezt Web UI — the legacy console asks the same question", () => {
  test.setTimeout(5 * 60_000);

  test("the legacy page keeps its folds and opens the same confirmation", async ({ page, request }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    const slug = `e2e-oversight-legacy-${Date.now().toString(36)}`;
    await addAgent(request, slug);
    try {
      await openLegacy(page);

      // The legacy page is still its own surface: its own tiles, and a fleet
      // that stays behind a fold until it is asked for.
      await expect(page.getByText("Agents (enabled / total)")).toBeVisible();
      await page.getByRole("button", { name: /Agent fleet & quick actions/ }).click();

      const row = page.getByRole("listitem").filter({ hasText: slug });
      await expect(row).toBeVisible();
      await row.getByRole("button", { name: "Retire agent" }).click();

      // …but the words are the SAME object the V2 row sends, which is the point:
      // one rule, two surfaces, no second copy to drift.
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: `Retire ${slug}?` })).toBeVisible();
      await expect(dialog.getByText(`Agent ${slug}`)).toBeVisible();
      await expect(
        dialog.getByText("Stops new wakes and delegation, and pauses its standing orders and schedules."),
      ).toBeVisible();
      await expect(dialog.getByText(/identity and history are preserved/)).toBeVisible();

      // Declining changes nothing.
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(row.getByText("enabled", { exact: true })).toBeVisible();
    } finally {
      await removeAgent(request, slug);
    }
  });
});
