// @vitest-environment jsdom
// The sandbox's rules, on their own.
//
// WHAT THIS FILE IS
//
// V2-3e-1 moves the sandbox's rules out of `features/sandbox/components/
// Sandbox.tsx` and into `lib/sandbox.ts`, so the V2 row can reach them without
// importing a feature (src/boundaries.test.ts, R2). The two `isBuildNoise`
// blocks below are the legacy page's own, moved here unchanged — the rule they
// pin is the same rule, and a moved test that was also rewritten would prove
// nothing about the move.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  downloadText,
  isBuildNoise,
  sandboxCensus,
  sandboxDeleteConfirm,
  sandboxExitOk,
  sandboxFileCounts,
  sandboxFileIsCode,
  sandboxFileSentence,
  sandboxFilesEmptyReason,
  sandboxProjectSentence,
  sandboxVisibleFiles,
  type SbFile,
  type SbProject,
} from "@/lib/sandbox";

// A checked-out repo inside a sandbox project brought 500 rows of
// `.git/hooks/*.sample`, rendered for every project at once, side by side. The
// page became an unreadable wall of files no agent wrote.
describe("isBuildNoise", () => {
  it("flags VCS internals, vendored deps, caches and build output", () => {
    expect(isBuildNoise(".git/hooks/pre-commit.sample")).toBe(true);
    expect(isBuildNoise("repo/.git/config")).toBe(true);
    expect(isBuildNoise(".deps/bs4/__pycache__/css.cpython-314.pyc")).toBe(true);
    expect(isBuildNoise("node_modules/left-pad/index.js")).toBe(true);
    expect(isBuildNoise(".venv/lib/site-packages/x.py")).toBe(true);
    expect(isBuildNoise(".deps/beautifulsoup4-4.15.0.dist-info/METADATA")).toBe(true);
    expect(isBuildNoise("a/b/__pycache__/mod.cpython-314.pyc")).toBe(true);
  });

  it("leaves agent-authored files alone", () => {
    expect(isBuildNoise("add.py")).toBe(false);
    expect(isBuildNoise("src/report.md")).toBe(false);
    expect(isBuildNoise("scripts/build.sh")).toBe(false);
    // A directory merely *named* like a file extension is not noise.
    expect(isBuildNoise("git/notes.txt")).toBe(false);
  });

  it("flags a build artifact by its own extension, wherever it sits", () => {
    // Every .pyc in the fixtures above is inside __pycache__, so those cases
    // are held by the DIRECTORY rule and would still pass if the extension rule
    // were deleted. These two are the extension rule's own: a compiled artifact
    // a tool dropped somewhere the directory list does not name.
    expect(isBuildNoise("build/out.pyc")).toBe(true);
    expect(isBuildNoise("target/classes/Main.class")).toBe(true);
    expect(isBuildNoise("out/notes.md")).toBe(false);
  });

  it("flags a noise directory by its SUFFIX, not only by its whole name", () => {
    // `dist-info` and `egg-info` are why the rule matches a suffix at all: a
    // package directory is named `requests-2.31.0.dist-info`, never `dist-info`.
    // Every fixture above reaches noise through a directory that matches
    // EXACTLY (`.deps`, `.git`, `node_modules`), so without these two the whole
    // suffix half of the rule would be written down and never held.
    expect(isBuildNoise("pkg/requests-2.31.0.dist-info/METADATA")).toBe(true);
    expect(isBuildNoise("src/mylib.egg-info/PKG-INFO")).toBe(true);
  });
});

const NOISY: SbFile[] = [
  { name: "main.py", bytes: 10 },
  { name: "README.md", bytes: 20 },
  { name: ".git/config", bytes: 30 },
  { name: ".git/hooks/pre-commit.sample", bytes: 40 },
  { name: "__pycache__/main.cpython-314.pyc", bytes: 50 },
];

describe("sandboxFileCounts", () => {
  it("splits a project into what the agent wrote and what a tool left", () => {
    expect(sandboxFileCounts(NOISY)).toEqual({ authored: 2, generated: 3, total: 5 });
  });

  it("reads a project with no files at all as zero, not as a failure", () => {
    // The daemon sends `files: null` for an This project has no files.; the row must not
    // render a crash where an This project has no files. belongs.
    expect(sandboxFileCounts(null)).toEqual({ authored: 0, generated: 0, total: 0 });
    expect(sandboxFileCounts(undefined)).toEqual({ authored: 0, generated: 0, total: 0 });
    expect(sandboxFileCounts([])).toEqual({ authored: 0, generated: 0, total: 0 });
  });
});

describe("sandboxVisibleFiles", () => {
  it("folds the generated files away until they are asked for", () => {
    expect(sandboxVisibleFiles(NOISY, "", false).map((f) => f.name)).toEqual([
      "main.py",
      "README.md",
    ]);
    expect(sandboxVisibleFiles(NOISY, "", true)).toHaveLength(5);
  });

  it("filters by name, case-insensitively", () => {
    expect(sandboxVisibleFiles(NOISY, "readme", false).map((f) => f.name)).toEqual(["README.md"]);
    // A generated file is still hidden while the filter matches it.
    expect(sandboxVisibleFiles(NOISY, "config", false)).toEqual([]);
    expect(sandboxVisibleFiles(NOISY, "config", true).map((f) => f.name)).toEqual([".git/config"]);
  });

  it("matches the query exactly as typed, so a filter of spaces matches nothing", () => {
    // Trimming the query would turn " " into "no filter at all" and show every
    // file the operator was trying to narrow down.
    expect(sandboxVisibleFiles(NOISY, " ", false)).toEqual([]);
  });

  it("reads a missing file list as nothing to show", () => {
    expect(sandboxVisibleFiles(null, "", true)).toEqual([]);
  });
});

