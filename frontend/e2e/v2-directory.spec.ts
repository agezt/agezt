import { test, expect, type Page } from "@playwright/test";

// The V2 Directory row, and the legacy card it shares its rules with.
//
// WHY THIS SPEC EXISTS
//
// V2-3e-5 turns "what force do I have?" into a census in tiles and ONE table of
// every agent and automation, with the entity's own details under its row. Five
// things have to hold against a real browser, in a real page — not in jsdom:
//
//   1. THE ROW MOUNTS under the V2 flag, and the numbers it leads with are the
//      ones the operator came for: how much exists, how much is roster, how much
//      is running now, how much is armed to fire on its own, how much needs
//      repair and how much is retired.
//   2. THE CENSUS DOES NOT LIE. A catalogue read that failed is NAMED — the
//      legacy page assigned only the fulfilled reads, so a daemon that could not
//      answer /api/workflows drew a fleet with no workflows in it, which is
//      indistinguishable from a fleet that has none.
//   3. A FAILED ROSTER READ IS AN ERROR, not an empty census: `useAgentsPager`
//      returns an `error` and the legacy page never destructured it.
//   4. EVERY WINDOW THAT TRUNCATES SAYS WHAT IT HID — a row draws three triggers
//      and names the rest.
//   5. THE RULES ARE ONE COPY. The legacy card and this row print the same words
//      for the same archetype and the same resting state, because both read
//      `lib/fleet.ts`.
//
// WHAT THIS SPEC SEEDS, AND WHY
//
// `scripts/webui-e2e.sh` seeds a run, a schedule, a standing order and a
// workflow, and a bare demo daemon's roster is whatever the shipped guardians
// are — not a fixture this spec can count. So the six reads are answered by
// `page.route`, chosen for the RULE rather than for realism: one running
// identity with a cron standing order bound to it, one shipped guardian, one
// retired identity, one webhook workflow and a running Pulse.
//
// The last test deliberately routes NOTHING: it reads the real daemon's own
// answers and proves the row mounts against whatever that daemon says.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/agents"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/agents"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

const PROFILES = {
  profiles: [
    {
      slug: "researcher",
      name: "Researcher",
      model: "gpt-5",
      enabled: true,
      kind: "custom",
      description: "reads things and reports back",
      soul: "You are the researcher.",
      workdir: "/work/research",
    },
    { slug: "guardian-health", name: "Guardian · Health", enabled: true, system: true, kind: "system" },
    { slug: "ghost", name: "Ghost", enabled: true, retired: true, kind: "custom" },
  ],
  next_cursor: "",
};

const ORDERS = {
  orders: [
    {
      id: "so-1",
      name: "Morning digest",
      enabled: true,
      agent: "researcher",
      plan: "summarize what changed",
      triggers: [
        { type: "cron", schedule: "0 9 * * *" },
        { type: "event", subject: "task.failed" },
      ],
    },
  ],
};

const SCHEDULES = {
  schedules: [
    { id: "sc-1", target: "workflow", workflow: "triage", enabled: true, cadence: "every 1h", mode: "interval" },
  ],
};

const WORKFLOWS = {
  workflows: [{ id: "wf-1", name: "triage", description: "triage a bug", enabled: true, trigger_kind: "webhook" }],
};

const RUNS = { runs: [{ correlation_id: "r1", status: "running", agent: "researcher", started_unix_ms: 1_700_000_000_000 }] };

const PULSE = { running: true, cadence_ms: 60_000 };

const TABLE = "Every agent and automation in the fleet, with how each one gets triggered";

/** Every write the page performed, in order. */
const posted: Array<{ path: string; body: unknown }> = [];

function json(body: unknown) {
  return { status: 200, contentType: "application/json", body: JSON.stringify(body) };
}

async function seed(page: Page): Promise<void> {
  posted.length = 0;
  await page.route((url) => url.pathname === "/api/agents", (route) => route.fulfill(json(PROFILES)));
  await page.route((url) => url.pathname === "/api/runs", (route) => route.fulfill(json(RUNS)));
  await page.route((url) => url.pathname === "/api/standing", (route) => route.fulfill(json(ORDERS)));
  await page.route((url) => url.pathname === "/api/schedules", (route) => route.fulfill(json(SCHEDULES)));
  await page.route((url) => url.pathname === "/api/workflows", (route) => route.fulfill(json(WORKFLOWS)));
  await page.route((url) => url.pathname === "/api/pulse", (route) => route.fulfill(json(PULSE)));
  await page.route(
    (url) => url.pathname === "/api/agents/wake" || url.pathname === "/api/agents/enable",
    (route) => {
      posted.push({
        path: new globalThis.URL(route.request().url()).pathname,
        body: route.request().postData(),
      });
      return route.fulfill(json({}));
    },
  );
}

async function openV2(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
}

async function openLegacy(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Agents", level: 2 })).toBeVisible();
}

test.beforeEach(() => {
  expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
});

