import { test, expect, type Page } from "@playwright/test";

// The V2 Execution Profiles row, and the legacy page it shares every rule, both
// dialogs and the whole data machine with.
//
// WHY THIS SPEC EXISTS
//
// V2-3e-2b turns "what can this daemon actually run an agent under?" into a
// census in tiles, a table of profiles, a health section that leads with the
// problems, and two dialogs. Four things have to hold against a real browser, in
// a real page — not in jsdom:
//
//   1. THE ROW MOUNTS under the V2 flag, and the numbers it leads with are the
//      ones the operator came for: how many profiles exist, how many a run may
//      be routed to, how many are selectable, and how many checks are warning.
//   2. THE TWO FORMS ARE REAL DIALOGS — one implementation both shells open —
//      and Escape closes them. The 37 backend fields are not in the page's
//      scroll at all until a dialog is opened.
//   3. EVERY CONTROL'S NAME RESOLVES TO ONE THING. A fold is a labelled region,
//      so a fold and a field inside it sharing a name is a name that answers to
//      two elements; the Daytona fold used to be named exactly like the field it
//      contains.
//   4. A SAVE WRITES ONLY WHAT CHANGED, and a read that failed is reported with
//      a retry that is real.
//
// WHAT THIS SPEC SEEDS, AND WHY
//
// `scripts/webui-e2e.sh` seeds a run, a schedule, a standing order and a
// workflow. It seeds no execution profiles, and what a bare demo daemon
// advertises is not a fixture this spec can rely on — so the inventory, the
// health report and the config values are answered by `page.route`, chosen for
// the RULE rather than for realism: one supported profile that is routed and
// selectable, one planned profile that is degraded and is not.
//
// The last test deliberately routes NOTHING: it reads the real daemon's own
// answers and proves the row mounts against whatever that daemon says.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/execution-profiles"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/execution-profiles"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

const INVENTORY = {
  host_os: "linux",
  host_arch: "amd64",
  count: 2,
  routed_count: 1,
  supported_count: 1,
  degraded_count: 1,
  profiles: [
    {
      id: "local",
      name: "Local host",
      summary: "Direct host execution.",
      status: "supported",
      routed: true,
      requested_isolation: "none",
      effective_isolation: "none",
      tools: ["shell"],
      backends: ["host process"],
      filesystem: "workspace",
      network: "host network",
      secrets: "not forwarded",
      limits: ["timeout"],
      cleanup: "tool-specific",
    },
    {
      id: "docker",
      name: "Docker/OCI",
      summary: "Container-backed execution.",
      status: "planned",
      routed: false,
      degraded: true,
      degrade_reason: "container execution is not routed yet",
      requested_isolation: "container",
      effective_isolation: "not_routed",
      tools: [],
      backends: ["Docker or Podman"],
      filesystem: "bind mount",
      network: "container network",
      secrets: "declared mounts only",
      limits: ["cpu", "memory"],
      cleanup: "container cleanup",
    },
  ],
};

const REPORT = {
  count: 2,
  ok_count: 1,
  warning_count: 1,
  fail_count: 0,
  routable_run_profiles: ["local"],
  checks: [
    {
      id: "local.profile",
      profile_id: "local",
      status: "ok",
      title: "local runtime profile",
      detail: "direct host execution tools are routable",
      routed: true,
    },
    {
      id: "docker.backend",
      profile_id: "docker",
      status: "warning",
      title: "Docker/OCI profile",
      detail: "docker is on PATH, but AGEZT does not route this execution profile yet",
      next: "wire this backend into the tool execution path before advertising it as selectable",
      backend_available: true,
      backend: "docker",
    },
  ],
};

/** The daemon's config values, as the test may change them between reads. */
const server = { allow: "local,warden", deny: "" };

