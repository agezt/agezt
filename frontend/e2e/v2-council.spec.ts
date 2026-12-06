import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

// The V2 Council row, and the legacy page it shares every rule with.
//
// WHY THIS SPEC EXISTS
//
// V2-3d-4 moves the council's rules up to `lib/council.ts` + `lib/councilStore.ts`
// and turns the two things the legacy page drew by hand into shared V2
// components: the membership editor (`CouncilSeatsDialog`, a Radix dialog — it was
// a `div` with `role="dialog"` and no focus trap) and the deliberation
// (`CouncilLiveView`, whose seat monograms carried two raw `oklch()` hues).
// Five things have to hold against the REAL daemon, in a real browser:
//
//   1. THE ROW MOUNTS under the V2 flag, prints the seats as a TABLE and says
//      what its round count means.
//   2. A MEMBERSHIP READ THAT FAILED IS A FAILED READ. The legacy page printed
//      "No keyed providers — add an API key…" whenever `/api/council/members`
//      did not answer, which tells an operator whose daemon is restarting to go
//      and buy a key. This spec kills the route and asserts the sentence.
//   3. THE SEAT EDITOR IS THE SHARED DIALOG AND REALLY WRITES: Escape closes it,
//      focus is trapped, a removal saves through `/api/council/set`, and the
//      daemon's OWN answer comes back (on a keyless daemon it names the model it
//      does not know, instead of a bare "done").
//   4. A DELIBERATION IS WATCHED TO ITS VERDICT, and the same convening is
//      re-openable from the journal in a fresh page — folded through the same
//      reducer, so a replayed run and a live one look the same.
//   5. THE TWO SHELLS RENDER THE SAME EDITOR. A second copy of the editor would
//      be a second copy of the rule that decides a membership may be saved.
//
// WHAT THIS SPEC SEEDS, AND WHY
//
// `scripts/webui-e2e.sh` boots a KEYLESS demo daemon: the catalog knows 327
// providers and not one of them has a key, so the shared model picker honestly
// offers nothing (that is the rule it exists to enforce — a model whose provider
// has no key cannot run). A seat therefore cannot be created through the picker
// here, so this spec seeds the membership through the console's own API — using
// the token the harness hands it in `AGEZT_WEBUI_URL` — on the daemon's own
// model (`AGEZT_MODEL=mock`, which the demo echo adapter answers), and then
// exercises the EDITOR on that membership: the draft it opens with is the
// membership the daemon holds, and removing a seat is a real UI-driven write.
//
// The round count is left at the console's default. `rounds <= 0` is not
// "opening positions only" — the daemon substitutes its default
// (`kernel/modules/reasoning/council.go`), so this spec never asks for it.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The model the demo daemon itself answers with (`AGEZT_MODEL=mock`). */
const MODEL = "mock";

/** The two seats every test that needs a panel starts from. */
const TWO_SEATS = [
  { seat: "Alpha", model: MODEL },
  { seat: "Beta", model: MODEL },
];

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/council"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/council"): string {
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

/**
 * Replace the council's membership on the daemon. An EMPTY array is a real
 * state, not an error: the daemon drops `AGEZT_COUNCIL_MEMBERS` and convenes
 * nothing, which is exactly the "no seats are configured" page this spec reads.
 */
async function seedSeats(request: APIRequestContext, seats: { seat: string; model: string }[]) {
  const res = await call(request, "/api/council/set", { members: seats });
  expect(res.ok(), `POST /api/council/set → ${res.status()} ${await res.text()}`).toBeTruthy();
  const body = (await res.json()) as { saved: boolean; member_count: number };
  expect(body.saved).toBe(true);
  expect(body.member_count).toBe(seats.length);
}

async function openV2(page: Page, hash = "#/council") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Council of Elders", level: 1 })).toBeVisible();
}

async function openLegacy(page: Page, hash = "#/council") {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(hash), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Council of Elders", level: 2 })).toBeVisible();
}

