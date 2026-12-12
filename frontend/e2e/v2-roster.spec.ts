import { test, expect, type Page } from "@playwright/test";

// The V2 Roster row, the form it opens, the two confirmations it shares with the
// legacy page, and the rules underneath them.
//
// WHY THIS SPEC EXISTS
//
// V2-3e-6a turns "which identities do I have, and what is each one bound to?"
// into ONE table with the buckets as its filter row. V2-3e-6b gives that row the
// one thing it could not do — create and edit an identity — through a single
// Radix form both shells open. Five things have to hold in a real browser, in a
// real page — not in jsdom:
//
//   1. THE ROW MOUNTS under the V2 flag, and a row opens its OWN configuration
//      and its soul.
//   2. A CATALOGUE READ THAT FAILED IS NAMED. The legacy page answered a failed
//      `/api/board`, `/api/skills` or `/api/schedules` with an empty list, so a
//      daemon that could not answer the board drew a roster with an empty inbox
//      — indistinguishable from a roster that has none. The numbers it fed stay
//      on screen and the failure is said out loud.
//   3. A FAILED ROSTER READ IS AN ERROR, not an empty roster.
//   4. THE TWO CONFIRMATIONS ARE ONE IMPLEMENTATION. The legacy page opens the
//      same Radix dialogs the V2 row does, so Escape, the focus trap and the
//      scroll lock are the same in both shells — a hand-rolled `role="dialog"`
//      panel in the page flow owned none of that.
//   5. THE FORM WRITES WHAT THE OPERATOR AGREED TO. The task contract is on
//      screen before the write, the slug is never editable, a fold the operator
//      did not open is not in the DOM, Escape abandons the draft without
//      writing, and a `@chain` model is offered and drops the per-agent ladder
//      the daemon would ignore.
//
// WHAT THIS SPEC SEEDS, AND WHY
//
// A bare demo daemon's roster is whatever the shipped guardians are — not a
// fixture this spec can count. So the four reads are answered by `page.route`,
// chosen for the RULE rather than for realism: one direct identity with a soul,
// a workdir and two allowed tools, one shipped guardian, one retired identity
// with a reason, and one managed sub-agent.
//
// The last test deliberately routes NOTHING: it reads the real daemon's own
// answers and proves the row mounts against whatever that daemon says.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/roster"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/roster"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

const PROFILES = {
  profiles: [
    {
      id: "a1",
      slug: "researcher",
      name: "Researcher",
      model: "gpt-5",
      enabled: true,
      kind: "custom",
      description: "reads things and reports back",
      soul: "You are the researcher.",
      memory_scope: "project",
      workdir: "/work/research",
      tool_allow: ["shell", "file"],
      trust_ceiling: "L3",
      lifecycle: { mode: "cycle", max_cycles: 3, completed_cycles: 1 },
    },
    { id: "a2", slug: "guardian-health", name: "Guardian · Health", enabled: true, system: true, kind: "system" },
    {
      id: "a3",
      slug: "ghost",
      name: "Ghost",
      enabled: true,
      retired: true,
      retired_ms: 1_700_000_000_000,
      retired_reason: "superseded by researcher",
      kind: "custom",
    },
    {
      id: "a4",
      slug: "helper",
      name: "Helper",
      enabled: true,
      kind: "subagent",
      managed: true,
      parent_agent: "researcher",
    },
  ],
  next_cursor: "",
};

const SKILLS = { skills: [{ id: "s1", name: "deploy", agent: "researcher" }] };

const BOARD = { messages: [{ id: "m1", to: "researcher", from: "lead" }] };

const SCHEDULES = {
  schedules: [{ id: "sc-1", agent: "researcher", enabled: true, interval_sec: 3600, mode: "interval" }],
};

/** What the daemon answers about the one identity this spec confirms. */
const IMPACT = {
  standing_orders: ["so-1"],
  schedules: ["sc-1"],
  memories: ["mem-1"],
  skills: ["s1"],
  configs: ["cfg-1"],
  workspaces: ["/work/research"],
  workflow_refs: ["wf-1"],
  mailbox_messages: ["m1"],
};

/**
 * The model catalog the form's picker reads when it OPENS — one credentialed
 * provider, because a model whose provider has no key cannot run and the picker
 * offers only the ones that can.
 */
const CATALOG = {
  provider_count: 1,
  providers: [
    {
      id: "openai",
      name: "OpenAI",
      credentialed: true,
      models: [{ id: "gpt-5", name: "GPT-5", tool_call: true, reasoning: true, context: 400_000 }],
    },
  ],
};

