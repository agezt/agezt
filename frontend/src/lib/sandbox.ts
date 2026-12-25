// The sandbox's rules, in one place.
//
// WHY THIS EXISTS
//
// The Sandbox row answers one question — what did the agents BUILD? — and
// answering it needs a handful of rules: which files an agent actually wrote,
// which of them the operator is looking at right now, and what the row says
// about them. The legacy page owned every one of those rules inside its own
// component, which is exactly the shape the V2 layer cannot migrate
// (src/boundaries.test.ts, R2: the shared layer may not import a feature).
//
// So the rules live here, and BOTH surfaces read them: the V2 row
// (`components/v2/fleet/sandbox.tsx`) and the legacy page
// (`features/sandbox/components/Sandbox.tsx`), which the console still serves
// while the V2 flag is off. One copy of the rules, two renderings — the same
// discipline every migrated row in this repo follows.
import type {
  SandboxListResponseProjectsItem,
  SandboxListResponseProjectsItemFilesItem,
} from "@/app/api/types.generated";

/** One file inside a project, as the Sandbox surfaces read it. */
export type SbFile = {
  name: SandboxListResponseProjectsItemFilesItem["name"];
  bytes: SandboxListResponseProjectsItemFilesItem["bytes"];
};

/** One sandbox project, as the Sandbox surfaces read it. */
export type SbProject = {
  name: SandboxListResponseProjectsItem["name"];
  files: SandboxListResponseProjectsItem["files"];
  file_count: SandboxListResponseProjectsItem["file_count"];
  total_bytes: SandboxListResponseProjectsItem["total_bytes"];
  modified_unix: SandboxListResponseProjectsItem["modified_unix"];
};

// SANDBOX_PROJECT_WINDOW / SANDBOX_FILE_WINDOW are the same guard both surfaces
// keep: /api/sandbox has no cursor, so every project and every file arrives in
// one fetch, and no list renders unbounded. A checked-out repo brought 500 rows
// of `.git/hooks/*.sample`, five projects at once, and the page became an
// unreadable wall. One pair of numbers, so the two surfaces cannot disagree
// about what "unbounded" means.
export const SANDBOX_PROJECT_WINDOW = 60;
export const SANDBOX_FILE_WINDOW = 60;

// NOISE_DIR / NOISE_EXT describe files that exist because a tool put them there,
// not because an agent wrote them: VCS internals, vendored dependencies, caches
// and build output. They are hidden by default — this row's job is to show what
// the agents BUILT, and a pip install or a git clone otherwise buries it. The
// toggle reveals them; nothing is deleted or unreachable.
const NOISE_DIR = [
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "__pycache__",
  ".deps",
  ".venv",
  "venv",
  "site-packages",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
  ".cache",
  "dist-info",
  "egg-info",
];
const NOISE_EXT = [".pyc", ".pyo", ".pyd", ".class", ".o", ".so.tmp"];

/**
 * Whether a project-relative path is tool-generated rather than agent-authored.
 *
 * Only the DIRECTORY segments are matched against NOISE_DIR, so a file named
 * `git/notes.txt` is authored work while `.git/config` is not — a directory
 * merely named like a noise word is not noise.
 */
export function isBuildNoise(path: string): boolean {
  const segments = path.split("/");
  // The final segment is the file name; every earlier one is a directory.
  for (const seg of segments.slice(0, -1)) {
    if (NOISE_DIR.some((d) => seg === d || seg.endsWith(d))) return true;
  }
  const name = segments[segments.length - 1] || "";
  return NOISE_EXT.some((e) => name.endsWith(e));
}

/**
 * How a project's files split: what the agent wrote, and what a tool left.
 *
 * The row leads with the authored count because that is the number the
 * operator came for; the generated count is the size of the noise the toggle
 * hides.
 */
export function sandboxFileCounts(files: SbFile[] | null | undefined): {
  authored: number;
  generated: number;
  total: number;
} {
  const all = files ?? [];
  let authored = 0;
  for (const f of all) if (!isBuildNoise(f.name)) authored++;
  return { authored, generated: all.length - authored, total: all.length };
}