test.describe("Agezt Web UI — the V2 Directory row", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its census, its table and an entity's own details", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "agents");

    // The census is drawn ABOVE the table. The tiles are found by their tooltip,
    // which is unique per measurement — a bare "3" would match a row's cells too.
    // 3 roster + 1 standing + 1 schedule + 1 workflow + the 3 system engines.
    await expect(page.locator('[title="Every entity in the census"]')).toContainText("9");
    await expect(
      page.locator('[title="Persistent identities — woken by delegation, a standing order or a schedule"]'),
    ).toContainText("3");
    await expect(page.locator('[title="Entities with a run in flight right now"]')).toContainText("3");
    await expect(
      page.locator('[title="Enabled, with an automatic trigger — they fire on their own"]'),
    ).toContainText("5");
    await expect(
      page.locator('[title="Roster identities whose daemon status asks for repair"]'),
    ).toContainText("0");
    await expect(page.locator('[title="Retired identities — inspectable, asleep"]')).toContainText("1");

    const table = page.getByRole("table", { name: TABLE });
    // Every entity is a row: the census total and the row count are one number.
    await expect(table.getByRole("row")).toHaveCount(10);

    const researcher = table.getByRole("row").filter({ hasText: "Researcher" });
    await expect(researcher).toHaveCount(1);
    await expect(researcher.getByText("Roster agent")).toBeVisible();
    await expect(researcher.getByText("running", { exact: true })).toBeVisible();
    await expect(researcher.getByText("gpt-5")).toBeVisible();
    // Two triggers, both drawn: the row's window is three.
    await expect(researcher.getByText("cron · 0 9 * * *")).toBeVisible();
    await expect(researcher.getByText("event · on task.failed")).toBeVisible();

    await researcher.getByRole("button", { name: "Researcher" }).click();
    await expect(page.getByText("How does this run?")).toBeVisible();
    await expect(page.getByText("You are the researcher.")).toBeVisible();
    await expect(page.getByText("/work/research")).toBeVisible();
    // A retired identity has nothing to wake; a live one does.
    await expect(
      table.getByRole("row").filter({ hasText: "Ghost" }).getByRole("button", { name: "Wake", exact: true }),
    ).toHaveCount(0);
    await expect(
      table.getByRole("row").filter({ hasText: "Researcher" }).getByRole("button", { name: "Wake", exact: true }).first(),
    ).toBeVisible();
  });

  test("names a catalogue read that failed instead of dropping it from the census", async ({ page }) => {
    await seed(page);
    await page.route(
      (url) => url.pathname === "/api/workflows",
      (route) =>
        route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "workflows unavailable" }) }),
    );
    await openV2(page);

    // Exactly ONE report — a page that blanked everything would be reporting a
    // failure the other reads did not have.
    await expect(page.getByText(/workflows unavailable/)).toHaveCount(1);
    await expect(page.getByText("The census is incomplete")).toBeVisible();
    await expect(page.getByText("1 read failed")).toBeVisible();
    // The rest of the census is still the daemon's own answer. `exact` matters:
    // the schedule row is named "Run workflow triage", and a substring match
    // would find the workflow in the schedule that survived the failed read.
    await expect(page.getByRole("button", { name: "Morning digest" })).toBeVisible();
    await expect(page.getByRole("button", { name: "triage", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Run workflow triage" })).toBeVisible();
    // And the total is the census that WAS read, not one that quietly lost a kind.
    await expect(page.locator('[title="Every entity in the census"]')).toContainText("8");
  });

  test("reports a failed roster read instead of drawing an empty census", async ({ page }) => {
    await seed(page);
    await page.route(
      (url) => url.pathname === "/api/agents",
      (route) =>
        route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "agents endpoint down" }) }),
    );
    await openV2(page);

    await expect(page.getByText("The roster could not be read")).toBeVisible();
    await expect(page.getByText(/agents endpoint down/)).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });

  test("counts every filter bucket, and a bucket filters the table", async ({ page }) => {
    await seed(page);
    await openV2(page);

    // The chip's accessible name is its label and its count. A real browser puts
    // a space between the two text runs, so the name is matched by shape rather
    // than by an exact string.
    const chips = page.getByRole("group", { name: "Filter the fleet" });
    await expect(chips.getByRole("button", { name: /^All\s*9$/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Guardians\s*1$/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Direct\s*2$/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Inactive\s*1$/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Running\s*3$/ })).toBeVisible();

    const table = page.getByRole("table", { name: TABLE });
    await chips.getByRole("button", { name: /^Running\s*3$/ }).click();
    await expect(table.getByRole("row")).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Morning digest" })).toHaveCount(0);

    await chips.getByRole("button", { name: /^All\s*9$/ }).click();
    await expect(table.getByRole("row")).toHaveCount(10);
  });

  test("wakes an identity through the daemon", async ({ page }) => {
    await seed(page);
    await openV2(page);

    const table = page.getByRole("table", { name: TABLE });
    await table.getByRole("row").filter({ hasText: "Researcher" }).getByRole("button", { name: "Wake" }).click();

    await expect.poll(() => posted.map((p) => p.path)).toEqual(["/api/agents/wake"]);
    expect(posted[0].body).toBe(JSON.stringify({ ref: "researcher", reason: "manual operator wake" }));
  });

  test("reads the real daemon's own answers, with no route in the way", async ({ page }) => {
    // Nothing is routed here: whatever this daemon knows about, the row says it
    // in the daemon's own words rather than drawing an empty census.
    await openV2(page);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await expect(page.getByText("The census is incomplete")).toHaveCount(0);
    await expect(page.getByRole("table", { name: TABLE })).toBeVisible();
  });
});

test.describe("Agezt Web UI — the legacy console reads the same rules", () => {
  test.setTimeout(5 * 60_000);

  test("the legacy card prints the same words the V2 row prints", async ({ page }) => {
    await seed(page);
    await openLegacy(page);

    // The legacy page is still its own surface — a wall of cards — but the
    // archetype word and the resting-state word come from `lib/fleet.ts` now, so
    // the two shells cannot drift apart.
    const card = page.getByRole("button", { name: /Researcher[\s\S]*researcher/ });
    await expect(card).toBeVisible();
    await expect(card.getByText("Roster agent")).toBeVisible();
    await expect(card.getByText("running", { exact: true })).toBeVisible();
  });
});
