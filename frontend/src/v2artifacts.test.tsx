// @vitest-environment jsdom
// The V2 Artifacts row — Knowledge › Data & Files › `artifacts` — and the two
// shared pieces the legacy page opens too.
//
// WHAT THIS FILE IS
//
// V2-3f-4 is the fourth slice of Knowledge: it moves the Artifacts surface
// (`components/v2/knowledge/artifacts.tsx`) and the two pieces that were
// trapped inside the legacy feature — the preview dialog
// (`artifacts-viewer.tsx`) and the 3-pane file manager
// (`artifacts-workspace.tsx`) — onto the V2 layer, and moves the gallery's
// rules UP into `lib/artifacts.ts` (R2: the V2 layer may not import a feature).
//
// So this file pins:
//
//   - the V2 gallery: its read, its chip row with live counts, the category
//     sections, the run-outputs toggle, the search, the 60-card window, the
//     Collect flows, the delete flow;
//   - the shared preview dialog: metadata column, fullscreen, download,
//     sandboxed HTML, pretty JSON, Markdown, Monaco, pictures, PDF, the
//     preview cap, the HTTP failure and the path-only file manager jump;
//   - the shared 3-pane workspace: the WAI-ARIA tree, the folder list, the
//     filter, the detail pane's fetch/cap/binary/unsafe branches and the
//     download;
//   - the wiring: `App.tsx` renders ArtifactsV2 under `?v2=1`, the legacy
//     shell keeps its page, and both read the one copy of the rules.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";

const { getJSON, postAction, toast, confirm, filesState } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
  filesState: {
    trees: new Map<
      string,
      {
        data: {
          root: string;
          nodes: Array<{ name: string; path: string; type: string; size?: number; modified_ms?: number }>;
        } | null;
        error?: string | null;
        loading?: boolean;
      }
    >(),
    reload: vi.fn(),
    isSafe: vi.fn((_p: string) => true),
    fetchFileBlob: vi.fn(),
  },
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
  authHeaders: () => new Headers({ Authorization: "Bearer test-token" }),
  HTTPError: class HTTPError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

// The file tree is mocked so the workspace renders a deterministic tree with
// no network; `rawFileURL`/`basename`/`parentPath` stay real.
vi.mock("@/lib/files", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/files")>();
  return {
    ...actual,
    useFileTree: (path: string) => {
      const st = filesState.trees.get(path);
      return st
        ? { data: st.data, error: st.error ?? null, loading: st.loading ?? false, reload: filesState.reload }
        : { data: { root: path, nodes: [] }, error: null, loading: false, reload: filesState.reload };
    },
    isPathSafe: (p: string) => filesState.isSafe(p),
    fetchFileBlob: (p: string) => filesState.fetchFileBlob(p),
  };
});

vi.mock("@monaco-editor/react", () => ({
  __esModule: true,
  loader: { config: vi.fn() },
  Editor: (props: { language?: string; value?: string }) => (
    <div data-testid="monaco-editor" data-lang={props.language || ""}>
      {props.value}
    </div>
  ),
}));

import { ArtifactsV2 } from "@/components/v2/knowledge/artifacts";
import { ArtifactsWorkspace } from "@/components/v2/knowledge/artifacts-workspace";
import { humanSize, previewMaxBytes, type ArtifactEntry } from "@/lib/artifacts";
import type { FileNode } from "@/lib/files";

// ───────────────────────────── the fixtures ─────────────────────────────

const entry = (over: Partial<ArtifactEntry>): ArtifactEntry => ({ id: "e", ref: "r", ...over });

const ENTRIES: ArtifactEntry[] = [
  entry({
    id: "i1",
    ref: "ref-i1",
    name: "photo.png",
    mime: "image/png",
    kind: "image",
    size: 2048,
    source: "telegram",
    sender: "ersin",
    created_ms: 1000,
    caption: "A photo",
  }),
  entry({ id: "s1", ref: "ref-s1", name: "chart.svg", mime: "image/svg+xml", size: 100 }),
  entry({
    id: "h1",
    ref: "notes/report.html",
    name: "report.html",
    mime: "text/html",
    size: 300,
    source: "agent",
    created_ms: 2000,
  }),
  entry({ id: "m1", ref: "ref-m1", name: "notes.md", mime: "text/markdown", size: 400 }),
  entry({ id: "j1", ref: "notes/data.json", name: "data.json", mime: "application/json", size: 500 }),
  entry({ id: "c1", ref: "ref-c1", name: "main.go", mime: "text/plain", size: 600 }),
  entry({ id: "p1", ref: "ref-p1", name: "doc.pdf", mime: "application/pdf", size: 700 }),
  entry({ id: "t1", ref: "ref-t1", name: "notes.txt", mime: "text/plain", size: 10 }),
  entry({ id: "b1", ref: "ref-b1", name: "blob.bin", mime: "application/octet-stream", size: 800 }),
];

// A run byproduct (offloaded tool output) — hidden from the gallery by default.
const RUN_ENTRY = entry({
  id: "run1",
  ref: "ref-run1",
  name: "run-output.txt",
  mime: "text/plain",
  kind: "tool-output",
  source: "run",
  size: 50,
});

const CATEGORY_LABELS = ["Images", "SVG", "HTML", "Markdown", "JSON", "Code", "PDF", "Text", "Other"];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function serve(entries: ArtifactEntry[]) {
  getJSON.mockResolvedValue({ count: entries.length, entries });
}

// The daemon's file-tree row, derived from the browser view instead of naming
// its fields by hand (the payloadtypes ratchet reads this file too).
type NodeRow = Pick<FileNode, "name" | "path" | "type" | "size" | "modified_ms">;

function setTree(path: string, data: NodeRow[] | null, extra: { error?: string | null; loading?: boolean } = {}) {
  filesState.trees.set(path, { data: data === null ? null : { root: path, nodes: data }, ...extra });
}