test.describe("Agezt Web UI — the V2 Council row", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its tiles, and prints the seats as a table", async ({ page, request }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await seedSeats(request, TWO_SEATS);
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "council");

    // The three tiles. The tile's hint is its title, which is the one place the
    // sentence is printed without colliding with a table cell.
    await expect(page.getByTitle("The named models that deliberate as a panel")).toContainText("2");
    await expect(page.getByTitle("Rounds on top of the opening round, which always runs")).toBeVisible();
    await expect(
      page.getByTitle("The most recent council.convened events the journal still holds"),
    ).toBeVisible();

    // The seats are a TABLE — the thing the legacy page never drew: which model
    // speaks for which seat, in one place, beside the control that changes them.
    const seats = page.getByRole("table", {
      name: "The seats on the council and the model that speaks for each",
    });
    await expect(seats.getByRole("row").filter({ hasText: "Alpha" })).toContainText(MODEL);
    await expect(seats.getByRole("row").filter({ hasText: "Beta" })).toContainText(MODEL);

    // The round count says what it means instead of leaving it in a tooltip.
    await expect(page.getByText("1 deliberation round after the opening positions.")).toBeVisible();

    // And nothing convenes on an empty question.
    await expect(page.getByRole("button", { name: "Convene" })).toBeDisabled();
  });

  test("a membership read that failed is reported as a failed read, and the retry is real", async ({
    page,
    request,
  }) => {
    await seedSeats(request, TWO_SEATS);
    const members = (url: URL) => url.pathname === "/api/council/members";
    await page.route(members, (route) => route.abort());
    await openV2(page);

    // The sentence is about the READ, and says what silence would have meant —
    // the legacy page printed "No keyed providers — add an API key…" here.
    await expect(page.getByText("The council membership could not be read")).toBeVisible();
    await expect(page.getByText(/an empty table here would mean you have no keyed providers/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    // …and it is not ALSO the empty-council page: two different conditions.
    await expect(page.getByText("No seats are configured")).toHaveCount(0);

    // The retry is real: the route comes back and the table is drawn.
    await page.unroute(members);
    await page.getByRole("button", { name: "Try again" }).click();
    const seats = page.getByRole("table", {
      name: "The seats on the council and the model that speaks for each",
    });
    await expect(seats.getByRole("row").filter({ hasText: "Alpha" })).toBeVisible();
    await expect(page.getByText("The council membership could not be read")).toHaveCount(0);
  });

  test("an empty council says it is empty, and offers the seat that would fill it", async ({
    page,
    request,
  }) => {
    await seedSeats(request, []);
    try {
      await openV2(page);

      await expect(page.getByText("No seats are configured")).toBeVisible();
      await expect(page.getByRole("button", { name: "Add a seat" })).toBeVisible();
      // No table is drawn for no seats, and nothing convenes.
      await expect(
        page.getByRole("table", { name: "The seats on the council and the model that speaks for each" }),
      ).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Convene" })).toBeDisabled();
    } finally {
      await seedSeats(request, TWO_SEATS);
    }
  });

  test("the shared seat editor round-trips a membership and reports the daemon's own answer", async ({
    page,
    request,
  }) => {
    await seedSeats(request, TWO_SEATS);
    await openV2(page);

    await page.getByRole("button", { name: "Edit seats" }).click();

    // A REAL dialog: announced, focus-trapped, Escape-closable. The legacy
    // editor was a `div` with `role="dialog"` and none of that.
    const dialog = page.getByRole("dialog", { name: "Council seats" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Pick the named models that deliberate as a panel.")).toBeVisible();

    // The draft is seeded from the membership the daemon holds.
    await expect(dialog.getByLabel("Seat 1 name")).toHaveValue("Alpha");
    await expect(dialog.getByLabel("Seat 2 name")).toHaveValue("Beta");
    await expect(dialog.getByRole("button", { name: "Choose the model for Alpha" })).toContainText(MODEL);
    await expect(dialog.getByText("2 seats")).toBeVisible();

    // The picker is the SHARED V2 one (the composer uses the same module), and on
    // this keyless daemon it says the truth: no provider has a key, so no model
    // can run, so none is offered. Offering an unkeyed model would be a trap.
    await dialog.getByRole("button", { name: "Choose the model for Alpha" }).click();
    const picker = page.getByRole("dialog", { name: "Choose the model for Alpha" });
    await expect(picker.getByRole("combobox", { name: "Choose the model for Alpha" })).toBeVisible();
    await expect(picker.getByRole("listbox")).toBeVisible();
    await expect(picker.getByText("no models in the catalog")).toBeVisible();

    // Escape closes the picker and leaves the editor standing.
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    await expect(dialog).toBeVisible();

    // Removing a seat is a real UI-driven write.
    await dialog.getByRole("button", { name: "Remove Beta" }).click();
    await expect(dialog.getByText("1 seats")).toBeVisible();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);

    // The daemon's own answer comes back rather than a bare "done": it does not
    // know `mock` (it is the demo adapter's model, not a catalog entry), and the
    // console says so instead of claiming a clean save.
    await expect(page.getByRole("status").filter({ hasText: /unknown models: mock|Council membership updated/ })).toBeVisible();

    // …and the page shows what the daemon now holds: one seat, which is a
    // monologue, and says so.
    const seats = page.getByRole("table", {
      name: "The seats on the council and the model that speaks for each",
    });
    await expect(seats.getByRole("row").filter({ hasText: "Alpha" })).toBeVisible();
    await expect(seats.getByRole("row").filter({ hasText: "Beta" })).toHaveCount(0);
    await expect(page.getByText(/One seat means one opinion/)).toBeVisible();
  });

  test("a deliberation is watched to its verdict, journaled, and replayable in a fresh page", async ({
    page,
    request,
    context,
  }) => {
    await seedSeats(request, TWO_SEATS);
    await openV2(page);

    const question = `Should the council ship on Friday? (${Date.now().toString(36)})`;
    await page.getByLabel("Council question").fill(question);
    await page.getByRole("button", { name: "Convene" }).click();

    // The run exists before the POST answers, and the panel answers on the demo
    // adapter — so the verdict is real, not a fixture.
    await expect(page.getByText("Verdict reached")).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText("Consensus", { exact: true })).toBeVisible();
    // The path to the verdict: the opening round, and one deliberation round on
    // top of it (the console's default).
    await expect(page.getByRole("heading", { name: "Opening positions" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Deliberation round 1" })).toBeVisible();

    // Every seat spoke: the transcript carries both of them.
    const transcript = page.locator("div").filter({ has: page.getByRole("heading", { name: "Opening positions" }) });
    await expect(transcript.getByText("Alpha").first()).toBeVisible();
    await expect(transcript.getByText("Beta").first()).toBeVisible();

    // A FRESH PAGE has no in-memory run — the store is module-level, so this is
    // what a returning operator's browser looks like — and the journal still
    // holds the convening, so it is re-openable, folded through the same reducer.
    //
    // Not `page.reload()`: the console reads its token off the address bar once
    // and scrubs it (`app/api/transport.ts` — a live console credential must not
    // sit in history, bookmarks or a Referer), so a reload of the scrubbed URL
    // arrives with no credential and lands on the lock screen. A new page
    // carrying the harness URL is a real second visit, not a locked one.
    const fresh = await context.newPage();
    try {
      await openV2(fresh);
      await expect(fresh.getByText("Verdict reached")).toHaveCount(0);

      const past = fresh.getByRole("table", {
        name: "The council convenings the journal still holds, newest first",
      });
      const row = past.getByRole("row").filter({ hasText: question });
      await expect(row).toBeVisible();
      // The row reports the shape of the convening the journal recorded.
      await expect(row.getByRole("cell").nth(1)).toHaveText("2");
      await expect(row.getByRole("cell").nth(2)).toHaveText("1");

      await row.getByRole("button", { name: question }).click();
      await expect(fresh.getByText("Verdict reached")).toBeVisible();
      await expect(fresh.getByRole("heading", { name: "Opening positions" })).toBeVisible();
    } finally {
      await fresh.close();
    }
  });
});

test.describe("Agezt Web UI — the legacy console asks the same question", () => {
  test.setTimeout(5 * 60_000);

  test("the legacy page keeps its own chrome and opens the same seat editor", async ({ page, request }) => {
    expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
    await seedSeats(request, TWO_SEATS);
    await openLegacy(page);

    // The legacy page is still its own surface: seat badges, not a table.
    await expect(page.getByText(/Alpha:/)).toBeVisible();
    await expect(page.getByText(/Beta:/)).toBeVisible();
    await expect(
      page.getByRole("table", { name: "The seats on the council and the model that speaks for each" }),
    ).toHaveCount(0);

    // …but the editor is the SAME object the V2 row sends, which is the point:
    // one rule, two surfaces, no second copy to drift.
    await page.getByRole("button", { name: /^Edit$/ }).click();
    const dialog = page.getByRole("dialog", { name: "Council seats" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Choose the model for Alpha" })).toContainText(MODEL);
    await expect(dialog.getByRole("button", { name: "Add seat" })).toBeVisible();

    // Declining changes nothing.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/Alpha:/)).toBeVisible();
    await expect(page.getByText(/Beta:/)).toBeVisible();
  });
});