/** The daemon's named fallback chains — what a `@name` model value expands to. */
const CHAINS = { chains: { fast: ["gpt-5", "gpt-5-mini"] } };

const TABLE = "Every identity in the roster, with what it is bound to and what needs attention";

/** Every write the page performed, in order. `postAction` carries its params in the query. */
const posted: Array<{ path: string; query: Record<string, string>; body: unknown }> = [];

function json(body: unknown) {
  return { status: 200, contentType: "application/json", body: JSON.stringify(body) };
}

async function seed(page: Page): Promise<void> {
  posted.length = 0;
  await page.route((url) => url.pathname === "/api/agents", (route) => route.fulfill(json(PROFILES)));
  await page.route((url) => url.pathname === "/api/skills", (route) => route.fulfill(json(SKILLS)));
  await page.route((url) => url.pathname === "/api/board", (route) => route.fulfill(json(BOARD)));
  await page.route((url) => url.pathname === "/api/schedules", (route) => route.fulfill(json(SCHEDULES)));
  await page.route((url) => url.pathname === "/api/agents/impact", (route) => route.fulfill(json(IMPACT)));
  await page.route(
    (url) =>
      url.pathname === "/api/agents/retire" ||
      url.pathname === "/api/agents/remove" ||
      url.pathname === "/api/agents/wake" ||
      url.pathname === "/api/agents/add" ||
      url.pathname === "/api/agents/edit",
    (route) => {
      const url = new globalThis.URL(route.request().url());
      const raw = route.request().postData();
      posted.push({
        path: url.pathname,
        query: Object.fromEntries(url.searchParams.entries()),
        body: raw ? JSON.parse(raw) : null,
      });
      return route.fulfill(json({ removed: true }));
    },
  );
}

async function openV2(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Roster", level: 1 })).toBeVisible();
}

async function openLegacy(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Remove researcher" })).toBeVisible();
}

test.beforeEach(() => {
  expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
});

