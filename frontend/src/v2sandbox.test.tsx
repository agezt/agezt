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

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

import { SandboxV2 } from "@/components/v2/fleet/sandbox";
import { Sandbox } from "@/features/sandbox/components/Sandbox";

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

/** Open one project's file browser, by project name. */
function browse(name: string) {
  const row = screen.getAllByRole("row").find((r) => within(r).queryByText(name));
  if (!row) throw new Error(`no row for the project ${name}`);
  fireEvent.click(within(row).getByRole("button", { name: "Browse" }));
}

describe("the V2 sandbox row", () => {
  it("says the sandbox is empty rather than showing a blank page", async () => {
    answer([]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("No sandbox projects yet")).toBeTruthy());
    // Both journal-backed logs are on the page, and each says it has nothing.
    expect(screen.getAllByText("no entries yet")).toHaveLength(2);
  });

  it("counts the projects in the page's own sentence", async () => {
    answer([CALC]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText(/1 project —/)).toBeTruthy());
    answer([CALC, NOISY]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText(/2 projects —/)).toBeTruthy());
  });

  it("prints the projects as a table whose columns say what they count", async () => {
    answer([NOISY, CALC]);
    render(withUI(<SandboxV2 />));
    const table = await screen.findByRole("table", { name: /sandbox projects the agents built/i });
    for (const column of ["Project", "Authored", "Generated", "Size", "Modified", "Actions"]) {
      expect(within(table).getByRole("columnheader", { name: column })).toBeTruthy();
    }
    const row = within(table).getAllByRole("row")[1];
    // The row is the census: 2 authored, 3 generated, and the size on disk.
    expect(within(row).getByText("repo")).toBeTruthy();
    expect(within(row).getByText("2")).toBeTruthy();
    expect(within(row).getByText("3")).toBeTruthy();
    expect(within(row).getByText("150 B")).toBeTruthy();
  });

  it("leads with the census in tiles, so the totals are read before the rows", async () => {
    answer([NOISY, CALC]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("Authored files")).toBeTruthy());
    // 2 authored in `repo` + 1 in `calc`; 3 generated; 150 + 24 bytes. Each tile
    // is found by the hint that says what it counts, so the assertion cannot
    // accidentally read a row's number.
    expect(within(screen.getByTitle("What the agents wrote")).getByText("3")).toBeTruthy();
    expect(
      within(screen.getByTitle(/VCS internals, vendored dependencies/)).getByText("3"),
    ).toBeTruthy();
    expect(
      within(screen.getByTitle("The total size of every project")).getByText("174 B"),
    ).toBeTruthy();
  });

  it("keeps the files out of the table until a project is opened", async () => {
    answer([NOISY]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("repo")).toBeTruthy());
    expect(screen.queryByText("main.py")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Browse" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Browse" }));
    await waitFor(() => expect(screen.getByText("main.py")).toBeTruthy());

    expect(screen.getByText("Show generated files (3)")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(screen.getByText(".git/config")).toBeTruthy());
    expect(screen.getByText("5 of 5 files")).toBeTruthy();
  });

  it("filters the file list", async () => {
    answer([NOISY]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("repo")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Browse" }));
    await waitFor(() => expect(screen.getByText("main.py")).toBeTruthy());

    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "readme" } });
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
    await waitFor(() => expect(screen.getByText("empty project")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "zzz" } });
    expect(screen.getByText("empty project")).toBeTruthy();

    // A filter that matches nothing is a different fact.
    browse("repo");
    await waitFor(() => expect(screen.getByText("main.py")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "zzz" } });
    expect(screen.getByText("No file matches that filter.")).toBeTruthy();

    // And a project whose every file is tool-generated says so, and names the
    // control that would show them.
    browse("clone");
    await waitFor(() =>
      expect(
        screen.getByText(
          "Every file here is tool-generated — use “Show generated files” to browse them.",
        ),
      ).toBeTruthy(),
    );
  });

  it("reveals a file's content on click, through the file endpoint", async () => {
    answer([CALC]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("calc")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Browse" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Browse" }));

    await waitFor(() => expect(screen.getByText("src/f0.py")).toBeTruthy());
    expect(screen.getByText("src/f59.py")).toBeTruthy();
    expect(screen.queryByText("src/f60.py")).toBeNull();
    expect(screen.getByText("250 of 250 files")).toBeTruthy();
    // The footer offers the next window, and says how big it is.
    expect(screen.getByRole("button", { name: "Load 60 more files" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Load 60 more files" }));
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
    expect(within(screen.getByTitle("Every persistent project an agent built with code_exec")).getByText("250")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Load 60 more projects" }));
    await waitFor(() => expect(screen.getByText("p060")).toBeTruthy());
  });

  it("deletes a project only after the operator confirms", async () => {
    answer([CALC]);
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("calc")).toBeTruthy());

    fireEvent.click(screen.getByTitle("Delete project"));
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

    fireEvent.click(screen.getByTitle("Delete project"));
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
    expect(screen.queryByText("No sandbox projects yet")).toBeNull();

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
    await waitFor(() => expect(screen.getByText("journal read failed")).toBeTruthy());
    expect(screen.getAllByText("no entries yet")).toHaveLength(1);
  });

  it("paints an exit code the daemon never recorded as a failure, not a clean run", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/sandbox") return Promise.resolve({ projects: [] });
      if (path === "/api/warden_log")
        return Promise.resolve({
          executions: [
            { seq: 1, agent: "ops", tool: "code_exec", lang: "python", exit_code: 0 },
            { seq: 2, agent: "ops", tool: "code_exec", lang: "python", exit_code: 1 },
            { seq: 3, agent: "ops", tool: "code_exec", lang: "python", exit_code: null },
          ],
          next_cursor: null,
        });
      return NO_LOGS(path);
    });
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("exit 0")).toBeTruthy());
    // `getByText` trims, so the third badge reads "exit" — the code was never
    // recorded. Its TONE is what this test is about.
    const badges = screen.getAllByText(/^exit/).map((b) => b.className);
    expect(badges).toHaveLength(3);
    expect(badges[0]).toContain("status-good");
    expect(badges[1]).toContain("status-bad");
    // No exit code at all is not a clean run — `Number(null)` is 0, and the
    // badge must not say otherwise.
    expect(badges[2]).toContain("status-bad");
  });

  it("loads the next page of a log on the daemon's own cursor", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/sandbox") return Promise.resolve({ projects: [] });
      if (path === "/api/warden_log") {
        if (params?.cursor === "c1")
          return Promise.resolve({
            executions: [{ seq: 2, agent: "ops", tool: "shell", lang: "sh", exit_code: 0 }],
            next_cursor: null,
          });
        return Promise.resolve({
          executions: [{ seq: 1, agent: "ops", tool: "code_exec", lang: "python", exit_code: 0 }],
          next_cursor: "c1",
        });
      }
      return NO_LOGS(path);
    });
    render(withUI(<SandboxV2 />));
    await waitFor(() => expect(screen.getByText("code_exec")).toBeTruthy());

    const more = screen.getByRole("button", { name: "Load 50 more" });
    await act(async () => {
      fireEvent.click(more);
    });
    await waitFor(() => expect(screen.getByText("shell")).toBeTruthy());
    expect(getJSON).toHaveBeenCalledWith("/api/warden_log", expect.objectContaining({ cursor: "c1" }));
  });
});

describe("the legacy sandbox page reads the same rules", () => {
  it("still counts authored and generated files the way the V2 row does", async () => {
    answer([NOISY]);
    render(withUI(<Sandbox />));
    await waitFor(() => expect(screen.getByText("repo")).toBeTruthy());
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText(/3 generated/)).toBeTruthy();
  });

  it("still folds the generated files away until they are asked for", async () => {
    answer([NOISY]);
    render(withUI(<Sandbox />));
    await waitFor(() => expect(screen.getByText("repo")).toBeTruthy());
    fireEvent.click(screen.getByText("repo"));

    await waitFor(() => expect(screen.getByText("main.py")).toBeTruthy());
    expect(screen.queryByText(".git/config")).toBeNull();
    expect(screen.getByText("2 of 5 files")).toBeTruthy();

    fireEvent.click(screen.getByText(/Show generated files \(3\)/));
    expect(screen.getByText(".git/config")).toBeTruthy();
    expect(screen.getByText("5 of 5 files")).toBeTruthy();
  });
});