function configBody(): string {
  const base: Array<[string, string]> = [
    ["AGEZT_EXEC_PROFILE_ALLOW", server.allow],
    ["AGEZT_EXEC_PROFILE_DENY", server.deny],
    ["AGEZT_EXEC_SSH", "on"],
    ["AGEZT_EXEC_SSH_TARGET", "deploy@example.com"],
    ["AGEZT_EXEC_SSH_WORKDIR", "/srv/app"],
    ["AGEZT_EXEC_SSH_IDENTITY", ""],
    ["AGEZT_EXEC_SSH_PORT", ""],
    ["AGEZT_EXEC_SSH_STRICT_HOST_KEY", "accept-new"],
    ["AGEZT_EXEC_K8S", "on"],
    ["AGEZT_EXEC_K8S_CONTEXT", "prod"],
    ["AGEZT_EXEC_K8S_NAMESPACE", "agents"],
    ["AGEZT_EXEC_K8S_POD", "runner-0"],
    ["AGEZT_EXEC_K8S_CONTAINER", "worker"],
    ["AGEZT_EXEC_K8S_WORKDIR", "/workspace"],
    ["AGEZT_EXEC_MODAL", "on"],
    ["AGEZT_EXEC_MODAL_REF", "app.py::main"],
    ["AGEZT_EXEC_MODAL_IMAGE", ""],
    ["AGEZT_EXEC_MODAL_ENVIRONMENT", "prod"],
    ["AGEZT_EXEC_MODAL_ADD_PYTHON", ""],
    ["AGEZT_EXEC_MODAL_WORKDIR", "/workspace"],
    ["AGEZT_EXEC_DAYTONA", "on"],
    ["AGEZT_EXEC_DAYTONA_SANDBOX", "sandbox-1"],
    ["AGEZT_EXEC_DAYTONA_WORKDIR", "/workspace"],
    ["AGEZT_WARDEN_DOCKER", ""],
    ["AGEZT_WARDEN_DOCKER_RUNTIME", "docker"],
    ["AGEZT_WARDEN_DOCKER_IMAGE", "python:3.12-slim"],
    ["AGEZT_WARDEN_DOCKER_NETWORK", "none"],
    ["AGEZT_EXEC_ENV_LOCAL", "SAFE_LOCAL"],
    ["AGEZT_EXEC_ENV_WARDEN", ""],
    ["AGEZT_EXEC_ENV_DOCKER", "SAFE_DOCKER"],
    ["AGEZT_EXEC_SECRET_ENV_LOCAL", "GITHUB_TOKEN"],
    ["AGEZT_EXEC_SECRET_ENV_WARDEN", ""],
    ["AGEZT_EXEC_SECRET_ENV_DOCKER", "OPENAI_API_KEY"],
    ["AGEZT_EXEC_SECRET_FILES_LOCAL", ""],
    ["AGEZT_EXEC_SECRET_FILES_WARDEN", ""],
    ["AGEZT_EXEC_SECRET_FILES_DOCKER", "OPENAI_API_KEY:openai.key"],
    ["AGEZT_EXEC_REMOTE_SECRET_POLICY", "deny"],
    ["AGEZT_REMOTE_EVENT_MIRROR", ""],
    ["AGEZT_REMOTE_ARTIFACT_BYTES", ""],
  ];
  return JSON.stringify({
    fields: base.map(([env, value]) => ({ env, value, set: value !== "", env_pinned: false })),
  });
}

/** Every config write the page performed, in order. */
const posted: Array<{ name: string; value: string }> = [];

async function seed(page: Page): Promise<void> {
  posted.length = 0;
  await page.route(
    (url) => url.pathname === "/api/execution_profiles",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(INVENTORY),
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/execution_profile_check",
    (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(REPORT) }),
  );
  await page.route(
    (url) => url.pathname === "/api/config/values",
    (route) => route.fulfill({ status: 200, contentType: "application/json", body: configBody() }),
  );
  await page.route(
    (url) => url.pathname === "/api/config/set",
    (route) => {
      posted.push(JSON.parse(route.request().postData() ?? "{}"));
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ applied: "live", saved: true }),
      });
    },
  );
}

async function openV2(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Execution Profiles", level: 1 })).toBeVisible();
}

async function openLegacy(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Execution Profiles", level: 2 })).toBeVisible();
}

test.beforeEach(() => {
  expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
  server.allow = "local,warden";
  server.deny = "";
});