test.describe("Agezt Web UI — the V2 Roster row", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its buckets, its table and an identity's own details", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "roster");

    // The chips ARE the census: the same numbers the legacy metric cards printed,
    // and an empty bucket is not offered at all. A real browser puts a space
    // between the label and the count, so the name is matched by shape.
    const chips = page.getByRole("group", { name: "Filter the roster" });
    await expect(chips.getByRole("button", { name: /^All\s*4$/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Direct\s*1$/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^System\s*1$/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Sub-agents\s*1$/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Graveyard\s*1$/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Inbox\s*1$/ })).toBeVisible();
    // Nobody in this fixture is paused, and an empty bucket is not a choice.
    await expect(chips.getByRole("button", { name: /^Paused/ })).toHaveCount(0);

    const table = page.getByRole("table", { name: TABLE });
    // Four identities and the header row.
    await expect(table.getByRole("row")).toHaveCount(5);

    const researcher = table.getByRole("row").filter({ hasText: "researcher" });
    await expect(researcher).toHaveCount(1);
    await expect(researcher.getByText("custom")).toBeVisible();
    await expect(researcher.getByText("enabled")).toBeVisible();
    await expect(researcher.getByText("cycle 1/3")).toBeVisible();

    // The slug itself is the disclosure.
    await researcher.getByRole("button", { name: "researcher", exact: true }).click();
    await expect(page.getByText("You are the researcher.")).toBeVisible();
    await expect(page.getByText("/work/research")).toBeVisible();
    await expect(page.getByText("2 allow")).toBeVisible();
    await expect(page.getByText("L3", { exact: true })).toBeVisible();

    // The graveyard is its own band, and a retired identity is reviveable there.
    await expect(page.getByText("Agent graveyard")).toBeVisible();
    await expect(page.getByText("1 retired identity")).toBeVisible();
    await expect(page.getByRole("button", { name: "Revive from graveyard ghost" })).toBeVisible();
  });

  test("names a catalogue read that failed instead of dropping it from the roster", async ({ page }) => {
    await seed(page);
    await page.route(
      (url) => url.pathname === "/api/board",
      (route) =>
        route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "board unavailable" }) }),
    );
    await openV2(page);

    // Exactly ONE report — a page that blanked everything would be reporting a
    // failure the other reads did not have.
    await expect(page.getByText(/board unavailable/)).toHaveCount(1);
    await expect(page.getByText("The roster is incomplete")).toBeVisible();
    await expect(page.getByText("1 read failed")).toBeVisible();
    // The rest of the roster is still the daemon's own answer.
    await expect(page.getByRole("table", { name: TABLE }).getByRole("row")).toHaveCount(5);
    // And the inbox bucket is not silently "empty": a failed read is not a count
    // of zero, so the chip that would promise inbox rows is not offered.
    await expect(page.getByRole("group", { name: "Filter the roster" }).getByRole("button", { name: /^Inbox/ })).toHaveCount(0);
  });

  test("reports a failed roster read instead of drawing an empty roster", async ({ page }) => {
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
    await expect(page.getByText("No agents yet")).toHaveCount(0);
  });

  test("filters the table by a bucket, and the chip's count is the number of rows it shows", async ({ page }) => {
    await seed(page);
    await openV2(page);

    const chips = page.getByRole("group", { name: "Filter the roster" });
    const table = page.getByRole("table", { name: TABLE });
    await chips.getByRole("button", { name: /^Graveyard\s*1$/ }).click();
    await expect(table.getByRole("row")).toHaveCount(2);
    await expect(table.getByRole("button", { name: "ghost", exact: true })).toBeVisible();

    await chips.getByRole("button", { name: /^All\s*4$/ }).click();
    await expect(table.getByRole("row")).toHaveCount(5);
  });

  test("retires an identity with the reason the operator typed, drawing only the groups it has", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await page.getByRole("button", { name: "Retire researcher" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Standing orders")).toBeVisible();
    await expect(dialog.getByText("Private skills")).toBeVisible();
    // The impact had eight groups; the other eleven are not drawn as zeroes.
    await expect(dialog.getByText("Sub-agent workspace")).toHaveCount(0);
    await expect(dialog.getByText("Authored shared memory")).toHaveCount(0);

    await dialog.getByLabel("Retirement reason").fill("  superseded  ");
    await dialog.getByRole("button", { name: "Retire" }).click();

    await expect.poll(() => posted.map((p) => p.path)).toEqual(["/api/agents/retire"]);
    // `postAction` carries its params in the query, and the reason is trimmed.
    expect(posted[0].query).toEqual({ ref: "researcher", reason: "superseded" });
    // The dialog closes when the write has ANSWERED.
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("removes an identity with the cascade the dialog built", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await page.getByRole("button", { name: "Remove researcher" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The draft opens cleaning what this identity owns, and says what outlives it.
    await expect(dialog.getByText("remove with retained resources")).toBeVisible();
    await expect(
      dialog.getByText("delete identity · clean 7 groups · keep 1 workflow reference, 1 mailbox/audit messages"),
    ).toBeVisible();

    await dialog.getByRole("button", { name: "Remove" }).click();

    await expect.poll(() => posted.map((p) => p.path)).toEqual(["/api/agents/remove"]);
    expect(posted[0].body).toEqual({
      ref: "researcher",
      cascade: {
        standing: true,
        schedules: true,
        memory: true,
        authored_memory: false,
        skills: true,
        config: true,
        workspace: true,
        subagents: false,
      },
    });
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("reads the real daemon's own answers, with no route in the way", async ({ page }) => {
    // Nothing is routed here: whatever this daemon knows about, the row says it
    // in the daemon's own words rather than drawing an empty roster.
    await openV2(page);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await expect(page.getByText("The roster is incomplete")).toHaveCount(0);
    await expect(page.getByText("The roster could not be read")).toHaveCount(0);
    await expect(page.getByRole("table", { name: TABLE })).toBeVisible();
  });
});

test.describe("Agezt Web UI — the legacy console opens the same dialogs", () => {
  test.setTimeout(5 * 60_000);

  test("the legacy roster's removal confirmation is the shared Radix dialog", async ({ page }) => {
    await seed(page);
    await openLegacy(page);

    await page.getByRole("button", { name: "Remove researcher" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The words are the shared implementation's, not a second copy's.
    await expect(dialog.getByText("remove with retained resources")).toBeVisible();
    await expect(dialog.getByRole("checkbox", { name: "Standing orders" })).toBeVisible();

    // And it behaves like a dialog: Escape closes it and the page is usable again.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Remove researcher" })).toBeVisible();
    expect(posted).toEqual([]);
  });

  test("the legacy roster's create form is the shared Radix dialog", async ({ page }) => {
    await seed(page);
    await openLegacy(page);

    await page.getByRole("button", { name: "New agent" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The same sentence the V2 row prints, from the same implementation — the
    // legacy page no longer carries a form of its own.
    await expect(dialog.locator('[aria-label="Task contract preview"]')).toContainText(
      "persistent agent · stays alive after runs · no durable tasks",
    );
    await expect(dialog.getByRole("button", { name: "Create agent" })).toBeDisabled();

    // Escape abandons the draft without writing, and the page is usable again.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New agent" })).toBeVisible();
    expect(posted).toEqual([]);
  });
});

test.describe("Agezt Web UI — the roster form", () => {
  test.setTimeout(5 * 60_000);

  test("creates an identity from the row, and closes when the write has answered", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await page.getByRole("button", { name: "New agent" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // The sentence the operator is about to agree to is on screen, not behind a
    // fold — the legacy form hid it inside "Tools, tasks & overrides".
    await expect(dialog.locator('[aria-label="Task contract preview"]')).toContainText(
      "persistent agent · stays alive after runs · no durable tasks",
    );

    const create = dialog.getByRole("button", { name: "Create agent" });
    await expect(create).toBeDisabled();
    await dialog.getByLabel("Agent slug").fill("BAD SLUG");
    await expect(create).toBeDisabled();
    // The operator is TOLD why, not just shown a disabled button.
    await expect(dialog.getByText(/use lower-case letters, digits, dot, dash or underscore/)).toBeVisible();

    await dialog.getByLabel("Agent slug").fill("scribe-2");
    await dialog.getByLabel("Agent soul").fill("You dig deep.");
    await dialog.getByLabel("Max cost per run").fill("0.50");
    await expect(create).toBeEnabled();
    await create.click();

    await expect.poll(() => posted.map((p) => p.path)).toEqual(["/api/agents/add"]);
    const profile = (posted[0].body as { profile: Record<string, unknown> }).profile;
    expect(profile.slug).toBe("scribe-2");
    expect(profile.soul).toBe("You dig deep.");
    // "0.50" is a dollar amount; the wire carries micro-cents.
    expect(profile.max_cost_mc).toBe(500_000_000);
    // The dialog closes when the write has ANSWERED.
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "agent scribe-2 created" })).toBeVisible();
  });

  test("edits an identity through the same dialog, and never offers its slug", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await page.getByRole("button", { name: "Edit researcher" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // The slug is the agent's ADDRESS — shown, never editable.
    await expect(dialog.getByLabel("Agent slug")).toHaveCount(0);
    await expect(dialog.locator("p", { hasText: "slug is permanent" })).toContainText("researcher");
    // And the draft opens with what the daemon actually stores.
    await expect(dialog.getByLabel("Agent soul")).toHaveValue("You are the researcher.");

    await dialog.getByLabel("Agent name").fill("Researcher II");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();

    await expect.poll(() => posted.map((p) => p.path)).toEqual(["/api/agents/edit"]);
    const body = posted[0].body as { ref: string; profile: Record<string, unknown> };
    expect(body.ref).toBe("researcher");
    expect(body.profile.name).toBe("Researcher II");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "agent researcher updated" })).toBeVisible();
  });

  test("closes on Escape without writing, and draws no fold the operator did not open", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await page.getByRole("button", { name: "New agent" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // A closed fold is not in the DOM at all: the optional policy detail is not
    // something a screen reader or a test should have to walk past.
    await expect(dialog.getByLabel("Retry attempts")).toHaveCount(0);
    await dialog.getByRole("button", { name: /Resilience & repair/ }).click();
    await expect(dialog.getByLabel("Retry attempts")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(posted).toEqual([]);
    await expect(page.getByRole("button", { name: "New agent" })).toBeVisible();
  });

  test("offers a named chain in the model picker, and drops the ladder the daemon ignores", async ({ page }) => {
    await seed(page);
    await page.route((url) => url.pathname === "/api/catalog", (route) => route.fulfill(json(CATALOG)));
    await page.route((url) => url.pathname === "/api/chains", (route) => route.fulfill(json(CHAINS)));
    await openV2(page);

    await page.getByRole("button", { name: "New agent" }).click();
    const form = page.getByRole("dialog");
    await form.getByRole("button", { name: "Choose the model for this agent" }).click();

    // The picker is a second dialog; the chains lead its list, under their own
    // heading, and are searchable by the models they carry.
    await expect(page.getByRole("group", { name: "Fallback chains" })).toBeVisible();
    await page.getByRole("option", { name: /fast/ }).click();
    await expect(page.getByRole("dialog")).toHaveCount(1);

    // A chain carries its own fallback ladder, so the per-agent field would be a
    // value the daemon ignores — it is not offered.
    await expect(form.getByLabel("Fallback models")).toHaveCount(0);
    await expect(form.getByText("chain is self-contained — fallbacks come from @fast")).toBeVisible();

    await form.getByLabel("Agent slug").fill("chained");
    await form.getByRole("button", { name: "Create agent" }).click();

    await expect.poll(() => posted.map((p) => p.path)).toEqual(["/api/agents/add"]);
    const profile = (posted[0].body as { profile: Record<string, unknown> }).profile;
    expect(profile.model).toBe("@fast");
    expect(profile.fallbacks).toBeUndefined();
  });
});
