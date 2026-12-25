import { test, expect, type Page } from "@playwright/test";

// The Roster in a real browser: the team, a failed read, the form, and the two confirmations.
//
// The reads are answered by `page.route`: one agent of the person's own with a soul and tools,
// one built-in guardian, one retired agent with a reason, and one helper another agent manages.
// Writes are caught too. The last test of the first group routes nothing.
//
// Run with `scripts/webui-e2e.sh` or `make webui-e2e`; it reads `AGEZT_WEBUI_URL`.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/roster"): string {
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

async function openConsole(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Roster", level: 1 })).toBeVisible();
}

/** Open an agent's menu and pick one of its actions. */
async function pick(page: Page, name: string, item: string | RegExp) {
  await page.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test.beforeEach(() => {
  expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
});

test.describe("Agezt Web UI: the Roster", () => {
  test.setTimeout(5 * 60_000);

  test("shows each agent under its group, and opens an agent's own page", async ({ page }) => {
    await seed(page);
    await openConsole(page);
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "roster");

    const mine = page.getByRole("region", { name: "Your agents" });
    await expect(mine.getByRole("button", { name: "Researcher", exact: true })).toBeVisible();
    await expect(mine.getByText("reads things and reports back")).toBeVisible();
    await expect(page.getByRole("region", { name: "Built-in guardians" }).getByRole("button", { name: "Guardian · Health", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Retired" }).getByText(/superseded by researcher/)).toBeVisible();
    // Working as it should is not worth a word.
    await expect(mine.getByText("enabled")).toHaveCount(0);

    await mine.getByRole("button", { name: "Researcher", exact: true }).click();
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "agent");
  });

  test("names a read that failed, and still shows the team", async ({ page }) => {
    await seed(page);
    await page.route(
      (url) => url.pathname === "/api/board",
      (route) =>
        route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "board unavailable" }) }),
    );
    await openConsole(page);

    await expect(page.getByRole("alert").filter({ hasText: "Could not read" })).toHaveCount(1);
    await expect(page.getByText(/board unavailable/)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Researcher", exact: true })).toBeVisible();
  });

  test("reports a failed roster read instead of drawing an empty roster", async ({ page }) => {
    await seed(page);
    await page.route(
      (url) => url.pathname === "/api/agents",
      (route) =>
        route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "agents endpoint down" }) }),
    );
    await openConsole(page);

    await expect(page.getByText(/agents endpoint down/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Your agents" })).toHaveCount(0);
    await expect(page.getByText("No agents yet")).toHaveCount(0);
  });

  test("offers only the filters that would show something, and counts them", async ({ page }) => {
    await seed(page);
    await openConsole(page);

    const chips = page.getByRole("group").filter({ has: page.getByRole("button", { name: /^All/ }) });
    await expect(chips.getByRole("button", { name: /^Retired\s*1$/ })).toBeVisible();
    // Nobody in this fixture is paused, and an empty filter is not a choice.
    await expect(chips.getByRole("button", { name: /^Paused/ })).toHaveCount(0);

    await chips.getByRole("button", { name: /^Retired\s*1$/ }).click();
    await expect(page.getByRole("button", { name: "Ghost", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Researcher", exact: true })).toHaveCount(0);
  });

  test("retires an identity with the reason the operator typed, drawing only the groups it has", async ({ page }) => {
    await seed(page);
    await openConsole(page);

    await pick(page, "Researcher", "Retire");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Standing orders")).toBeVisible();
    await expect(dialog.getByText("Private skills")).toBeVisible();
    // The impact had eight groups; the other eleven are not drawn as zeroes.
    await expect(dialog.getByText("Work folders of its helpers")).toHaveCount(0);
    await expect(dialog.getByText("Shared memory it wrote")).toHaveCount(0);

    await dialog.getByLabel("Why").fill("  superseded  ");
    await dialog.getByRole("button", { name: "Retire" }).click();

    await expect.poll(() => posted.map((p) => p.path)).toEqual(["/api/agents/retire"]);
    // `postAction` carries its params in the query, and the reason is trimmed.
    expect(posted[0].query).toEqual({ ref: "researcher", reason: "superseded" });
    // The dialog closes when the write has ANSWERED.
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("removes an identity with the cascade the dialog built", async ({ page }) => {
    await seed(page);
    await openConsole(page);

    await pick(page, "Researcher", "Remove");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The draft opens cleaning what this identity owns, and says what outlives it.
    await expect(dialog.getByRole("status")).toContainText("Deletes the agent and 1 standing order");
    await expect(dialog.getByRole("status")).toContainText("Keeps 1 workflow reference, 1 message.");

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
    await openConsole(page);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await expect(page.getByText(/Could not read/)).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Built-in guardians" })).toBeVisible();
  });
});

test.describe("Agezt Web UI: the agent form", () => {
  test.setTimeout(5 * 60_000);

  test("creates an identity from the row, and closes when the write has answered", async ({ page }) => {
    await seed(page);
    await openConsole(page);

    await page.getByRole("button", { name: "New agent" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // The sentence the operator is about to agree to is on screen, not behind a
    // fold — the legacy form hid it inside "Tools, tasks & overrides".
    await expect(dialog.locator('[aria-label="Task contract preview"]')).toContainText(
      "Persistent agent, stays alive after runs, no durable tasks",
    );

    const create = dialog.getByRole("button", { name: "Create agent" });
    await expect(create).toBeDisabled();
    await dialog.getByLabel("Agent slug").fill("BAD SLUG");
    await expect(create).toBeDisabled();
    // The operator is TOLD why, not just shown a disabled button.
    await expect(dialog.getByText(/Use lower-case letters, digits, dot, dash or underscore/)).toBeVisible();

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
    await openConsole(page);

    await pick(page, "Researcher", "Edit");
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
    await openConsole(page);

    await page.getByRole("button", { name: "New agent" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // A closed fold is not in the DOM at all: the optional policy detail is not
    // something a screen reader or a test should have to walk past.
    await expect(dialog.getByLabel("Retry attempts")).toHaveCount(0);
    await dialog.getByRole("button", { name: "When it fails" }).click();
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
    await openConsole(page);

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
    await expect(form.getByText("This chain has its own backup models: @fast")).toBeVisible();

    await form.getByLabel("Agent slug").fill("chained");
    await form.getByRole("button", { name: "Create agent" }).click();

    await expect.poll(() => posted.map((p) => p.path)).toEqual(["/api/agents/add"]);
    const profile = (posted[0].body as { profile: Record<string, unknown> }).profile;
    expect(profile.model).toBe("@fast");
    expect(profile.fallbacks).toBeUndefined();
  });
});