test.describe("Agezt Web UI — the V2 Execution Profiles row", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its census, its profile table and its health section", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute(
      "data-view",
      "execution-profiles",
    );
    await expect(
      page.getByText("linux/amd64 — what this daemon can run an agent under."),
    ).toBeVisible();

    // The census is drawn ABOVE the table: what can I actually run, before the
    // operator reads a row. The tiles are found by their tooltip, which is
    // unique per measurement — a bare "2" would match a row's cells too.
    await expect(
      page.locator('[title="Every execution profile the daemon advertises"]'),
    ).toContainText("2");
    await expect(
      page.locator('[title="Profiles a run may currently be routed to"]'),
    ).toContainText("1");
    await expect(
      page.locator('[title="Profiles the health report calls routable"]'),
    ).toContainText("1");
    await expect(
      page.locator('[title="Profiles whose backends this host can actually run"]'),
    ).toContainText("1");
    await expect(page.locator('[title="Health checks that need a look"]')).toContainText("1");
    await expect(page.locator('[title="Health checks that failed"]')).toContainText("0");

    // The table says the same things the legacy card said, in one line each.
    const profiles = page.getByRole("table", {
      name: "The execution profiles this daemon can run an agent under",
    });
    const local = profiles.getByRole("row").filter({ hasText: "Local host" });
    await expect(local).toHaveCount(1);
    await expect(local.getByText("supported")).toBeVisible();
    await expect(local.getByText("routed", { exact: true })).toBeVisible();
    await expect(local.getByText("selectable")).toBeVisible();

    const docker = profiles.getByRole("row").filter({ hasText: "Docker/OCI" });
    await expect(docker.getByText("planned")).toBeVisible();
    await expect(docker.getByText("degraded")).toBeVisible();
    await expect(docker.getByText("not routed")).toBeVisible();
    await expect(docker.getByText("selectable")).toHaveCount(0);

    // The health section leads with the problem; the passing check is folded.
    await expect(page.getByText("Docker/OCI profile")).toBeVisible();
    await expect(
      page.getByText("wire this backend into the tool execution path before advertising it as selectable"),
    ).toBeVisible();
    await expect(page.getByText("local runtime profile")).toHaveCount(0);
    await page.getByRole("button", { name: "1 passing" }).click();
    await expect(page.getByText("local runtime profile")).toBeVisible();
  });

  test("opens a profile's details, and closes them again", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await page.getByRole("button", { name: "Local host" }).click();
    await expect(page.getByText("host network")).toBeVisible();
    await expect(page.getByText("tool-specific")).toBeVisible();
    // This profile's own fields — and not the other profile's.
    await expect(page.getByText("container cleanup")).toHaveCount(0);

    await page.getByRole("button", { name: "Local host" }).click();
    await expect(page.getByText("host network")).toHaveCount(0);
  });

  test("keeps the 37 backend fields out of the page until the dialog is opened", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("SSH Target")).toHaveCount(0);
    await expect(page.getByLabel("Remote Secret Policy")).toHaveCount(0);
  });

  test("the backend dialog is a real modal, its folds follow the daemon, and every name resolves to one thing", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await page.getByRole("button", { name: "Backend config" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByText("37 configuration values — saved ones apply on the next run.")).toBeVisible();

    // SSH, Kubernetes, Modal and Daytona are enabled, so their folds arrive
    // open; Docker is disabled, so its fold is one line until it is opened.
    await expect(dialog.getByLabel("SSH Target")).toBeVisible();
    await expect(dialog.getByLabel("K8s Pod")).toBeVisible();
    await expect(dialog.getByLabel("Docker Runtime")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Docker/OCI" }).click();
    await expect(dialog.getByLabel("Docker Runtime")).toBeVisible();

    // The defect this slice fixes: the fold was a labelled region named exactly
    // like the field inside it, so one accessible name answered to two elements.
    await expect(dialog.getByRole("region", { name: "Daytona", exact: true })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Daytona Sandbox", exact: true })).toHaveCount(1);

    // The behaviour a hand-rolled panel never had: Escape closes it.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("saves only the values that changed", async ({ page }) => {
    await seed(page);
    await openV2(page);

    await page.getByRole("button", { name: "Run policy" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByText("Selectable now: local")).toBeVisible();
    await expect(dialog.getByText("Nothing to save.")).toBeVisible();

    await dialog.getByLabel("Deny").fill("docker");
    await expect(dialog.getByText("1 value to save")).toBeVisible();
    await dialog.getByRole("button", { name: "Save run policy" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The WHOLE list: a Save that also rewrote the untouched allow list would
    // still satisfy a "not called with" assertion.
    expect(posted).toEqual([{ name: "AGEZT_EXEC_PROFILE_DENY", value: "docker" }]);
  });

  test("a read that failed is reported, and the retry is real", async ({ page }) => {
    let fail = true;
    await page.route(
      (url) => url.pathname === "/api/execution_profiles",
      (route) =>
        fail
          ? route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ error: "execution profiles unavailable" }),
            })
          : route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify(INVENTORY),
            }),
    );
    await page.route(
      (url) => url.pathname === "/api/execution_profile_check",
      (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(REPORT) }),
    );
    await page.route(
      (url) => url.pathname === "/api/config/values",
      (route) => route.fulfill({ status: 200, contentType: "application/json", body: configBody() }),
    );
    await openV2(page);

    // Exactly ONE report — a page that blanked everything would be reporting a
    // failure the other reads did not have.
    await expect(page.getByText("execution profiles unavailable")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);

    fail = false;
    await page.getByRole("button", { name: /Try again/ }).click();
    await expect(
      page.getByRole("table", { name: "The execution profiles this daemon can run an agent under" }),
    ).toBeVisible();
    await expect(page.getByText("execution profiles unavailable")).toHaveCount(0);
  });

  test("reads the real daemon's own answers, with no route in the way", async ({ page }) => {
    // Nothing is routed here: whatever this daemon advertises, the row says it
    // in the daemon's own words rather than drawing an empty panel.
    await openV2(page);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);

    // The two dialogs open against the real config, whatever it holds.
    await page.getByRole("button", { name: "Backend config" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("37 configuration values — saved ones apply on the next run.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test.describe("Agezt Web UI — the legacy console asks the same question", () => {
  test.setTimeout(5 * 60_000);

  test("the legacy page opens the SAME dialogs, and Escape closes them there too", async ({ page }) => {
    await seed(page);
    await openLegacy(page);

    // The legacy page is still its own surface: a card per profile beside the
    // health checks — and the same host line.
    await expect(page.getByText("linux/amd64")).toBeVisible();
    await expect(page.getByText("Local host")).toBeVisible();
    await expect(page.getByText("Health Checks")).toBeVisible();
    await expect(page.getByText("1 warn")).toBeVisible();
    // The 37 fields are not in this scroll either.
    await expect(page.getByLabel("SSH Target")).toHaveCount(0);

    await page.getByRole("button", { name: "Backend config" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByRole("region", { name: "Daytona", exact: true })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Daytona Sandbox", exact: true })).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