/**
 * The files a project browser shows: the noise folded away unless asked for,
 * and the query applied.
 *
 * The query is matched EXACTLY as typed (case-insensitively, no trimming), so
 * a filter that is all spaces matches nothing rather than everything.
 */
export function sandboxVisibleFiles(
  files: SbFile[] | null | undefined,
  query: string,
  showNoise: boolean,
): SbFile[] {
  return (files ?? []).filter((f) => {
    if (!showNoise && isBuildNoise(f.name)) return false;
    return !query || f.name.toLowerCase().includes(query.toLowerCase());
  });
}

/** Whether a file is source code (it gets the code icon) or text. */
export function sandboxFileIsCode(name: string): boolean {
  return /\.(py|js|ts|tsx|jsx|json|sh|go|rs|rb|java|c|cpp|h|css|html|toml|yaml|yml)$/i.test(name);
}

/** The page's own sentence about how many projects exist. */
export function sandboxProjectSentence(count: number): string {
  return `${count} project${count === 1 ? "" : "s"}`;
}

/** The browser's sentence about how much of a project is on screen. */
export function sandboxFileSentence(visible: number, total: number): string {
  return `${visible} of ${total} file${total === 1 ? "" : "s"}`;
}

/**
 * Why a project's file browser shows nothing.
 *
 * The three answers are different facts — the project is empty, the filter
 * matched nothing, or every file is tool-generated — and a row that printed one
 * sentence for all three would send the operator looking for the wrong thing.
 */
export function sandboxFilesEmptyReason(fileCount: number, query: string): string {
  if (fileCount === 0) return "This project has no files.";
  if (query) return "No file matches that filter.";
  return "Tools made every file here. Turn on “Show what tools left” to see them.";
}

/** The census the tiles above the table are drawn from. */
export function sandboxCensus(projects: SbProject[]): {
  projects: number;
  authored: number;
  generated: number;
  bytes: number;
} {
  let authored = 0;
  let generated = 0;
  let bytes = 0;
  for (const p of projects) {
    const counts = sandboxFileCounts(p.files);
    authored += counts.authored;
    generated += counts.generated;
    bytes += p.total_bytes ?? 0;
  }
  return { projects: projects.length, authored, generated, bytes };
}

/**
 * Whether a sandbox execution exited cleanly.
 *
 * The daemon sends the exit code as a JSON number, and the log row is read
 * defensively: a string "0" is a clean run too. A code that is NOT a number is
 * not a clean run — and that includes the two values `Number()` silently
 * coerces to zero. `Number(null)` and `Number("")` are both `0`, so the
 * obvious spelling of this rule painted an execution whose exit code was never
 * recorded as green, which is the one thing the badge exists to tell the
 * operator.
 */
export function sandboxExitOk(exit: unknown): boolean {
  if (exit === null || exit === undefined || exit === "") return false;
  const code = typeof exit === "number" ? exit : Number(exit);
  return !Number.isNaN(code) && code === 0;
}

/**
 * The confirmation a project delete asks for — ONE object, both surfaces.
 *
 * The sentence names the target and how many files die with it, because a bare
 * "are you sure?" does not say that the project's files go too. It is built
 * here rather than in either surface for the same reason as the rules above: a
 * second copy is a second sentence that can drift.
 */
export function sandboxDeleteConfirm(p: SbProject): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: `Delete project "${p.name}"?`,
    message: `This permanently removes the project and its ${p.file_count} file${p.file_count === 1 ? "" : "s"} from the sandbox. This cannot be undone.`,
    confirmLabel: "Delete",
    danger: true,
  };
}

/**
 * Save text content to a file via a transient object URL — lets the operator
 * grab an artifact an agent built without leaving the browser.
 *
 * It lives here rather than in either surface because both offer the download,
 * and a second copy would be a second implementation of the same side effect.
 */
export function downloadText(name: string, text: string): void {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