function seedTrees() {
  filesState.trees.clear();
  setTree("", [
    { name: "notes", path: "notes", type: "dir", size: 0, modified_ms: 1000 },
    { name: "scratch.txt", path: "scratch.txt", type: "file", size: 128, modified_ms: 2000 },
    { name: "raw.bin", path: "raw.bin", type: "file", size: 64, modified_ms: 3000 },
    { name: "big.log", path: "big.log", type: "file", size: 2097153, modified_ms: 2500 },
  ]);
  setTree("notes", [
    { name: "deep", path: "notes/deep", type: "dir", size: 0, modified_ms: 1000 },
    { name: "README.md", path: "notes/README.md", type: "file", size: 320, modified_ms: 4000 },
    { name: "report.html", path: "notes/report.html", type: "file", size: 300, modified_ms: 4500 },
  ]);
  setTree("notes/deep", []);
}

function textResponse(body: string, headers: Record<string, string> = {}, ok = true, status = 200) {
  return {
    ok,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    text: vi.fn(async () => body),
    blob: vi.fn(async () => new Blob([body], { type: "text/plain" })),
  } as unknown as Response;
}

function installFetch(fn: (input: unknown) => Promise<Response>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(fn as unknown as typeof fetch);
}

let fetchSpy: ReturnType<typeof installFetch>;

function chips() {
  return screen.getByRole("group", { name: "Filter artifacts by type" });
}

function chip(label: string) {
  return within(chips()).getByText(label).closest("button") as HTMLButtonElement;
}

beforeAll(() => {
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

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  getJSON.mockReset();
  serve(ENTRIES);
  postAction.mockReset();
  postAction.mockResolvedValue({});
  toast.mockReset();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  filesState.reload.mockReset();
  filesState.isSafe.mockReset();
  filesState.isSafe.mockImplementation(() => true);
  filesState.fetchFileBlob.mockReset();
  seedTrees();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-artifact");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  fetchSpy = installFetch(() => Promise.resolve(textResponse("preview")));
});

// ───────────────────────────── the gallery ─────────────────────────────

