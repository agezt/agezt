import { test, expect, type Page } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";

// The Sandbox page against the real daemon: projects, their files, a failed log, a delete.
//
// The demo daemon never runs code, so this spec writes its own project where the daemon reads
// them, `$AGEZT_HOME/sandbox/projects/<name>`: two files an agent wrote and two a tool left.
//
// Run with `scripts/webui-e2e.sh` (boots a keyless demo daemon) or `make
// webui-e2e`; consumes `AGEZT_WEBUI_URL` from the harness like the other specs.

const WEBUI_URL = process.env.AGEZT_WEBUI_URL;
const AGEZT_HOME = process.env.AGEZT_HOME;

/** The console URL: the view's address, as an operator would bookmark it. */
function consoleUrl(hash = "#/sandbox"): string {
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

async function openConsole(page: Page) {
  await page.addInitScript(() => localStorage.setItem("agezt.setup.skipped", "1"));
  await page.goto(consoleUrl(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-view-root]", { timeout: 20_000 });
  // The row is lazy: the wrapper exists before the view does.
  await expect(page.getByRole("heading", { name: "Sandbox", level: 1 })).toBeVisible();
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

test.describe("Agezt Web UI: the Sandbox", () => {
  test.setTimeout(5 * 60_000);

  test("lists the projects and both logs", async ({ page }) => {
    await openConsole(page);
    await expect(page.locator("[data-view-root]")).toHaveAttribute("data-view", "sandbox");
    await expect(page.getByText(/^1 project, /)).toBeVisible();

    const projects = page.getByRole("list", { name: "Projects" });
    await expect(projects.getByRole("button", { name: project, exact: true })).toBeVisible();
    await expect(projects.getByText(/^2 files, 2 more left by tools, .* changed /)).toBeVisible();

    await expect(page.getByRole("heading", { name: "Programs that ran" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Connections that were stopped" })).toBeVisible();
  });

  test("the browser folds generated files away, filters, and reads a file", async ({ page }) => {
    await openConsole(page);

    const projects = page.getByRole("list", { name: "Projects" });
    await projects.getByRole("button", { name: project, exact: true }).click();

    // Folded away by default — a clone or an install must not bury the work.
    await expect(page.getByText("2 of 4 files")).toBeVisible();
    const files = page.getByRole("list", { name: `Files in ${project}` });
    await expect(files.getByRole("listitem").filter({ hasText: "src/main.py" })).toHaveCount(1);
    await expect(files.getByRole("listitem").filter({ hasText: "README.md" })).toHaveCount(1);
    await expect(files.getByRole("listitem").filter({ hasText: ".git/config" })).toHaveCount(0);
    await expect(files.getByRole("listitem").filter({ hasText: "left-pad" })).toHaveCount(0);

    // The toggle reveals them; nothing is deleted or unreachable.
    await expect(page.getByText("Show what tools left (2)")).toBeVisible();
    await page.getByRole("switch", { name: /Show what tools left/ }).click();
    await expect(page.getByText("4 of 4 files")).toBeVisible();
    await expect(files.getByRole("listitem").filter({ hasText: ".git/config" })).toHaveCount(1);

    // The filter narrows what is left, and the window restarts at the top.
    await page.getByRole("switch", { name: /Show what tools left/ }).click();
    await page.getByLabel("Search files").fill("readme");
    await expect(page.getByText("1 of 4 files")).toBeVisible();
    await expect(files.getByRole("listitem").filter({ hasText: "README.md" })).toHaveCount(1);
    await expect(files.getByRole("listitem").filter({ hasText: "src/main.py" })).toHaveCount(0);

    // A filter that matched nothing says so, instead of drawing an empty table.
    await page.getByLabel("Search files").fill("no-such-file");
    await expect(page.getByText("No file matches that filter.")).toBeVisible();

    // A file's content arrives under its row.
    await page.getByLabel("Search files").fill("");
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
    await openConsole(page);

    // Exactly ONE report: the read that failed says so, and the read that
    // answered does not borrow its failure.
    await expect(page.getByText(/warden log unavailable/)).toHaveCount(1);
    await expect(page.getByText("Programs that ran")).toBeVisible();
    await expect(page.getByText("Connections that were stopped")).toBeVisible();

    // The read above them is a different request and still answers — a page
    // that blanked everything would be reporting three failures when one
    // happened.
    await expect(page.getByRole("list", { name: "Projects" })).toBeVisible();
    await expect(page.getByText(/^2 files, 2 more left by tools/)).toBeVisible();
  });

  test("deleting a project names its blast radius, and declining changes nothing", async ({ page }) => {
    await openConsole(page);

    const projects = page.getByRole("list", { name: "Projects" });
    const row = projects.getByRole("listitem").filter({ hasText: project });
    await row.getByRole("button", { name: `Actions for project ${project}` }).click();
    await page.getByRole("menuitem", { name: "Delete project" }).click();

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
    await row.getByRole("button", { name: `Actions for project ${project}` }).click();
    await page.getByRole("menuitem", { name: "Delete project" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: `Deleted "${project}"` })).toBeVisible();
    await expect(projects.getByRole("listitem").filter({ hasText: project })).toHaveCount(0);
    expect(fs.existsSync(path.join(projectsRoot(), project))).toBe(false);
  });
});

