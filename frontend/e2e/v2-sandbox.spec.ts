import { test, expect, type Page } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";

// The V2 Sandbox row, and the legacy page it shares every rule with.
//
// WHY THIS SPEC EXISTS
//
// V2-3e-1 turns "what did the agents build?" into a census in tiles, a table of
// projects, and one project's files below it — and moves every rule it draws
// into `lib/sandbox.ts`. Four things have to hold against the REAL daemon, in a
// real browser — not in jsdom:
//
//   1. THE ROW MOUNTS under the V2 flag, and the numbers it leads with are the
//      ones the operator came for: how many projects, how many files an agent
//      WROTE, how many a tool left behind.
//   2. THE FILE BROWSER KEEPS THE LEGACY CONTRACT EXACTLY — generated files
//      folded away by default, a filter, a toggle that reveals them, and a
//      file's content under its row. The rule that decides which files those
//      are lives in ONE place now; a second copy would be a second answer.
//   3. A READ THAT FAILED IS REPORTED. The legacy log panel drew an empty list
//      when `/api/warden_log` rejected, which is how a dead endpoint read as
//      "nothing ran". The V2 row says which read failed, and the read that DID
//      answer stays silent about failures it did not have.
//   4. THE GUARDED DELETE NAMES ITS BLAST RADIUS before anything durable
//      changes: the confirmation says how many files go with the project, and
//      declining leaves the project on disk.
//
// WHAT THIS SPEC SEEDS, AND WHY
//
// `scripts/webui-e2e.sh` seeds a run, a schedule, a standing order and a
// workflow — and no sandbox project, because a project is built by an agent
// running code_exec and the demo daemon never does. So this spec writes its own
// fixtures where the daemon reads them: `$AGEZT_HOME/sandbox/projects/<name>`,
// the exact root `kernel/controlplane/app_operations.go` hands the service. The
// harness exports `AGEZT_HOME` to the Playwright process before it starts, and
// the daemon lists the directory on every request — so a file written before
// the page opens is a project the page can see.
//
// The fixtures are chosen for the RULE, not for realism: two files an agent
// wrote (one source, one text) and two a tool left behind (VCS internals, a
// vendored dependency), so "authored 2 / generated 2" is a claim a wrong rule
// cannot produce by accident.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;
const AGEZT_HOME = process.env.AGEZT_HOME;

/** The V2 URL: the same console, with the shell flag on. */
function v2Url(hash = "#/sandbox"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.searchParams.set("v2", "1");
  base.hash = hash;
  return base.toString();
}

/** The legacy URL: the console as it is today. */
function legacyUrl(hash = "#/sandbox"): string {
  const base = new globalThis.URL(WEBUI_URL!);
  base.hash = hash;
  return base.toString();
}

/** The sandbox root the daemon serves — `kernel/controlplane/app_operations.go`. */
function projectsRoot(): string {
  return path.join(AGEZT_HOME!, "sandbox", "projects");
}

/**
 * Write one project onto disk, the way an agent's code_exec run would.
 *
 * The keys are slash paths because that is how the daemon lists them
 * (`filepath.ToSlash` in `kernel/app/sandbox/sandbox.go`); the directories are
 * created so a nested path is a real file and not a flat name.
 */
function seedProject(name: string, files: Record<string, string>): void {
  const root = path.join(projectsRoot(), name);
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(root, ...rel.split("/"));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body, "utf8");
  }
}

/** Take a project off disk again. The home is throwaway; this keeps tests apart. */
function dropProject(name: string): void {
  fs.rmSync(path.join(projectsRoot(), name), { recursive: true, force: true });
}

/** The fixture: two authored files and two tool-generated ones. */
function fixtureFiles(): Record<string, string> {
  return {
    "src/main.py": 'print("hello from the e2e sandbox")\n',
    "README.md": "# e2e sandbox fixture\n",
    ".git/config": "[core]\n\tbare = false\n",
    "node_modules/left-pad/index.js": "module.exports = function leftPad() {}\n",
  };
}

