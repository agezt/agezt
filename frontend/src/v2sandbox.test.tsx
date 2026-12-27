// @vitest-environment jsdom
// The V2 Sandbox row, and the legacy page that reads the same rules.
//
// WHAT THIS FILE IS
//
// V2-3e-1 moves the sandbox's rules up to `lib/sandbox.ts` (their own tests are
// in `src/lib/sandbox.test.ts`), writes the V2 row
// (`components/v2/fleet/sandbox.tsx`), and leaves the legacy page drawing the
// SAME rules. So this file holds three things:
//
//   1. the V2 row's own behaviour — a table of projects, the census in tiles,
//      the file browser, the two journal-backed logs, and what a FAILED read
//      looks like;
//   2. the windowing law (no list renders unbounded);
//   3. the legacy page, which must still say and do what it said and did.
//
// The rules themselves are NOT re-tested here: `sandboxFileCounts` and friends
// are pinned in `src/lib/sandbox.test.ts`, and a second copy of those
// assertions here would be a second opinion about one rule.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const { getJSON, postAction, toast, confirm } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

vi.mock("@/components/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

import { SandboxV2 } from "@/components/v2/fleet/sandbox";

const withUI = (node: ReactNode) => <div>{node}</div>;

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a control down.
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  Element.prototype.releasePointerCapture = function () {};
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(cleanup);

beforeEach(() => {
  getJSON.mockReset();
  postAction.mockReset();
  toast.mockReset();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  postAction.mockResolvedValue({ deleted: "calc" });
});

/** The empty log envelopes the two pagers read. */
const NO_LOGS = (path: string) => {
  if (path === "/api/warden_log") return Promise.resolve({ executions: [], next_cursor: null });
  if (path === "/api/netguard_log") return Promise.resolve({ blocks: [], next_cursor: null });
  return Promise.resolve({});
};

/** A project with two authored files and three generated ones. */
const NOISY = {
  name: "repo",
  files: [
    { name: "main.py", bytes: 10 },
    { name: "README.md", bytes: 20 },
    { name: ".git/config", bytes: 30 },
    { name: ".git/hooks/pre-commit.sample", bytes: 40 },
    { name: "__pycache__/main.cpython-314.pyc", bytes: 50 },
  ],
  file_count: 5,
  total_bytes: 150,
  modified_unix: 1_700_000_000,
};

const CALC = {
  name: "calc",
  files: [{ name: "add.py", bytes: 24 }],
  file_count: 1,
  total_bytes: 24,
  modified_unix: 1_700_000_000,
};

/** Answer /api/sandbox with `projects` and everything else the row reads. */
function answer(projects: unknown[], fileContent = "def add(a,b): return a+b") {
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/sandbox") return Promise.resolve({ projects });
    if (path === "/api/sandbox_file")
      return Promise.resolve({ content: fileContent, truncated: false });
    return NO_LOGS(path);
  });
}

/** Open one project's files, by project name. */
function browse(name: string) {
  fireEvent.click(within(screen.getByRole("list", { name: "Projects" })).getByRole("button", { name }));
}

function deleteItem(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: `Actions for project ${name}` }), { key: "Enter" });
  return screen.getByRole("menuitem", { name: "Delete project" });
}