describe("sandboxFileIsCode", () => {
  it("knows source from prose", () => {
    expect(sandboxFileIsCode("add.py")).toBe(true);
    expect(sandboxFileIsCode("src/main.TS")).toBe(true);
    expect(sandboxFileIsCode("report.md")).toBe(false);
    expect(sandboxFileIsCode("notes.txt")).toBe(false);
    // A dot in a DIRECTORY does not make the file code — the extension that
    // matters is the file's own.
    expect(sandboxFileIsCode("v1.2/notes")).toBe(false);
    expect(sandboxFileIsCode("src/v1.py/notes")).toBe(false);
    expect(sandboxFileIsCode("src/v1.py/notes.py")).toBe(true);
  });
});

describe("the sentences the row prints", () => {
  it("counts projects in the operator's own words", () => {
    expect(sandboxProjectSentence(0)).toBe("0 projects");
    expect(sandboxProjectSentence(1)).toBe("1 project");
    expect(sandboxProjectSentence(2)).toBe("2 projects");
  });

  it("says how much of a project is on screen", () => {
    expect(sandboxFileSentence(2, 5)).toBe("2 of 5 files");
    expect(sandboxFileSentence(1, 1)).toBe("1 of 1 file");
    expect(sandboxFileSentence(0, 0)).toBe("0 of 0 files");
  });
});

describe("sandboxFilesEmptyReason", () => {
  it("tells an This project has no files. from an empty filter from an all-noise project", () => {
    expect(sandboxFilesEmptyReason(0, "")).toBe("This project has no files.");
    expect(sandboxFilesEmptyReason(5, "zzz")).toBe("No file matches that filter.");
    expect(sandboxFilesEmptyReason(5, "")).toBe(
      "Tools made every file here. Turn on “Show what tools left” to see them.",
    );
  });
});

describe("sandboxCensus", () => {
  it("adds the projects up into the numbers the tiles show", () => {
    const projects: SbProject[] = [
      {
        name: "repo",
        files: NOISY,
        file_count: 5,
        total_bytes: 150,
        modified_unix: 1,
      },
      {
        name: "calc",
        files: [{ name: "add.py", bytes: 24 }],
        file_count: 1,
        total_bytes: 24,
        modified_unix: 2,
      },
    ];
    expect(sandboxCensus(projects)).toEqual({
      projects: 2,
      authored: 3,
      generated: 3,
      bytes: 174,
    });
  });

  it("answers zero for a daemon that built nothing", () => {
    expect(sandboxCensus([])).toEqual({ projects: 0, authored: 0, generated: 0, bytes: 0 });
  });
});

describe("sandboxExitOk", () => {
  it("reads a clean exit from the number and from its string form", () => {
    expect(sandboxExitOk(0)).toBe(true);
    expect(sandboxExitOk("0")).toBe(true);
  });

  it("refuses everything that is not a clean exit", () => {
    expect(sandboxExitOk(1)).toBe(false);
    expect(sandboxExitOk("2")).toBe(false);
    // A code the row cannot read is not a clean run — an unreadable exit code
    // must not be painted green.
    expect(sandboxExitOk(undefined)).toBe(false);
    expect(sandboxExitOk(null)).toBe(false);
    expect(sandboxExitOk("")).toBe(false);
    expect(sandboxExitOk("boom")).toBe(false);
  });
});

describe("sandboxDeleteConfirm", () => {
  it("names the project and the files that die with it", () => {
    const one = sandboxDeleteConfirm({
      name: "calc",
      files: [],
      file_count: 1,
      total_bytes: 4,
      modified_unix: 1,
    });
    expect(one).toEqual({
      title: 'Delete project "calc"?',
      message:
        "This permanently removes the project and its 1 file from the sandbox. This cannot be undone.",
      confirmLabel: "Delete",
      danger: true,
    });

    // The count is the whole point: a project is a directory, and deleting it
    // takes every file in it.
    const many = sandboxDeleteConfirm({
      name: "repo",
      files: [],
      file_count: 4,
      total_bytes: 9,
      modified_unix: 1,
    });
    expect(many.message).toBe(
      "This permanently removes the project and its 4 files from the sandbox. This cannot be undone.",
    );
  });
});

describe("downloadText", () => {
  const created: string[] = [];
  const revoked: string[] = [];
  let clicked = 0;

  beforeEach(() => {
    created.length = 0;
    revoked.length = 0;
    clicked = 0;
    // jsdom implements neither half of the object-URL pair.
    (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = vi.fn(
      () => "blob:mock",
    );
    (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = vi.fn((u) => {
      revoked.push(u);
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked++;
      created.push(this.download);
      expect(this.href).toBe("blob:mock");
      expect(this.isConnected).toBe(true);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("saves the text under the file's own name and cleans up after itself", () => {
    downloadText("add.py", "def add(a,b): return a+b");
    expect(clicked).toBe(1);
    expect(created).toEqual(["add.py"]);
    // The anchor is removed from the document and the object URL is revoked —
    // a download that leaves either behind leaks for the life of the page.
    expect(document.querySelector("a")).toBeNull();
    expect(revoked).toEqual(["blob:mock"]);
  });
});