async function openV2(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(v2Url(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Sandbox", level: 1 })).toBeVisible();
}

async function openLegacy(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(legacyUrl(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Sandbox", level: 2 })).toBeVisible();
}

/** A project name that cannot collide with another test's, and is a legal path. */
let project = "";

test.beforeEach(() => {
  expect(WEBUI_URL, "AGEZT_WEBUI_URL must be set by the harness").toBeTruthy();
  expect(AGEZT_HOME, "AGEZT_HOME must be set by the harness").toBeTruthy();
  project = `e2e-sandbox-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  seedProject(project, fixtureFiles());
});

test.afterEach(() => {
  if (project) dropProject(project);
});

test.describe("Agezt Web UI — the V2 Sandbox row", () => {
  test.setTimeout(5 * 60_000);

  test("mounts the row with its census, its project table and both journals", async ({ page }) => {
    await openV2(page);

    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "sandbox");
    await expect(page.getByText("1 project — what the agents built")).toBeVisible();

    // The census is drawn ABOVE the table: how much is there, before the
    // operator reads a row. The tiles are found by their tooltip, which is
    // unique per measurement — a bare "2" would match the row's cells too.
    await expect(page.locator('[title="Every persistent project an agent built with code_exec"]')).toContainText("1");
    await expect(page.locator('[title="What the agents wrote"]')).toContainText("2");
    await expect(
      page.locator(
        '[title="VCS internals, vendored dependencies, caches and build output — on disk, but not what an agent wrote"]',
      ),
    ).toContainText("2");

    // The row says the same three numbers the legacy card said, and opens the
    // browser.
    const projects = page.getByRole("table", { name: "The sandbox projects the agents built" });
    const row = projects.getByRole("row").filter({ hasText: project });
    await expect(row).toHaveCount(1);
    await expect(row.locator('[title="Files the agents wrote"]')).toHaveText("2");
    await expect(row.locator('[title="Files a tool left behind"]')).toHaveText("2");
    await expect(row.getByRole("button", { name: "Browse", exact: true })).toBeVisible();

    // The two journal-backed logs are the same two the legacy page carried.
    await expect(page.getByText("Sandbox executions")).toBeVisible();
    await expect(page.getByText("Blocked egress")).toBeVisible();
  });

  test("the browser folds generated files away, filters, and reads a file", async ({ page }) => {
    await openV2(page);

    const projects = page.getByRole("table", { name: "The sandbox projects the agents built" });
    await projects.getByTitle(`Browse ${project}`).click();

    // Folded away by default — a clone or an install must not bury the work.
    await expect(page.getByText("2 of 4 files")).toBeVisible();
    const files = page.getByRole("table", { name: `The files inside ${project}` });
    await expect(files.getByRole("row").filter({ hasText: "src/main.py" })).toHaveCount(1);
    await expect(files.getByRole("row").filter({ hasText: "README.md" })).toHaveCount(1);
    await expect(files.getByRole("row").filter({ hasText: ".git/config" })).toHaveCount(0);
    await expect(files.getByRole("row").filter({ hasText: "left-pad" })).toHaveCount(0);

    // The toggle reveals them; nothing is deleted or unreachable.
    await expect(page.getByText("Show generated files (2)")).toBeVisible();
    await page.getByRole("switch", { name: "Show generated files" }).click();
    await expect(page.getByText("4 of 4 files")).toBeVisible();
    await expect(files.getByRole("row").filter({ hasText: ".git/config" })).toHaveCount(1);

    // The filter narrows what is left, and the window restarts at the top.
    await page.getByRole("switch", { name: "Show generated files" }).click();
    await page.getByLabel("Filter files").fill("readme");
    await expect(page.getByText("1 of 4 files")).toBeVisible();
    await expect(files.getByRole("row").filter({ hasText: "README.md" })).toHaveCount(1);
    await expect(files.getByRole("row").filter({ hasText: "src/main.py" })).toHaveCount(0);

    // A filter that matched nothing says so, instead of drawing an empty table.
    await page.getByLabel("Filter files").fill("no-such-file");
    await expect(page.getByText("No file matches that filter.")).toBeVisible();

    // A file's content arrives under its row.
    await page.getByLabel("Filter files").fill("");
    await files.getByTitle("Show src/main.py").click();
    await expect(page.locator("pre").filter({ hasText: "hello from the e2e sandbox" })).toBeVisible();
  });

  test("a journal read that failed is reported by its own section, and the census is unaffected", async ({ page }) => {
    const warden = (url: URL) => url.pathname === "/api/warden_log";
    await page.route(warden, (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "warden log unavailable" }),
      }),
    );
    await openV2(page);

    // Exactly ONE report: the read that failed says so, and the read that
    // answered does not borrow its failure.
    await expect(page.getByText("warden log unavailable")).toHaveCount(1);
    await expect(page.getByText("Sandbox executions")).toBeVisible();
    await expect(page.getByText("Blocked egress")).toBeVisible();

    // The read above them is a different request and still answers — a page
    // that blanked everything would be reporting three failures when one
    // happened.
    await expect(page.getByRole("table", { name: "The sandbox projects the agents built" })).toBeVisible();
    await expect(page.locator('[title="What the agents wrote"]')).toContainText("2");
  });

  test("deleting a project names its blast radius, and declining changes nothing", async ({ page }) => {
    await openV2(page);

    const projects = page.getByRole("table", { name: "The sandbox projects the agents built" });
    const row = projects.getByRole("row").filter({ hasText: project });
    await row.getByRole("button", { name: "Delete project" }).click();

    // The confirmation names the target and what goes with it, before anything
    // durable changes.
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: `Delete project "${project}"?` })).toBeVisible();
    await expect(
      dialog.getByText(
        "This permanently removes the project and its 4 files from the sandbox. This cannot be undone.",
      ),
    ).toBeVisible();

    // Declining changes nothing — on screen or on disk.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row).toHaveCount(1);
    expect(fs.existsSync(path.join(projectsRoot(), project))).toBe(true);

    // Confirming removes it, and the answer is the daemon's own.
    await row.getByRole("button", { name: "Delete project" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: `Deleted "${project}"` })).toBeVisible();
    await expect(projects.getByRole("row").filter({ hasText: project })).toHaveCount(0);
    expect(fs.existsSync(path.join(projectsRoot(), project))).toBe(false);
  });
});

test.describe("Agezt Web UI — the legacy console asks the same question", () => {
  test.setTimeout(5 * 60_000);

  test("the legacy page folds the same files and opens the same confirmation", async ({ page }) => {
    await openLegacy(page);

    // The legacy page is still its own surface: cards, not a table — and the
    // same authored/generated split the V2 tiles draw.
    await expect(page.getByText("2 files · 2 generated")).toBeVisible();

    await page.getByTitle(`Browse ${project}`).first().click();
    await expect(page.getByText("2 of 4 files")).toBeVisible();
    await expect(page.getByText("src/main.py")).toBeVisible();
    await expect(page.getByText(".git/config")).toHaveCount(0);

    // The legacy chip is a hand-rolled `role="switch"` (components/ui/segmented),
    // which is exactly why the V2 row's Radix switch is the migrated form.
    await page.getByRole("switch", { name: /Show generated files \(2\)/ }).click();
    await expect(page.getByText("4 of 4 files")).toBeVisible();
    await expect(page.getByText(".git/config")).toBeVisible();

    // …but the words are the SAME object the V2 row sends, which is the point:
    // one rule, two surfaces, no second copy to drift.
    await page.getByRole("button", { name: "Delete project" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: `Delete project "${project}"?` })).toBeVisible();
    await expect(
      dialog.getByText(
        "This permanently removes the project and its 4 files from the sandbox. This cannot be undone.",
      ),
    ).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(fs.existsSync(path.join(projectsRoot(), project))).toBe(true);
  });

  test("the legacy page does not report a journal read that failed", async ({ page }) => {
    const warden = (url: URL) => url.pathname === "/api/warden_log";
    await page.route(warden, (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "warden log unavailable" }),
      }),
    );
    await openLegacy(page);

    // This is the gap V2-3e-1 closes: the legacy panel draws the failed read as
    // an empty log, so the operator is told "nothing ran" by a dead endpoint.
    await expect(page.getByText("Sandbox executions")).toBeVisible();
    await expect(page.getByText("warden log unavailable")).toHaveCount(0);
  });
});
