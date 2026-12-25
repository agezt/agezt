import { test, expect, type Page } from "@playwright/test";

// The Agents page in a real browser: everything that runs by itself, in groups.
//
// The six reads are answered by `page.route`: one agent at work with a standing order, one
// built-in guardian, one retired agent, one schedule, one workflow and a running Pulse. The
// last test routes nothing and reads the real daemon.
//
// Run with `scripts/webui-e2e.sh` or `make webui-e2e`; it reads `AGEZT_WEBUI_URL`.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/agents"): string {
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

async function openConsole(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
}

test.beforeEach(() => {
  expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
});

test.describe("Agezt Web UI: the Agents page", () => {
  test.setTimeout(5 * 60_000);

  test("counts what runs by itself, groups it, and opens a row's details", async ({ page }) => {
    await seed(page);
    await openConsole(page);
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "agents");

    // 3 agents, 1 standing order, 1 schedule, 1 workflow and the 3 parts of the system.
    await expect(page.getByText(/^9 things in all/)).toBeVisible();
    const agents = page.getByRole("list", { name: "Agents", exact: true });
    await expect(agents.getByRole("button", { name: "Researcher" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Morning digest" })).toBeVisible();

    await agents.getByRole("button", { name: "Researcher" }).click();
    await expect(page.getByText("/work/research")).toBeVisible();
    await expect(agents.getByRole("button", { name: /Wake now/ })).toBeVisible();
    await agents.getByRole("button", { name: "Researcher" }).click();

    // A retired agent has nothing to wake.
    await agents.getByRole("button", { name: "Ghost" }).click();
    await expect(agents.getByRole("button", { name: /Wake now/ })).toHaveCount(0);
  });

  test("names a catalogue read that failed instead of dropping it from the census", async ({ page }) => {
    await seed(page);
    await page.route(
      (url) => url.pathname === "/api/workflows",
      (route) =>
        route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "workflows unavailable" }) }),
    );
    await openConsole(page);

    await expect(page.getByText(/workflows unavailable/)).toHaveCount(1);
    await expect(page.getByRole("alert").filter({ hasText: "Could not read" })).toBeVisible();
    // The rest still answers. `exact` matters: the schedule runs the same workflow.
    await expect(page.getByRole("button", { name: "Morning digest" })).toBeVisible();
    await expect(page.getByRole("button", { name: "triage", exact: true })).toHaveCount(0);
  });

  test("reports a failed roster read instead of drawing an empty census", async ({ page }) => {
    await seed(page);
    await page.route(
      (url) => url.pathname === "/api/agents",
      (route) =>
        route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "agents endpoint down" }) }),
    );
    await openConsole(page);

    await expect(page.getByText(/agents endpoint down/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "Agents", exact: true })).toHaveCount(0);
  });

  test("counts every filter, and a filter narrows the list", async ({ page }) => {
    await seed(page);
    await openConsole(page);

    await page.getByRole("combobox", { name: "Show" }).click();
    await expect(page.getByRole("option", { name: /9/ }).first()).toBeVisible();
    await page.getByRole("option", { name: /^Built-in/ }).click();
    await expect(page.getByRole("button", { name: "Guardian · Health" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Morning digest" })).toHaveCount(0);
  });

  test("wakes an identity through the daemon", async ({ page }) => {
    await seed(page);
    await openConsole(page);

    const agents = page.getByRole("list", { name: "Agents", exact: true });
    await agents.getByRole("button", { name: "Researcher" }).click();
    await agents.getByRole("button", { name: /Wake now/ }).click();

    await expect.poll(() => posted.map((p) => p.path)).toEqual(["/api/agents/wake"]);
    expect(posted[0].body).toBe(JSON.stringify({ ref: "researcher", reason: "manual operator wake" }));
  });

  test("reads the real daemon's own answers, with no route in the way", async ({ page }) => {
    // Nothing is routed here: whatever this daemon knows about, the row says it
    // in the daemon's own words rather than drawing an empty census.
    await openConsole(page);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await expect(page.getByText(/Could not read/)).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Agents", exact: true })).toBeVisible();
  });
});