describe("ArtifactsV2 — the gallery", () => {
  it("draws the page, the chip row with live counts, the category sections and the tiles", async () => {
    render(<ArtifactsV2 />);

    expect(screen.getByRole("heading", { level: 1, name: "Artifacts & Files" })).toBeTruthy();
    expect(await screen.findByText("9 produced")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith("/api/artifacts");

    expect(chip("All").getAttribute("aria-pressed")).toBe("true");
    expect(chip("All").textContent).toBe("All9");
    for (const label of CATEGORY_LABELS) {
      expect(chip(label).textContent, label).toBe(`${label}1`);
      expect(chip(label).getAttribute("aria-pressed"), label).toBe("false");
    }
    for (const label of CATEGORY_LABELS) {
      expect(screen.getByText(`${label} (1)`), label).toBeTruthy();
    }
    // A picture renders as a picture; everything else shows its name on a tile.
    expect(await screen.findByAltText("A photo")).toBeTruthy();
    expect(screen.getByText("report.html")).toBeTruthy();
    expect(screen.getByTitle("report.html")).toBeTruthy();
    // The gallery fits in one window: no footer and no end marker.
    expect(screen.queryByRole("button", { name: /Load .* more artifacts/ })).toBeNull();
    expect(screen.queryByText("— end of artifacts —")).toBeNull();
    expect(screen.getByTitle("Collect stale files (older than 30 days)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload artifacts" })).toBeTruthy();
  });

  it("hides offloaded run outputs by default and reveals them through the toggle", async () => {
    serve([...ENTRIES, RUN_ENTRY]);
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    expect(screen.queryByTitle("run-output.txt")).toBeNull();
    expect(screen.getByText("Show run outputs (1)").closest("button")!.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(screen.getByText("Show run outputs (1)"));
    expect(await screen.findByTitle("run-output.txt")).toBeTruthy();
    expect(screen.getByText("10 produced")).toBeTruthy();
    expect(screen.getByText("Text (2)")).toBeTruthy();
    expect(screen.getByText("Hide run outputs (1)").closest("button")!.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByText("Hide run outputs (1)"));
    expect(screen.queryByTitle("run-output.txt")).toBeNull();
    expect(screen.getByText("9 produced")).toBeTruthy();
  });

  it("shows the only-run-outputs empty state naming the hidden count, singular", async () => {
    serve([RUN_ENTRY]);
    render(<ArtifactsV2 />);

    expect(await screen.findByText("No artifacts — only run outputs")).toBeTruthy();
    expect(
      screen.getByText("1 offloaded run/tool output is hidden. Use “Show run outputs” above to browse them."),
    ).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Filter artifacts by type" })).toBeNull();
    expect(screen.queryByText("Nothing matches the search.")).toBeNull();
    expect(screen.getByText("Show run outputs (1)")).toBeTruthy();

    fireEvent.click(screen.getByText("Show run outputs (1)"));
    expect(await screen.findByTitle("run-output.txt")).toBeTruthy();
    expect(screen.getByText("1 produced")).toBeTruthy();
    expect(screen.getByText("Text (1)")).toBeTruthy();
    expect(screen.queryByText("No artifacts — only run outputs")).toBeNull();
  });

  it("shows the only-run-outputs empty state with the plural hidden count", async () => {
    serve([RUN_ENTRY, { ...RUN_ENTRY, id: "run2", name: "run2.txt" }]);
    render(<ArtifactsV2 />);

    expect(await screen.findByText("No artifacts — only run outputs")).toBeTruthy();
    expect(
      screen.getByText("2 offloaded run/tool outputs are hidden. Use “Show run outputs” above to browse them."),
    ).toBeTruthy();
    expect(screen.getByText("Show run outputs (2)")).toBeTruthy();
  });

  it("shows the empty state when the store has no artifacts yet", async () => {
    serve([]);
    render(<ArtifactsV2 />);

    expect(await screen.findByText("No artifacts yet")).toBeTruthy();
    expect(
      screen.getByText(
        "Everything your agents produce — reports, charts, pages, code — lands here, bucketed by type.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Filter artifacts by type" })).toBeNull();
    expect(screen.queryByText("Nothing matches the search.")).toBeNull();
    expect(screen.queryByText("Loading artifacts…")).toBeNull();
    expect(screen.queryByText(/run outputs/)).toBeNull();
    const collect = screen.getByTitle("Collect stale files (older than 30 days)") as HTMLButtonElement;
    expect(collect.disabled).toBe(true);
  });

  it("shows LoadingState while the first read is in flight and disables Reload and Collect", async () => {
    const d = deferred<{ count: number; entries: ArtifactEntry[] }>();
    getJSON.mockReturnValueOnce(d.promise);
    render(<ArtifactsV2 />);

    expect(screen.getByText("Loading artifacts…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Reload artifacts" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTitle("Collect stale files (older than 30 days)") as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      d.resolve({ count: 9, entries: ENTRIES });
    });
    await screen.findByText("9 produced");
    expect(screen.queryByText("Loading artifacts…")).toBeNull();
    expect((screen.getByRole("button", { name: "Reload artifacts" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTitle("Collect stale files (older than 30 days)") as HTMLButtonElement).disabled).toBe(false);

    const loadsBefore = getJSON.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Reload artifacts" }));
    await waitFor(() => expect(getJSON.mock.calls.length).toBeGreaterThan(loadsBefore));
  });

  it("shows ErrorState when the read fails and retries from Try again", async () => {
    let fail = true;
    getJSON.mockImplementation(() =>
      fail ? Promise.reject(new Error("daemon down")) : Promise.resolve({ count: 9, entries: ENTRIES }),
    );
    render(<ArtifactsV2 />);

    expect(await screen.findByText("The artifacts could not be read")).toBeTruthy();
    expect(screen.getByText("daemon down")).toBeTruthy();
    expect(screen.queryByText("No artifacts yet")).toBeNull();

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("9 produced")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("The artifacts could not be read")).toBeNull());
  });

  it("filters the sections through the category chips and returns to All", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    fireEvent.click(chip("JSON"));
    expect(await screen.findByText("JSON (1)")).toBeTruthy();
    expect(screen.queryByText("Images (1)")).toBeNull();
    expect(screen.getByTitle("data.json")).toBeTruthy();
    expect(screen.queryByTitle("report.html")).toBeNull();
    expect(chip("JSON").getAttribute("aria-pressed")).toBe("true");
    expect(chip("All").getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(chip("All"));
    expect(await screen.findByText("Images (1)")).toBeTruthy();
    expect(screen.getByTitle("report.html")).toBeTruthy();
    expect(chip("All").getAttribute("aria-pressed")).toBe("true");
  });

  it("matches the search over name, caption, source and sender and counts what matches", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    const input = screen.getByLabelText("Search artifacts");

    fireEvent.change(input, { target: { value: "A PHOTO" } });
    expect(screen.getByText("Images (1)")).toBeTruthy();
    expect(screen.queryByText("JSON (1)")).toBeNull();
    expect(chip("All").textContent).toBe("All1");

    fireEvent.change(input, { target: { value: "agent" } });
    expect(screen.getByText("HTML (1)")).toBeTruthy();
    expect(screen.queryByText("Images (1)")).toBeNull();

    fireEvent.change(input, { target: { value: "ersin" } });
    expect(screen.getByText("Images (1)")).toBeTruthy();
    expect(screen.queryByText("HTML (1)")).toBeNull();

    fireEvent.change(input, { target: { value: "data" } });
    expect(screen.getByText("JSON (1)")).toBeTruthy();
    expect(screen.queryByText("Images (1)")).toBeNull();
  });

  it("shows Nothing matches the search for a query that filters every tile out", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    fireEvent.change(screen.getByLabelText("Search artifacts"), { target: { value: "zzz-no-such" } });
    expect(screen.getByText("Nothing matches the search.")).toBeTruthy();
    expect(screen.queryByText("Images (1)")).toBeNull();
    expect(screen.queryByTitle("report.html")).toBeNull();
    expect(chip("All").textContent).toBe("All0");
    // The chip row survives — the store is not empty, only the query matched nothing.
    expect(screen.queryByRole("group", { name: "Filter artifacts by type" })).toBeTruthy();
    expect(screen.queryByText("No artifacts yet")).toBeNull();

    fireEvent.change(screen.getByLabelText("Search artifacts"), { target: { value: "" } });
    expect(screen.getByText("Images (1)")).toBeTruthy();
    expect(screen.queryByText("Nothing matches the search.")).toBeNull();
  });

  it("collect toasts the nothing-to-collect sentence when the dry run finds nothing", async () => {
    postAction.mockResolvedValue({ count: 0, bytes: 0 });
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    fireEvent.click(screen.getByTitle("Collect stale files (older than 30 days)"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Nothing to collect — no files older than 30 days.", "success"),
    );
    expect(postAction).toHaveBeenCalledTimes(1);
    expect(postAction).toHaveBeenCalledWith("/api/artifact/collect", {
      older_than_days: "30",
      dry_run: "true",
    });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("collect confirms the stale count and size, reaps, toasts the result and reloads", async () => {
    postAction.mockImplementation((url: string, body?: Record<string, string>) => {
      if (url === "/api/artifact/collect" && body?.dry_run === "true") {
        return Promise.resolve({ count: 2, bytes: 2048 });
      }
      if (url === "/api/artifact/collect" && body?.dry_run === "false") {
        return Promise.resolve({ count: 2, bytes: 2048 });
      }
      return Promise.resolve({});
    });
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    const loadsBefore = getJSON.mock.calls.length;

    fireEvent.click(screen.getByTitle("Collect stale files (older than 30 days)"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Collected 2 files (~2.0 KB).", "success"));
    expect(confirm).toHaveBeenCalledWith({
      title: "Collect 2 stale files?",
      message: "Permanently delete artifacts older than 30 days (~2.0 KB). The most recent files are kept.",
      confirmLabel: "Collect",
      danger: true,
    });
    expect(postAction).toHaveBeenCalledWith("/api/artifact/collect", {
      older_than_days: "30",
      dry_run: "false",
    });
    await waitFor(() => expect(getJSON.mock.calls.length).toBeGreaterThan(loadsBefore));
  });

  it("collect does nothing when the operator declines the confirmation", async () => {
    postAction.mockResolvedValue({ count: 2, bytes: 2048 });
    confirm.mockResolvedValue(false);
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    fireEvent.click(screen.getByTitle("Collect stale files (older than 30 days)"));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it("collect toasts the error when the dry run fails", async () => {
    postAction.mockRejectedValue(new Error("collect down"));
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    fireEvent.click(screen.getByTitle("Collect stale files (older than 30 days)"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("collect down", "error"));
    expect(confirm).not.toHaveBeenCalled();
  });

  it("collect toasts the error when the reap fails", async () => {
    postAction.mockImplementation((_url: string, body?: Record<string, string>) =>
      body?.dry_run === "true" ? Promise.resolve({ count: 1, bytes: 10 }) : Promise.reject(new Error("reap down")),
    );
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    fireEvent.click(screen.getByTitle("Collect stale files (older than 30 days)"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("reap down", "error"));
    expect(toast).not.toHaveBeenCalledWith(expect.stringContaining("Collected"), "success");
  });

  it("switches between the gallery and the file manager in place", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    const galleryRadio = screen.getByRole("radio", { name: "gallery" });
    const managerRadio = screen.getByRole("radio", { name: "file manager" });
    expect(galleryRadio.getAttribute("aria-checked")).toBe("true");
    expect(managerRadio.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(managerRadio);
    expect(await screen.findByText("browse by path")).toBeTruthy();
    expect(screen.queryByText("Images (1)")).toBeNull();
    expect(screen.queryByLabelText("Search artifacts")).toBeNull();
    expect(screen.getByRole("tree", { name: "Workspace folders" })).toBeTruthy();
    expect(screen.getByText("Folders")).toBeTruthy();
    expect(screen.getByText("Preview")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "file manager" }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("radio", { name: "gallery" }));
    expect(await screen.findByText("9 produced")).toBeTruthy();
    expect(screen.getByText("Images (1)")).toBeTruthy();
    expect(screen.queryByRole("tree", { name: "Workspace folders" })).toBeNull();
  });
});

// ───────────────────────────── the window ─────────────────────────────

describe("ArtifactsV2 — the 60-card window", () => {
  const jsonEntry = (i: number) =>
    entry({ id: `f${i}`, ref: `ref-${i}`, name: `f${i}.json`, mime: "application/json", size: 1 });

  it("windows the gallery at 60 tiles, loads the rest from the footer and marks the end", async () => {
    serve(Array.from({ length: 70 }, (_, i) => jsonEntry(i)));
    render(<ArtifactsV2 />);
    await screen.findByText("JSON (70)");

    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(60);
    expect(screen.getByTitle("f59.json")).toBeTruthy();
    expect(screen.queryByTitle("f60.json")).toBeNull();
    // The chip carries the FULL count; only the rendered tiles are windowed.
    expect(chip("JSON").textContent).toBe("JSON70");
    expect(chip("All").textContent).toBe("All70");

    fireEvent.click(screen.getByRole("button", { name: "Load 10 more artifacts" }));
    expect(await screen.findByTitle("f69.json")).toBeTruthy();
    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(70);
    expect(screen.getByText("— end of artifacts —")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Load .* more artifacts/ })).toBeNull();
  });

  it("resets the window to 60 when a search changes", async () => {
    serve(Array.from({ length: 130 }, (_, i) => jsonEntry(i)));
    render(<ArtifactsV2 />);
    await screen.findByText("JSON (130)");

    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(60);
    fireEvent.click(screen.getByRole("button", { name: "Load 60 more artifacts" }));
    expect(await screen.findByTitle("f119.json")).toBeTruthy();
    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(120);
    expect(screen.getByRole("button", { name: "Load 10 more artifacts" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search artifacts"), { target: { value: "f" } });
    await waitFor(() => expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(60));
    expect(screen.getByRole("button", { name: "Load 60 more artifacts" })).toBeTruthy();
    expect(screen.queryByTitle("f119.json")).toBeNull();
  });

  it("renders no window footer at exactly 60 tiles", async () => {
    serve(Array.from({ length: 60 }, (_, i) => jsonEntry(i)));
    render(<ArtifactsV2 />);
    await screen.findByText("JSON (60)");

    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(60);
    expect(screen.queryByRole("button", { name: /Load .* more artifacts/ })).toBeNull();
    expect(screen.queryByText("— end of artifacts —")).toBeNull();
  });
});

// ───────────────────────────── the preview dialog ─────────────────────────────

describe("ArtifactsV2 — the shared preview dialog", () => {
  it("opens the preview dialog from a card with the badge, the title and the metadata column", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: report.html" });

    expect(within(dialog).getByText("html")).toBeTruthy();
    expect(within(dialog).getByText("html artifact · 300 B")).toBeTruthy();
    expect(within(dialog).getByText("Metadata")).toBeTruthy();
    // The header name and the metadata name row both carry the name.
    expect(within(dialog).getAllByText("report.html")).toHaveLength(2);
    for (const label of ["name", "ref", "mime", "source", "size", "created"]) {
      expect(within(dialog).getByText(label), label).toBeTruthy();
    }
    // No `kind` was set on this entry, so the kind row stays omitted.
    expect(within(dialog).queryByText("kind")).toBeNull();
    // The name row in the metadata column (the HTML preview frame also
    // carries a title="report.html").
    const nameMeta = within(dialog).getAllByTitle("report.html").find((el) => el.tagName === "DIV");
    expect(nameMeta?.textContent).toBe("report.html");
    expect(within(dialog).getByTitle("notes/report.html")).toBeTruthy();
    expect(within(dialog).getByTitle("text/html")).toBeTruthy();
    expect(within(dialog).getByTitle("agent")).toBeTruthy();
    expect(within(dialog).getByTitle("300 B")).toBeTruthy();
  });

  it("toggles fullscreen and back from the preview dialog", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("report.html"));
    await screen.findByRole("dialog", { name: "Artifact preview: report.html" });

    expect(screen.getByRole("dialog").className).toContain("max-w-4xl");
    expect(screen.getByRole("dialog").className).not.toContain("max-w-none");
    expect(screen.getByRole("dialog").className).not.toContain("h-[min(92vh,100%)]");

    fireEvent.click(screen.getByLabelText("Fullscreen"));
    expect(await screen.findByLabelText("Exit fullscreen")).toBeTruthy();
    expect(screen.getByRole("dialog").className).toContain("max-w-none");
    expect(screen.getByRole("dialog").className).not.toContain("max-w-4xl");
    expect(screen.getByRole("dialog").className).toContain("h-[min(92vh,100%)]");

    fireEvent.click(screen.getByLabelText("Exit fullscreen"));
    expect(await screen.findByLabelText("Fullscreen")).toBeTruthy();
    expect(screen.getByRole("dialog").className).toContain("max-w-4xl");
    expect(screen.getByRole("dialog").className).not.toContain("h-[min(92vh,100%)]");
  });

  it("closes the preview dialog from the close button", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: report.html" });

    fireEvent.click(within(dialog).getByLabelText("Close viewer"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("downloads the artifact from the preview dialog", async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: report.html" });
    fetchSpy.mockClear();

    fireEvent.click(within(dialog).getByLabelText("Download"));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining("download=1"), expect.anything()));
    const url = fetchSpy.mock.calls.find((c) => String(c[0]).includes("download=1"))![0] as string;
    expect(url).toBe(
      "/api/artifact/raw?ref=notes%2Freport.html&mime=text%2Fhtml&download=1&name=report.html",
    );
    await waitFor(() => expect(clickSpy).toHaveBeenCalled());
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test-artifact");
  });

  it("logs a download failure without closing the dialog", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fetchSpy.mockImplementation((input) =>
      String(input).includes("download=1")
        ? Promise.reject(new Error("dl down"))
        : Promise.resolve(textResponse("preview")),
    );
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: report.html" });

    fireEvent.click(within(dialog).getByLabelText("Download"));
    await waitFor(() => expect(errSpy).toHaveBeenCalled());
    expect(String((errSpy.mock.calls[0][0] as Error).message)).toBe("dl down");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("renders HTML artifacts in a fully sandboxed iframe with no referrer", async () => {
    fetchSpy.mockImplementation((input) =>
      Promise.resolve(textResponse(String(input).includes("report.html") ? "<h1>Hello</h1>" : "preview")),
    );
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: report.html" });

    const frame = (await waitFor(() => {
      const f = dialog.querySelector("iframe");
      expect(f).toBeTruthy();
      return f!;
    })) as HTMLIFrameElement;
    expect(frame.getAttribute("srcdoc")).toBe("<h1>Hello</h1>");
    expect(frame.hasAttribute("sandbox")).toBe(true);
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.getAttribute("title")).toBe("report.html");
    expect(fetchSpy).toHaveBeenCalledWith("/api/artifact/raw?ref=notes%2Freport.html&mime=text%2Fhtml", {
      headers: expect.anything(),
    });
  });

  it("pretty-prints JSON artifacts in the editor", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse('{"b":2,"a":1}')));
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("data.json"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: data.json" });

    await waitFor(() =>
      expect(within(dialog).getByTestId("monaco-fallback").textContent).toBe('{\n  "b": 2,\n  "a": 1\n}'),
    );
  });

  it("renders Markdown artifacts through the Markdown view", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("# Heading\n\nSome **strong** body")));
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("notes.md"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: notes.md" });

    expect(await within(dialog).findByText("Heading")).toBeTruthy();
    expect(within(dialog).getByText("strong")).toBeTruthy();
  });

  it("renders a code artifact in the editor", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("package main")));
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("main.go"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: main.go" });

    await waitFor(() => expect(within(dialog).getByTestId("monaco-fallback").textContent).toBe("package main"));
    expect(within(dialog).getByText("go")).toBeTruthy();
  });

  it("renders a plain-text artifact in the editor", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("hello text")));
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("notes.txt"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: notes.txt" });

    await waitFor(() => expect(within(dialog).getByTestId("monaco-fallback").textContent).toBe("hello text"));
  });

  it("renders svg artifacts as pictures", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("chart.svg"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: chart.svg" });

    const img = (await within(dialog).findByRole("img", { name: "chart.svg" })) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("blob:test-artifact");
  });

  it("renders image artifacts as pictures", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("A photo"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: photo.png" });

    const img = (await within(dialog).findByRole("img", { name: "A photo" })) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("blob:test-artifact");
    // The metadata column carries the sender and the caption when set.
    expect(within(dialog).getByText("from")).toBeTruthy();
    expect(within(dialog).getByTitle("ersin")).toBeTruthy();
    // The caption appears in the metadata column and the narrow-viewport footer.
    expect(within(dialog).getAllByText("“A photo”")).toHaveLength(2);
  });

  it("renders PDF artifacts in a sandboxed frame", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("doc.pdf"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: doc.pdf" });

    const frame = (await waitFor(() => {
      const f = dialog.querySelector("iframe");
      expect(f).toBeTruthy();
      return f!;
    })) as HTMLIFrameElement;
    expect(frame.hasAttribute("sandbox")).toBe(true);
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.getAttribute("title")).toBe("doc.pdf");
    expect(frame.getAttribute("src")).toBe("blob:test-artifact");
  });

  it("says there is no inline preview for an unknown binary type", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("blob.bin"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: blob.bin" });

    expect(within(dialog).getByText("No inline preview for this file type — use Download.")).toBeTruthy();
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes("ref-b1"))).toBe(false);
  });

  it("refuses to fetch a text artifact over the preview cap and says so", async () => {
    const big = entry({
      id: "big1",
      ref: "ref-big",
      name: "big.txt",
      mime: "text/plain",
      size: previewMaxBytes + 1,
    });
    serve([big]);
    render(<ArtifactsV2 />);
    await screen.findByText("1 produced");
    fireEvent.click(screen.getByTitle("big.txt"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: big.txt" });

    expect(
      await within(dialog).findByText(
        `File is too large to preview inline (${humanSize(previewMaxBytes + 1)}) — download it.`,
      ),
    ).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows the HTTP error when the preview fetch fails", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("", {}, false, 500)));
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("data.json"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: data.json" });

    expect(await within(dialog).findByText("HTTP 500")).toBeTruthy();
  });

  it("asks the shared delete confirmation, deletes, toasts and closes the viewer", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: report.html" });
    const loadsBefore = getJSON.mock.calls.length;

    fireEvent.click(within(dialog).getByLabelText("Delete"));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/artifact/delete", { id: "h1" }));
    expect(confirm).toHaveBeenCalledWith({
      title: "Delete artifact?",
      message: "report.html",
      confirmLabel: "Delete",
      danger: true,
    });
    expect(toast).toHaveBeenCalledWith("artifact deleted", "success");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getJSON.mock.calls.length).toBeGreaterThan(loadsBefore));
  });

  it("deletes nothing when the delete confirmation is declined", async () => {
    confirm.mockResolvedValue(false);
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: report.html" });

    fireEvent.click(within(dialog).getByLabelText("Delete"));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("toasts the error and keeps the viewer open when the delete fails", async () => {
    postAction.mockImplementation((url: string) =>
      url === "/api/artifact/delete" ? Promise.reject(new Error("delete down")) : Promise.resolve({}),
    );
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: report.html" });

    fireEvent.click(within(dialog).getByLabelText("Delete"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("delete down", "error"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("offers the file manager button only for path-shaped refs and opens the workspace on that path", async () => {
    render(<ArtifactsV2 />);
    await screen.findByText("9 produced");

    // A content-addressed ref carries no path: the jump stays hidden.
    fireEvent.click(screen.getByTitle("A photo"));
    const photo = await screen.findByRole("dialog", { name: "Artifact preview: photo.png" });
    expect(within(photo).queryByRole("button", { name: /file manager/ })).toBeNull();
    fireEvent.click(within(photo).getByLabelText("Close viewer"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "Artifact preview: report.html" });
    const jump = within(dialog).getByRole("button", { name: /file manager/ });
    expect(jump.getAttribute("title")).toBe("Open notes/report.html in the File Manager workspace");

    fireEvent.click(jump);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("browse by path")).toBeTruthy();
    expect(screen.queryByText("Images (1)")).toBeNull();
    expect(await screen.findByRole("button", { name: "notes" })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTitle("notes/report.html").length).toBeGreaterThan(0));
    await waitFor(() =>
      expect(fetchSpy).toHaveBeenCalledWith("/api/files/raw?path=notes%2Freport.html", { headers: {} }),
    );

    // The jump clears the viewer as well as switching mode: returning to the
    // gallery must not reopen the stale preview dialog.
    fireEvent.click(screen.getByRole("radio", { name: "gallery" }));
    expect(await screen.findByText("9 produced")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

// ───────────────────────────── the #files deep link ─────────────────────────────

describe("ArtifactsV2 — the #files deep link", () => {
  it("opens directly on the path in the #files?path= deep link", async () => {
    window.history.replaceState({}, "", "/#files?path=notes%2FREADME.md");
    render(<ArtifactsV2 />);

    expect(await screen.findByText("browse by path")).toBeTruthy();
    expect(screen.queryByText("Images (1)")).toBeNull();
    expect(screen.queryByLabelText("Search artifacts")).toBeNull();
    const tree = screen.getByRole("tree", { name: "Workspace folders" });
    expect(within(tree).getByText("deep")).toBeTruthy();
    expect(screen.getByRole("button", { name: "notes" })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTitle("notes/README.md").length).toBeGreaterThan(0));
    await waitFor(() =>
      expect(fetchSpy).toHaveBeenCalledWith("/api/files/raw?path=notes%2FREADME.md", { headers: {} }),
    );
  });
});

// ───────────────────────────── the workspace ─────────────────────────────

describe("ArtifactsWorkspace — the shared 3-pane file manager", () => {
  it("draws the folder tree with WAI-ARIA roles, levels and roving tabindex", () => {
    render(<ArtifactsWorkspace />);

    const tree = screen.getByRole("tree", { name: "Workspace folders" });
    const items = within(tree).getAllByRole("treeitem");
    expect(items).toHaveLength(2);
    expect(items[0].getAttribute("aria-level")).toBe("1");
    expect(items[1].getAttribute("aria-level")).toBe("2");
    expect(items[0].getAttribute("aria-selected")).toBe("true");
    expect(items[1].getAttribute("aria-selected")).toBe("false");
    expect(items[0].getAttribute("tabindex")).toBe("0");
    expect(items[1].getAttribute("tabindex")).toBe("-1");
    expect(items[0].className).toContain("focus-visible:ring-2");
    expect(items[1].className).toContain("focus-visible:ring-2");
    expect(items[1].getAttribute("aria-expanded")).toBe("false");

    fireEvent.keyDown(items[0], { key: "Enter" });
    expect(screen.getByText("Folders")).toBeTruthy();
    expect(screen.getByText("Preview")).toBeTruthy();
  });

  it("lists the root files as buttons and the folders as non-buttons", () => {
    render(<ArtifactsWorkspace />);

    const scratch = screen.getByText("scratch.txt").closest("button");
    expect(scratch).toBeTruthy();
    expect(scratch!.getAttribute("type")).toBe("button");
    expect(scratch!.className).toContain("focus-visible:ring-2");
    expect(screen.getByText("raw.bin").closest("button")).toBeTruthy();
    // The folder rows (tree and list) are not buttons.
    for (const el of screen.getAllByText("notes")) {
      expect(el.closest("button")).toBeNull();
    }
    expect(screen.getByText("Folders")).toBeTruthy();
    expect(screen.getByText("Preview")).toBeTruthy();
  });

  it("navigates into a folder from the tree and back to the workspace root", async () => {
    render(<ArtifactsWorkspace />);
    const tree = screen.getByRole("tree", { name: "Workspace folders" });
    const notesRow = within(tree).getByText("notes").closest('[role="treeitem"]') as HTMLElement;

    fireEvent.click(notesRow);
    expect(await screen.findByText("README.md")).toBeTruthy();
    expect(screen.getByText("report.html")).toBeTruthy();
    expect(screen.queryByText("scratch.txt")).toBeNull();
    const items = within(tree).getAllByRole("treeitem");
    expect(items[0].getAttribute("aria-selected")).toBe("false");
    expect(items[0].getAttribute("tabindex")).toBe("-1");
    expect(items[1].getAttribute("aria-selected")).toBe("false");
    // The tree now lists the folder's own children — the "deep" directory.
    expect(within(tree).getByText("deep")).toBeTruthy();
    expect(screen.getByRole("button", { name: "notes" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "~" }));
    expect(await screen.findByText("scratch.txt")).toBeTruthy();
    expect(screen.queryByText("README.md")).toBeNull();
    expect(within(tree).getAllByRole("treeitem")[0].getAttribute("aria-selected")).toBe("true");
  });

  it("navigates into a child folder and back through the breadcrumb", async () => {
    render(<ArtifactsWorkspace />);
    const tree = screen.getByRole("tree", { name: "Workspace folders" });
    fireEvent.click(within(tree).getByText("notes").closest('[role="treeitem"]')!);

    const deepRow = within(screen.getByRole("tree", { name: "Workspace folders" }))
      .getByText("deep")
      .closest('[role="treeitem"]') as HTMLElement;
    expect(deepRow.getAttribute("aria-level")).toBe("2");
    fireEvent.click(deepRow);
    expect(await screen.findByText("Empty folder")).toBeTruthy();
    expect(screen.getByText("Select a file")).toBeTruthy();
    expect(screen.getByRole("button", { name: "notes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "deep" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "notes" }));
    expect(await screen.findByText("README.md")).toBeTruthy();
    expect(screen.queryByText("scratch.txt")).toBeNull();
  });

  it("surfaces a folder listing error as an alert and shows the empty folder line", async () => {
    setTree("notes", null, { error: "denied", loading: false });
    render(<ArtifactsWorkspace />);
    const tree = screen.getByRole("tree", { name: "Workspace folders" });
    fireEvent.click(within(tree).getByText("notes").closest('[role="treeitem"]')!);

    expect((await screen.findByRole("alert")).textContent).toBe("denied");
    expect(screen.getByText("Empty folder")).toBeTruthy();
  });

  it("filters the current folder case-insensitively and keeps the tree", async () => {
    render(<ArtifactsWorkspace />);

    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "SCR" } });
    expect(screen.getByText("scratch.txt")).toBeTruthy();
    expect(screen.queryByText("raw.bin")).toBeNull();
    expect(screen.getByRole("tree", { name: "Workspace folders" })).toBeTruthy();

    // A match in the middle of the name is still a match.
    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "rat" } });
    expect(screen.getByText("scratch.txt")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "" } });
    expect(screen.getByText("raw.bin")).toBeTruthy();
  });

  it("explains that no file matches the filter in the scoped folder", async () => {
    render(<ArtifactsWorkspace />);

    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "zzz" } });
    const status = screen.getByRole("status");
    expect(status.textContent).toBe(
      "No matches for “zzz” in the workspace root. The filter only scans the current folder — expand a directory in the tree on the left to look inside it.",
    );

    const tree = screen.getByRole("tree", { name: "Workspace folders" });
    fireEvent.click(within(tree).getByText("notes").closest('[role="treeitem"]')!);
    expect((await screen.findByRole("status")).textContent).toBe(
      "No matches for “zzz” in notes. The filter only scans the current folder — expand a directory in the tree on the left to look inside it.",
    );
  });

  it("shows Empty folder when the directory lists nothing, and a tree alert plus loading line", async () => {
    setTree("", []);
    render(<ArtifactsWorkspace />);
    expect(screen.getByText("Empty folder")).toBeTruthy();
    expect(screen.getByText("Select a file")).toBeTruthy();
    cleanup();

    setTree("", null, { error: "boom", loading: false });
    render(<ArtifactsWorkspace />);
    expect(screen.getByRole("alert").textContent).toBe("boom");
    expect(screen.getByText("Empty folder")).toBeTruthy();
    cleanup();

    setTree("", null, { loading: true });
    render(<ArtifactsWorkspace />);
    expect(screen.getByText("loading…")).toBeTruthy();
  });

  it("reloads the tree from the Folders header button", () => {
    render(<ArtifactsWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Reload tree" }));
    expect(filesState.reload).toHaveBeenCalled();
  });

  it("selects a text file, fetches it and previews its bytes", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("hello world")));
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("scratch.txt").closest("button")!);
    await waitFor(() => expect(screen.getByTestId("monaco-fallback").textContent).toBe("hello world"));
    expect(fetchSpy).toHaveBeenCalledWith("/api/files/raw?path=scratch.txt", { headers: {} });
    expect(screen.getAllByTitle("scratch.txt").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("text")).toBeTruthy();
  });

  it("shows the Binary file fallback with a Download action for a binary file", async () => {
    filesState.fetchFileBlob.mockResolvedValue(new Blob(["bin"]));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("raw.bin").closest("button")!);
    expect(await screen.findByText("Binary file")).toBeTruthy();
    expect(screen.getByText("No inline preview for this file type — use Download.")).toBeTruthy();
    expect(screen.getByTitle("Download")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();

    // The fallback's own Download action fetches the file bytes.
    fireEvent.click(screen.getByText("Download").closest("button")!);
    await waitFor(() => expect(filesState.fetchFileBlob).toHaveBeenCalledWith("raw.bin"));
  });

  it("shows the HTTP error when the file preview fetch fails", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("", {}, false, 404)));
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("scratch.txt").closest("button")!);
    expect(await screen.findByText("HTTP 404")).toBeTruthy();
  });

  it("refuses an over-cap file from the Content-Length header without reading the body", async () => {
    const BIG = previewMaxBytes + 1;
    const res = textResponse("", { "content-length": String(BIG) });
    fetchSpy.mockResolvedValue(res);
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("big.log").closest("button")!);
    expect(await screen.findByText("Binary file")).toBeTruthy();
    expect(
      screen.getByText(
        `File is too large to preview inline (${humanSize(BIG)}); preview is disabled past 2.0 MB. Download to inspect.`,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/too_large:/)).toBeNull();
    expect(res.text).not.toHaveBeenCalled();
  });

  it("catches an over-cap body when the Content-Length header is missing or lies", async () => {
    const BIG = previewMaxBytes + 1;
    const body = "a".repeat(BIG);
    fetchSpy.mockResolvedValue(textResponse(body, { "content-length": "10" }));
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("big.log").closest("button")!);
    expect(await screen.findByText("Binary file")).toBeTruthy();
    expect(
      screen.getByText(
        `File is too large to preview inline (${humanSize(BIG)}); preview is disabled past 2.0 MB. Download to inspect.`,
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId("monaco-fallback")).toBeNull();
    cleanup();

    // Missing header: the body length is the only measurement.
    fetchSpy.mockResolvedValue(textResponse(body));
    render(<ArtifactsWorkspace />);
    fireEvent.click(screen.getByText("big.log").closest("button")!);
    expect(await screen.findByText("Binary file")).toBeTruthy();
  });

  it("surfaces the unsafe-path rejection without fetching", async () => {
    filesState.isSafe.mockImplementation((p: string) => p !== "notes/README.md");
    render(<ArtifactsWorkspace initialPath="notes/README.md" />);

    expect(await screen.findByText("Unsafe path")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("downloads the selected file and revokes the object URL", async () => {
    filesState.fetchFileBlob.mockResolvedValue(new Blob(["hi"]));
    let downloaded = "";
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloaded = this.download;
      });
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("hi")));
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("scratch.txt").closest("button")!);
    await waitFor(() => expect(screen.getByTestId("monaco-fallback")).toBeTruthy());

    fireEvent.click(screen.getByTitle("Download"));
    await waitFor(() => expect(filesState.fetchFileBlob).toHaveBeenCalledWith("scratch.txt"));
    expect(downloaded).toBe("scratch.txt");
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test-artifact");
  });

  it("shows the download failure in the detail pane", async () => {
    filesState.fetchFileBlob.mockRejectedValue(new Error("blob down"));
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("hi")));
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("scratch.txt").closest("button")!);
    await waitFor(() => expect(screen.getByTestId("monaco-fallback")).toBeTruthy());
    fireEvent.click(screen.getByTitle("Download"));
    expect(await screen.findByText("blob down")).toBeTruthy();
  });
});