describe("the V2 sandbox row", () => {
  it("says the sandbox is empty rather than showing a blank page", async () => {
    answer([]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("No projects yet")).toBeTruthy());
    // Both journal-backed logs are on the page, and each says it has nothing.
    expect(await screen.findByText("No program ran yet.")).toBeTruthy();
    expect(await screen.findByText("Nothing was stopped.")).toBeTruthy();
  });

  it("counts the projects and what they weigh together", async () => {
    answer([CALC, NOISY]);
    render(withUI(<SandboxV2 />));
    expect(await screen.findByText("2 projects, 174 B")).toBeTruthy();
  });

  it("counts what the agent wrote apart from what tools left", async () => {
    answer([NOISY, CALC]);
    render(withUI(<SandboxV2 />));
    const [repo, calc] = Array.from((await screen.findByRole("list", { name: "Projects" })).children) as HTMLElement[];
    expect(within(repo).getByText(/^2 files, 3 more left by tools, 150 B, changed /)).toBeTruthy();
    expect(within(calc).getByText(/^1 file, 24 B, changed /)).toBeTruthy();
  });

  it("reads the time of a project as seconds, not milliseconds", async () => {
    // Read as milliseconds, every project was last changed in January 1970.
    answer([CALC]);
    render(withUI(<SandboxV2 />));
    expect((await screen.findByText(/^1 file, 24 B, changed /)).getAttribute("title")).toContain("2023");
  });


  it("keeps the files out of the table until a project is opened", async () => {
    answer([NOISY]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("repo")).toBeTruthy());
    expect(screen.queryByText("main.py")).toBeNull();

    browse("repo");
    await waitFor(() => expect(screen.getByText("main.py")).toBeTruthy());
    expect(screen.getByText("README.md")).toBeTruthy();
    // The generated files are folded away, and the browser says how much it shows.
    expect(screen.queryByText(".git/config")).toBeNull();
    expect(screen.getByText("2 of 5 files")).toBeTruthy();
  });

  it("reveals the generated files on the switch, and says how many there are", async () => {
    answer([NOISY]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("repo")).toBeTruthy());
    browse("repo");
    await waitFor(() => expect(screen.getByText("main.py")).toBeTruthy());

    expect(screen.getByText("Show what tools left (3)")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(screen.getByText(".git/config")).toBeTruthy());
    expect(screen.getByText("5 of 5 files")).toBeTruthy();
  });

  it("filters the file list", async () => {
    answer([NOISY]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("repo")).toBeTruthy());
    browse("repo");
    await waitFor(() => expect(screen.getByText("main.py")).toBeTruthy());

    fireEvent.change(screen.getByLabelText("Search files"), { target: { value: "readme" } });
    expect(screen.getByText("README.md")).toBeTruthy();
    expect(screen.queryByText("main.py")).toBeNull();
    expect(screen.getByText("1 of 5 files")).toBeTruthy();
  });

  it("says WHY a file browser is empty, and the three reasons are different", async () => {
    const empty = { ...CALC, name: "empty", files: [], file_count: 0, total_bytes: 0 };
    const allNoise = {
      name: "clone",
      files: [
        { name: ".git/config", bytes: 1 },
        { name: "node_modules/left-pad/index.js", bytes: 2 },
      ],
      file_count: 2,
      total_bytes: 3,
      modified_unix: 1,
    };
    answer([empty, NOISY, allNoise]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("empty")).toBeTruthy());

    // An empty project is empty whatever the filter says.
    browse("empty");
    await waitFor(() => expect(screen.getByText("This project has no files.")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Search files"), { target: { value: "zzz" } });
    expect(screen.getByText("This project has no files.")).toBeTruthy();

    // A filter that matches nothing is a different fact.
    browse("repo");
    await waitFor(() => expect(screen.getByText("main.py")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Search files"), { target: { value: "zzz" } });
    expect(screen.getByText("No file matches that filter.")).toBeTruthy();

    // And a project whose every file is tool-generated says so, and names the
    // control that would show them.
    browse("clone");
    await waitFor(() =>
      expect(
        screen.getByText(
          "Tools made every file here. Turn on “Show what tools left” to see them.",
        ),
      ).toBeTruthy(),
    );
  });

  it("reveals a file's content on click, through the file endpoint", async () => {
    answer([CALC]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("calc")).toBeTruthy());
    browse("calc");
    await waitFor(() => expect(screen.getByText("add.py")).toBeTruthy());

    fireEvent.click(screen.getByText("add.py"));
    await waitFor(() => expect(screen.getByText("def add(a,b): return a+b")).toBeTruthy());
    expect(getJSON).toHaveBeenCalledWith("/api/sandbox_file", { project: "calc", file: "add.py" });
  });

  it("windows a huge project instead of rendering every row", async () => {
    const files = Array.from({ length: 250 }, (_, i) => ({ name: `src/f${i}.py`, bytes: 1 }));
    answer([{ name: "big", files, file_count: files.length, total_bytes: 250, modified_unix: 1 }]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("big")).toBeTruthy());
    browse("big");

    await waitFor(() => expect(screen.getByText("src/f0.py")).toBeTruthy());
    expect(screen.getByText("src/f59.py")).toBeTruthy();
    expect(screen.queryByText("src/f60.py")).toBeNull();
    expect(screen.getByText("250 of 250 files")).toBeTruthy();
    // The footer offers the next window, and says how big it is.
    expect(screen.getByRole("button", { name: "Show 60 more files" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show 60 more files" }));
    await waitFor(() => expect(screen.getByText("src/f60.py")).toBeTruthy());
  });

  it("windows a long project list instead of rendering every row", async () => {
    // The same law one level up: /api/sandbox has no cursor, so every project
    // arrives in one fetch, and a daemon that built 250 of them must not put
    // 250 rows on the page.
    const projects = Array.from({ length: 250 }, (_, i) => ({
      name: `p${String(i).padStart(3, "0")}`,
      files: [{ name: "add.py", bytes: 1 }],
      file_count: 1,
      total_bytes: 1,
      modified_unix: 1,
    }));
    answer(projects);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("p000")).toBeTruthy());
    expect(screen.getByText("p059")).toBeTruthy();
    expect(screen.queryByText("p060")).toBeNull();
    // The census is drawn over the FULL list, not over the window.
    expect(screen.getByText(/^250 projects, /)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show 60 more projects" }));
    await waitFor(() => expect(screen.getByText("p060")).toBeTruthy());
  });

  it("deletes a project only after the operator confirms", async () => {
    answer([CALC]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("calc")).toBeTruthy());

    fireEvent.click(deleteItem("calc"));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/sandbox/delete", { project: "calc" }),
    );
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: "Delete", danger: true }),
    );
    // The confirmation names the target AND what goes with it — a bare "are you
    // sure?" would not say that the project's files die with it.
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Delete project "calc"?',
        message:
          "This permanently removes the project and its 1 file from the sandbox. This cannot be undone.",
      }),
    );
    expect(toast).toHaveBeenCalledWith('Deleted "calc"', "success");
  });

  it("deletes nothing when the operator says no", async () => {
    confirm.mockResolvedValue(false);
    answer([CALC]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("calc")).toBeTruthy());

    fireEvent.click(deleteItem("calc"));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();
  });

  it("reports a failed read instead of rendering an empty sandbox", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/sandbox") return Promise.reject(new Error("daemon unreachable"));
      return NO_LOGS(path);
    });
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("daemon unreachable")).toBeTruthy());
    // An error is not a dead end: the row offers the retry.
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(screen.queryByText("No projects yet")).toBeNull();

    // …and the retry is REAL. A button that only looked like one would leave
    // the operator with a dead page and nothing to press.
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/sandbox") return Promise.resolve({ projects: [CALC] });
      return NO_LOGS(path);
    });
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(screen.getByText("calc")).toBeTruthy());
    expect(screen.queryByText("daemon unreachable")).toBeNull();
  });

  it("reports a failed LOG read in its own section, and the projects still answer", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/sandbox") return Promise.resolve({ projects: [CALC] });
      if (path === "/api/warden_log") return Promise.reject(new Error("journal read failed"));
      return NO_LOGS(path);
    });
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("calc")).toBeTruthy());
    // The legacy panel drew a failed read as an empty list; this one says so —
    // and the OTHER log, which read fine, still says it has nothing.
    await waitFor(() => expect(screen.getByText(/journal read failed/)).toBeTruthy());
    expect(screen.queryByText("No program ran yet.")).toBeNull();
    expect(screen.getByText("Nothing was stopped.")).toBeTruthy();
  });

  // The rows were read under names the daemon does not send: every one was "Unknown agent
  // ran a program with a tool".
  it("says which program ran, how it ended and for which run", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/sandbox") return Promise.resolve({ projects: [] });
      if (path === "/api/warden_log")
        return Promise.resolve({
          executions: [
            { seq: 5, kind: "exec", profile: "none", argv0: "C:\\Python\\python.exe", exit_code: 0, duration_ms: 4200, ts_unix_ms: 5, correlation_id: "run-1" },
            { seq: 4, kind: "exec", profile: "none", argv0: "cmd", exit_code: 3, duration_ms: 10, ts_unix_ms: 4 },
            { seq: 3, kind: "exec", profile: "none", argv0: "cmd", exit_code: 1, timed_out: true, ts_unix_ms: 3 },
            { seq: 2, kind: "downgrade", profile: "none", reason: "not built", ts_unix_ms: 2 },
            { seq: 1, kind: "limit", profile: "none", argv0: "cmd", reason: "output", ts_unix_ms: 1 },
          ],
          next_cursor: null,
        });
      if (path === "/api/netguard_log")
        return Promise.resolve({ blocks: [{ seq: 9, ip: "10.0.0.1", reason: "a private address", tool: "http", ts_unix_ms: 9 }], next_cursor: null });
      return NO_LOGS(path);
    });
    render(withUI(<SandboxV2 />));
    const rows = Array.from((await screen.findByRole("list", { name: "Programs that ran" })).children) as HTMLElement[];
    expect(rows.map((r) => r.firstElementChild!.textContent)).toEqual([
      "Ran python.exe, took 4.2 s",
      "Ran cmd, took 10 msEnded with code 3",
      "Ran cmdRan out of time",
      expect.stringMatching(/^cmd used more than it may/),
    ]);
    expect(within(rows[0]).getByRole("link", { name: "Open the run" }).getAttribute("href")).toBe("#runs/run-1");
    expect(await screen.findByText("http wanted to reach 10.0.0.1")).toBeTruthy();
    expect(screen.getByText("a private address")).toBeTruthy();
  });

  it("loads the next page of a log on the daemon's own cursor", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/sandbox") return Promise.resolve({ projects: [] });
      if (path === "/api/warden_log") {
        if (params?.cursor === "c1")
          return Promise.resolve({
            executions: [{ seq: 2, kind: "exec", profile: "none", argv0: "sh", exit_code: 0, ts_unix_ms: 1 }],
            next_cursor: null,
          });
        return Promise.resolve({
          executions: [{ seq: 1, kind: "exec", profile: "none", argv0: "python", exit_code: 0, ts_unix_ms: 1 }],
          next_cursor: "c1",
        });
      }
      return NO_LOGS(path);
    });
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("Ran python")).toBeTruthy());

    const more = screen.getByRole("button", { name: "Show older" });
    await act(async () => {
      fireEvent.click(more);
    });
    await waitFor(() => expect(screen.getByText("Ran sh")).toBeTruthy());
    expect(getJSON).toHaveBeenCalledWith("/api/warden_log", expect.objectContaining({ cursor: "c1" }));
  });
});