// ─────────────── one copy of the rules, one copy of the dialog + workspace ───────────────

describe("the Artifacts row and the legacy page share one copy of the rules", () => {
  it("has the V2 surface and its two shared pieces read lib/artifacts and never a feature", () => {
    for (const file of ["artifacts", "artifacts-viewer", "artifacts-workspace"]) {
      const src = readFileSync(`src/components/v2/knowledge/${file}.tsx`, "utf8");
      expect(src, `${file} reads the shared lib`).toContain('from "@/lib/artifacts"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
      expect(src, `${file} writes no hand-rolled dialog`).not.toMatch(/<[^>]*role="dialog"/);
    }
    const viewer = readFileSync("src/components/v2/knowledge/artifacts-viewer.tsx", "utf8");
    expect(viewer).toContain("DialogContent");
    expect(viewer).toContain("DialogTitle");
    expect(viewer).toContain('sandbox=""');
    expect(viewer).toContain('referrerPolicy="no-referrer"');

    const gallery = readFileSync("src/components/v2/knowledge/artifacts.tsx", "utf8");
    expect(gallery).toContain('from "./artifacts-viewer"');
    expect(gallery).toContain('from "./artifacts-workspace"');

    const workspace = readFileSync("src/components/v2/knowledge/artifacts-workspace.tsx", "utf8");
    expect(workspace).toContain("export function ArtifactsWorkspace");
  });

  it("keeps lib/artifacts.ts free of feature and component imports", () => {
    const lib = readFileSync("src/lib/artifacts.ts", "utf8");
    expect(lib).not.toContain("@/features/");
    expect(lib).not.toContain("@/components/");
    expect(lib).toContain("export const CATEGORY_META");
    expect(lib).toContain("export function windowGroups");
    expect(lib).toContain("export function tooLargeReason");
    expect(lib).toContain("export function fileManagerHash");
    expect(lib).toContain("export function looksLikePath");
  });

  it("has the legacy page read the shared rules and open the shared preview dialog", () => {
    const page = readFileSync("src/features/artifacts/components/page.tsx", "utf8");
    expect(page).toContain('from "@/lib/artifacts"');
    expect(page).toContain('from "@/components/v2/knowledge/artifacts-viewer"');
    expect(page).toContain("ArtifactViewerDialog");
    expect(page).not.toContain('from "@/components/ui/Modal"');
    expect(page).not.toContain('role="dialog"');
    expect(page).not.toMatch(/function (groupByCategory|matchesQuery|fileManagerHash|looksLikePath|tooLargeReason)\b/);
  });

  it("has the legacy barrels re-export the moved rules and the shared workspace", () => {
    const barrel = readFileSync("src/features/artifacts/components/Artifacts.tsx", "utf8");
    expect(barrel).toContain('from "@/lib/artifacts"');
    expect(barrel).toContain('export { Artifacts } from "./page"');

    const fm = readFileSync("src/features/artifacts/components/FileManagerWorkspace.tsx", "utf8");
    expect(fm).toContain(
      'export { ArtifactsWorkspace as FileManagerWorkspace } from "@/components/v2/knowledge/artifacts-workspace"',
    );
    expect(fm).toContain('export { tooLargeReason } from "@/lib/artifacts"');
  });

  it("wires ArtifactsV2 into the App's V2 dispatch beside the legacy shell's own", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/artifacts")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/knowledge\/artifacts"\)\.then\(\(m\) => \(\{ default: m\.ArtifactsV2 \}\)\)/,
    );
    expect(app).toMatch(/v2 && active === "artifacts" \? \(\s*<ArtifactsV2 \/>\s*\) :/);

    const nav = readFileSync("src/nav.tsx", "utf8");
    expect(nav).toContain('import("@/features/artifacts/components/Artifacts")');
  });
});
