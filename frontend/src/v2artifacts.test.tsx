// @vitest-environment jsdom
// The Artifacts & Files page: the gallery and its filters, the preview dialog with its
// sandbox and size limit, and the workspace with its folders and files.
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

vi.mock("@/components/feedback", () => ({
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

vi.mock("@/components/v2/knowledge/who", async (original) => ({
  ...(await original<typeof import("@/components/v2/knowledge/who")>()),
  useAgentNames: () => new Map([["researcher", "Researcher"]]),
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

const CATEGORY_LABELS = ["Images", "Drawings", "Web pages", "Documents", "Data", "Code", "PDF", "Text", "Other"];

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

// The reads carry the console's token.
const AUTHED = { headers: expect.objectContaining({ get: expect.any(Function) }) };
let fetchSpy: ReturnType<typeof installFetch>;

function chips() {
  return screen.getByRole("group", { name: "Filter artifacts by type" });
}

const tiles = () => screen.queryAllByRole("listitem").map((li) => li.querySelector("button")!.title);

async function deleteOld() {
  fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
  const item = await screen.findByRole("menuitem", { name: "Delete files older than 30 days…" });
  return item;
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
  it("shows every file with the newest first, and how many there are of each kind", async () => {
    render(<ArtifactsV2 />);

    expect(screen.getByRole("heading", { level: 1, name: "Artifacts & Files" })).toBeTruthy();
    expect(await screen.findByTitle("report.html")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith("/api/artifacts");

    expect(chip("All").getAttribute("aria-pressed")).toBe("true");
    expect(chip("All").textContent).toBe("All 9");
    for (const label of CATEGORY_LABELS) {
      expect(chip(label).textContent, label).toBe(`${label} 1`);
      expect(chip(label).getAttribute("aria-pressed"), label).toBe("false");
    }
    expect(tiles()).toHaveLength(9);
    expect(tiles().slice(0, 2)).toEqual(["report.html", "A photo"]);
    // a picture shows itself, and every tile says its name and where it came from
    expect(await screen.findByAltText("A photo")).toBeTruthy();
    expect(screen.getByTitle("A photo").textContent).toMatch(/^photo\.pngTelegram/);
    expect(screen.queryByRole("button", { name: /^Show .* more$/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Reload artifacts" })).toBeTruthy();
  });

  it("names the agent that made a file", async () => {
    serve([entry({ id: "x", name: "a.txt", mime: "text/plain", source: "researcher" })]);
    render(<ArtifactsV2 />);
    expect((await screen.findByTitle("a.txt")).textContent).toContain("Researcher");
  });

  it("hides what runs kept for themselves until asked", async () => {
    serve([...ENTRIES, RUN_ENTRY]);
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");

    expect(screen.queryByTitle("run-output.txt")).toBeNull();
    const show = screen.getByRole("button", { name: "Show 1 file a run kept for itself" });
    expect(show.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(show);
    expect(await screen.findByTitle("run-output.txt")).toBeTruthy();
    expect(chip("All").textContent).toBe("All 10");
    expect(chip("Text").textContent).toBe("Text 2");
    const hide = screen.getByRole("button", { name: "Hide 1 file a run kept for itself" });
    expect(hide.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(hide);
    expect(screen.queryByTitle("run-output.txt")).toBeNull();
    expect(chip("All").textContent).toBe("All 9");
  });

  it("says when there is nothing but what runs kept, and offers to show it", async () => {
    serve([RUN_ENTRY, { ...RUN_ENTRY, id: "run2", name: "run2.txt" }]);
    render(<ArtifactsV2 />);

    expect(await screen.findByText("Nothing was made for you yet")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Filter artifacts by type" })).toBeNull();
    expect(screen.queryByText("Nothing matches the search.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Show 2 files that runs kept for themselves" }));
    expect(await screen.findByTitle("run-output.txt")).toBeTruthy();
    expect(screen.queryByText("Nothing was made for you yet")).toBeNull();
  });

  it("shows the empty state when there are no files, with nothing to delete", async () => {
    serve([]);
    render(<ArtifactsV2 />);

    expect(await screen.findByText("No artifacts yet")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Filter artifacts by type" })).toBeNull();
    expect(screen.queryByText("Nothing matches the search.")).toBeNull();
    expect(screen.queryByText("Loading artifacts…")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Show / })).toBeNull();
    expect((await deleteOld()).getAttribute("aria-disabled")).toBe("true");
  });

  it("shows LoadingState while the first read is in flight and disables Reload and the deletion", async () => {
    const d = deferred<{ count: number; entries: ArtifactEntry[] }>();
    getJSON.mockReturnValueOnce(d.promise);
    render(<ArtifactsV2 />);

    expect(screen.getByText("Loading artifacts…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Reload artifacts" }) as HTMLButtonElement).disabled).toBe(true);
    const item = await deleteOld();
    expect(item.getAttribute("aria-disabled")).toBe("true");
    fireEvent.keyDown(item, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    await act(async () => {
      d.resolve({ count: 9, entries: ENTRIES });
    });
    await screen.findByTitle("report.html");
    expect(screen.queryByText("Loading artifacts…")).toBeNull();
    expect((screen.getByRole("button", { name: "Reload artifacts" }) as HTMLButtonElement).disabled).toBe(false);
    const ready = await deleteOld();
    expect(ready.getAttribute("aria-disabled")).toBeNull();
    fireEvent.keyDown(ready, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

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
    expect(await screen.findByTitle("report.html")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("The artifacts could not be read")).toBeNull());
  });

  it("filters through the category chips and returns to All", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");

    fireEvent.click(chip("Data"));
    expect(tiles()).toEqual(["data.json"]);
    expect(screen.queryByTitle("report.html")).toBeNull();
    expect(chip("Data").getAttribute("aria-pressed")).toBe("true");
    expect(chip("All").getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(chip("All"));
    expect(tiles()).toHaveLength(9);
    expect(screen.getByTitle("report.html")).toBeTruthy();
    expect(chip("All").getAttribute("aria-pressed")).toBe("true");
  });

  it("matches the search over name, caption, source and sender and counts what matches", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    const input = screen.getByLabelText("Search artifacts");

    fireEvent.change(input, { target: { value: "A PHOTO" } });
    expect(tiles()).toEqual(["A photo"]);
    expect(chip("All").textContent).toBe("All 1");

    fireEvent.change(input, { target: { value: "agent" } });
    expect(tiles()).toEqual(["report.html"]);

    fireEvent.change(input, { target: { value: "ersin" } });
    expect(tiles()).toEqual(["A photo"]);

    fireEvent.change(input, { target: { value: "data" } });
    expect(tiles()).toEqual(["data.json"]);
  });

  it("shows Nothing matches the search for a query that filters every tile out", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");

    fireEvent.change(screen.getByLabelText("Search artifacts"), { target: { value: "zzz-no-such" } });
    expect(screen.getByText("Nothing matches the search.")).toBeTruthy();
    expect(tiles()).toEqual([]);
    expect(chip("All").textContent).toBe("All 0");
    // The chip row survives — the store is not empty, only the query matched nothing.
    expect(screen.queryByRole("group", { name: "Filter artifacts by type" })).toBeTruthy();
    expect(screen.queryByText("No artifacts yet")).toBeNull();

    fireEvent.change(screen.getByLabelText("Search artifacts"), { target: { value: "" } });
    expect(tiles()).toHaveLength(9);
    expect(screen.queryByText("Nothing matches the search.")).toBeNull();
  });

  it("deleting old files: says so when there are none", async () => {
    postAction.mockResolvedValue({ count: 0, bytes: 0 });
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");

    fireEvent.click(await deleteOld());
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Nothing to delete: no file is older than 30 days", "success"),
    );
    expect(postAction).toHaveBeenCalledTimes(1);
    expect(postAction).toHaveBeenCalledWith("/api/artifact/collect", {
      older_than_days: "30",
      dry_run: "true",
    });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("deleting old files: confirms the stale count and size, reaps, toasts the result and reloads", async () => {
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
    await screen.findByTitle("report.html");
    const loadsBefore = getJSON.mock.calls.length;

    fireEvent.click(await deleteOld());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Deleted 2 files, about 2.0 KB", "success"));
    expect(confirm).toHaveBeenCalledWith({
      title: "Delete 2 old files?",
      message: "They are older than 30 days and take up about 2.0 KB. The newest files are kept. This cannot be undone.",
      confirmLabel: "Delete",
      danger: true,
    });
    expect(postAction).toHaveBeenCalledWith("/api/artifact/collect", {
      older_than_days: "30",
      dry_run: "false",
    });
    await waitFor(() => expect(getJSON.mock.calls.length).toBeGreaterThan(loadsBefore));
  });

  it("deleting old files: does nothing when the operator declines the confirmation", async () => {
    postAction.mockResolvedValue({ count: 2, bytes: 2048 });
    confirm.mockResolvedValue(false);
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");

    fireEvent.click(await deleteOld());
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it("deleting old files: toasts the error when the dry run fails", async () => {
    postAction.mockRejectedValue(new Error("collect down"));
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");

    fireEvent.click(await deleteOld());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("collect down", "error"));
    expect(confirm).not.toHaveBeenCalled();
  });

  it("deleting old files: toasts the error when the reap fails", async () => {
    postAction.mockImplementation((_url: string, body?: Record<string, string>) =>
      body?.dry_run === "true" ? Promise.resolve({ count: 1, bytes: 10 }) : Promise.reject(new Error("reap down")),
    );
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");

    fireEvent.click(await deleteOld());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("reap down", "error"));
    expect(toast).not.toHaveBeenCalledWith(expect.stringContaining("Deleted"), "success");
  });

  it("switches between what was made for you and the workspace in place", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");

    const radio = (name: string) => screen.getByRole("radio", { name });
    expect(radio("Made for you").getAttribute("aria-checked")).toBe("true");
    expect(radio("Workspace").getAttribute("aria-checked")).toBe("false");

    fireEvent.click(radio("Workspace"));
    expect(await screen.findByRole("region", { name: "Folder" })).toBeTruthy();
    expect(screen.queryByTitle("report.html")).toBeNull();
    expect(screen.queryByLabelText("Search artifacts")).toBeNull();
    expect(radio("Workspace").getAttribute("aria-checked")).toBe("true");

    fireEvent.click(radio("Made for you"));
    expect(await screen.findByTitle("report.html")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Folder" })).toBeNull();
  });
});

// ───────────────────────────── the window ─────────────────────────────

describe("ArtifactsV2 — the 60-card window", () => {
  const jsonEntry = (i: number) =>
    entry({ id: `f${i}`, ref: `ref-${i}`, name: `f${i}.json`, mime: "application/json", size: 1 });

  it("windows the gallery at 60 tiles, shows the rest on request", async () => {
    serve(Array.from({ length: 70 }, (_, i) => jsonEntry(i)));
    render(<ArtifactsV2 />);
    await screen.findByTitle("f0.json");

    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(60);
    expect(screen.getByTitle("f59.json")).toBeTruthy();
    expect(screen.queryByTitle("f60.json")).toBeNull();
    // The chip carries the FULL count; only the rendered tiles are windowed.
    expect(chip("Data").textContent).toBe("Data 70");
    expect(chip("All").textContent).toBe("All 70");

    fireEvent.click(screen.getByRole("button", { name: "Show 10 more" }));
    expect(await screen.findByTitle("f69.json")).toBeTruthy();
    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(70);
    expect(screen.queryByRole("button", { name: /^Show .* more$/ })).toBeNull();
  });

  it("resets the window to 60 when a search changes", async () => {
    serve(Array.from({ length: 130 }, (_, i) => jsonEntry(i)));
    render(<ArtifactsV2 />);
    await screen.findByTitle("f0.json");

    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(60);
    fireEvent.click(screen.getByRole("button", { name: "Show 60 more" }));
    expect(await screen.findByTitle("f119.json")).toBeTruthy();
    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(120);
    expect(screen.getByRole("button", { name: "Show 10 more" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search artifacts"), { target: { value: "f" } });
    await waitFor(() => expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(60));
    expect(screen.getByRole("button", { name: "Show 60 more" })).toBeTruthy();
    expect(screen.queryByTitle("f119.json")).toBeNull();
  });

  it("renders no window footer at exactly 60 tiles", async () => {
    serve(Array.from({ length: 60 }, (_, i) => jsonEntry(i)));
    render(<ArtifactsV2 />);
    await screen.findByTitle("f0.json");

    expect(screen.getAllByTitle(/^f\d+\.json$/)).toHaveLength(60);
    expect(screen.queryByRole("button", { name: /^Show .* more$/ })).toBeNull();
  });
});

// ───────────────────────────── the preview dialog ─────────────────────────────

describe("ArtifactsV2 — the shared preview dialog", () => {
  it("opens a file with its name, a preview and what is known about it", async () => {
    render(<ArtifactsV2 />);
    fireEvent.click(await screen.findByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "report.html" });

    const terms = Array.from(dialog.querySelectorAll("dt")).map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]);
    // "Kind" is left out: this entry names none
    expect(terms.map(([t]) => t)).toEqual(["From", "Added", "Size", "File type", "In the workspace"]);
    expect(Object.fromEntries(terms)).toMatchObject({
      From: "Agent",
      Size: "300 B",
      "File type": "text/html",
      "In the workspace": "notes/report.html",
    });
  });

  it("toggles fullscreen and back from the preview dialog", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("report.html"));
    await screen.findByRole("dialog", { name: "report.html" });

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
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "report.html" });

    fireEvent.click(within(dialog).getByLabelText("Close viewer"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("downloads the artifact from the preview dialog", async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "report.html" });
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

  it("says when a download fails and keeps the dialog open", async () => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fetchSpy.mockImplementation((input) =>
      String(input).includes("download=1")
        ? Promise.reject(new Error("dl down"))
        : Promise.resolve(textResponse("preview")),
    );
    render(<ArtifactsV2 />);
    fireEvent.click(await screen.findByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "report.html" });

    fireEvent.click(within(dialog).getByLabelText("Download"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The download failed: dl down", "error"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("renders HTML artifacts in a fully sandboxed iframe with no referrer", async () => {
    fetchSpy.mockImplementation((input) =>
      Promise.resolve(textResponse(String(input).includes("report.html") ? "<h1>Hello</h1>" : "preview")),
    );
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "report.html" });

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
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("data.json"));
    const dialog = await screen.findByRole("dialog", { name: "data.json" });

    await waitFor(() =>
      expect(within(dialog).getByTestId("monaco-fallback").textContent).toBe('{\n  "b": 2,\n  "a": 1\n}'),
    );
  });

  it("renders Markdown artifacts through the Markdown view", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("# Heading\n\nSome **strong** body")));
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("notes.md"));
    const dialog = await screen.findByRole("dialog", { name: "notes.md" });

    expect(await within(dialog).findByText("Heading")).toBeTruthy();
    expect(within(dialog).getByText("strong")).toBeTruthy();
  });

  it("renders a code artifact in the editor", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("package main")));
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("main.go"));
    const dialog = await screen.findByRole("dialog", { name: "main.go" });

    await waitFor(() => expect(within(dialog).getByTestId("monaco-fallback").textContent).toBe("package main"));
    expect(within(dialog).getByText("go")).toBeTruthy();
  });

  it("renders a plain-text artifact in the editor", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("hello text")));
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("notes.txt"));
    const dialog = await screen.findByRole("dialog", { name: "notes.txt" });

    await waitFor(() => expect(within(dialog).getByTestId("monaco-fallback").textContent).toBe("hello text"));
  });

  it("renders svg artifacts as pictures", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("chart.svg"));
    const dialog = await screen.findByRole("dialog", { name: "chart.svg" });

    const img = (await within(dialog).findByRole("img", { name: "chart.svg" })) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("blob:test-artifact");
  });

  it("renders image artifacts as pictures", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("A photo"));
    const dialog = await screen.findByRole("dialog", { name: "photo.png" });

    const img = (await within(dialog).findByRole("img", { name: "A photo" })) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("blob:test-artifact");
    expect(within(dialog).getByText("Sent by").nextElementSibling!.textContent).toBe("ersin");
    expect(within(dialog).getByText("A photo")).toBeTruthy();
  });

  it("renders PDF artifacts in a frame", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("doc.pdf"));
    const dialog = await screen.findByRole("dialog", { name: "doc.pdf" });

    const frame = (await waitFor(() => {
      const f = dialog.querySelector("iframe");
      expect(f).toBeTruthy();
      return f!;
    })) as HTMLIFrameElement;
    // Chrome shows no PDF in a frame with a sandbox (see lib/artifacts.test.tsx).
    expect(frame.hasAttribute("sandbox")).toBe(false);
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.getAttribute("title")).toBe("doc.pdf");
    expect(frame.getAttribute("src")).toBe("blob:test-artifact");
  });

  it("says there is no inline preview for an unknown binary type", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("blob.bin"));
    const dialog = await screen.findByRole("dialog", { name: "blob.bin" });

    expect(within(dialog).getByText("This kind of file cannot be shown here. Download it instead.")).toBeTruthy();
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
    await screen.findByTitle("big.txt");
    fireEvent.click(screen.getByTitle("big.txt"));
    const dialog = await screen.findByRole("dialog", { name: "big.txt" });

    expect(
      await within(dialog).findByText(
        `This file is too large to show here (${humanSize(previewMaxBytes + 1)}). Download it instead.`,
      ),
    ).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows the HTTP error when the preview fetch fails", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("", {}, false, 500)));
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("data.json"));
    const dialog = await screen.findByRole("dialog", { name: "data.json" });

    expect(await within(dialog).findByText("The file could not be read: HTTP 500")).toBeTruthy();
  });

  it("asks the shared delete confirmation, deletes, toasts and closes the viewer", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "report.html" });
    const loadsBefore = getJSON.mock.calls.length;

    fireEvent.click(within(dialog).getByLabelText("Delete"));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/artifact/delete", { id: "h1" }));
    expect(confirm).toHaveBeenCalledWith({
      title: "Delete “report.html”?",
      message: "The file is deleted for good. This cannot be undone.",
      confirmLabel: "Delete",
      danger: true,
    });
    expect(toast).toHaveBeenCalledWith("Deleted", "success");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getJSON.mock.calls.length).toBeGreaterThan(loadsBefore));
  });

  it("deletes nothing when the delete confirmation is declined", async () => {
    confirm.mockResolvedValue(false);
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "report.html" });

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
    await screen.findByTitle("report.html");
    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "report.html" });

    fireEvent.click(within(dialog).getByLabelText("Delete"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("delete down", "error"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("offers the workspace only for a file that lies in it, and opens it on that file", async () => {
    render(<ArtifactsV2 />);
    await screen.findByTitle("report.html");

    // A content-addressed ref carries no path: the jump stays hidden.
    fireEvent.click(screen.getByTitle("A photo"));
    const photo = await screen.findByRole("dialog", { name: "photo.png" });
    expect(within(photo).queryByRole("button", { name: "Show in workspace" })).toBeNull();
    fireEvent.click(within(photo).getByLabelText("Close viewer"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByTitle("report.html"));
    const dialog = await screen.findByRole("dialog", { name: "report.html" });
    const jump = within(dialog).getByRole("button", { name: "Show in workspace" });
    expect(jump.getAttribute("title")).toBe("Show notes/report.html in the workspace");

    fireEvent.click(jump);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByTitle("A photo")).toBeNull();
    expect(await screen.findByRole("button", { name: "notes" })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTitle("notes/report.html").length).toBeGreaterThan(0));
    await waitFor(() =>
      expect(fetchSpy).toHaveBeenCalledWith("/api/files/raw?path=notes%2Freport.html", AUTHED),
    );

    // The jump clears the viewer as well as switching mode: returning to the
    // gallery must not reopen the stale preview dialog.
    fireEvent.click(screen.getByRole("radio", { name: "Made for you" }));
    expect(await screen.findByTitle("report.html")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

// ───────────────────────────── the #files deep link ─────────────────────────────

const folder = () => within(screen.getByRole("region", { name: "Folder" }));
const file = () => within(screen.getByRole("region", { name: "File" }));

describe("ArtifactsV2 — the #files deep link", () => {
  it("opens directly on the path in the #files?path= deep link", async () => {
    window.history.replaceState({}, "", "/#files?path=notes%2FREADME.md");
    render(<ArtifactsV2 />);

    expect(await screen.findByRole("region", { name: "Folder" })).toBeTruthy();
    expect(screen.queryByLabelText("Search artifacts")).toBeNull();
    expect(folder().getByText("deep")).toBeTruthy();
    expect(folder().getByRole("button", { name: "notes" })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTitle("notes/README.md").length).toBeGreaterThan(0));
    await waitFor(() =>
      expect(fetchSpy).toHaveBeenCalledWith("/api/files/raw?path=notes%2FREADME.md", AUTHED),
    );
  });
});

// ───────────────────────────── the workspace ─────────────────────────────

describe("ArtifactsWorkspace", () => {
  it("lists the folders first, then the files, each as a button", () => {
    render(<ArtifactsWorkspace />);
    const rows = folder().getAllByRole("listitem").map((li) => within(li).getByRole("button"));
    expect(rows.map((b) => b.title)).toEqual(["notes", "big.log", "raw.bin", "scratch.txt"]);
    for (const b of rows) expect(b.className).toContain("focus-visible:ring-2");
    expect(file().getByText("Choose a file to see what is in it.")).toBeTruthy();
  });

  it("goes into a folder, further down, and back by the path", async () => {
    render(<ArtifactsWorkspace />);
    fireEvent.click(screen.getByText("notes"));
    expect(await screen.findByText("README.md")).toBeTruthy();
    expect(screen.queryByText("scratch.txt")).toBeNull();

    fireEvent.click(screen.getByText("deep"));
    expect(await screen.findByText("This folder is empty.")).toBeTruthy();
    const where = within(screen.getByRole("navigation", { name: "Where you are" }));
    expect(where.getAllByRole("button").map((b) => b.textContent)).toEqual(["Workspace", "notes", "deep"]);
    expect(where.getByRole("button", { name: "deep" }).getAttribute("aria-current")).toBe("location");

    fireEvent.click(where.getByRole("button", { name: "notes" }));
    expect(await screen.findByText("README.md")).toBeTruthy();
    fireEvent.click(where.getByRole("button", { name: "Workspace" }));
    expect(await screen.findByText("scratch.txt")).toBeTruthy();
  });

  it("does not call a folder empty that could not be read", async () => {
    setTree("notes", null, { error: "denied", loading: false });
    render(<ArtifactsWorkspace />);
    fireEvent.click(screen.getByText("notes"));

    expect(await screen.findByText("The folder could not be read")).toBeTruthy();
    expect(screen.getByText("denied")).toBeTruthy();
    expect(screen.queryByText("This folder is empty.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(filesState.reload).toHaveBeenCalled();
  });

  it("searches the open folder in any case, and forgets the search in the next one", async () => {
    render(<ArtifactsWorkspace />);
    const search = () => screen.getByLabelText("Search this folder") as HTMLInputElement;

    fireEvent.change(search(), { target: { value: "SCR" } });
    expect(screen.getByText("scratch.txt")).toBeTruthy();
    expect(screen.queryByText("raw.bin")).toBeNull();

    // a match in the middle of the name is still a match
    fireEvent.change(search(), { target: { value: "rat" } });
    expect(screen.getByText("scratch.txt")).toBeTruthy();

    fireEvent.change(search(), { target: { value: "zzz" } });
    expect(screen.getByRole("status").textContent).toBe(
      "Nothing in this folder matches “zzz”. Folders inside it are not searched.",
    );

    fireEvent.change(search(), { target: { value: "not" } });
    fireEvent.click(screen.getByText("notes"));
    expect(await screen.findByText("README.md")).toBeTruthy();
    expect(search().value).toBe("");
  });

  it("keeps the open file while the list is searched", async () => {
    render(<ArtifactsWorkspace />);
    fireEvent.click(screen.getByText("scratch.txt"));
    fireEvent.change(screen.getByLabelText("Search this folder"), { target: { value: "raw" } });
    expect(file().getByRole("heading", { name: "scratch.txt" })).toBeTruthy();
  });

  it("opens on a file before its folder has been read", () => {
    setTree("notes", null, { loading: true });
    render(<ArtifactsWorkspace initialPath="notes/README.md" />);
    expect(folder().getByText("Loading…")).toBeTruthy();
    expect(file().getByRole("heading", { name: "README.md" })).toBeTruthy();
  });

  it("goes back from the file to the folder", () => {
    render(<ArtifactsWorkspace />);
    fireEvent.click(screen.getByText("scratch.txt"));
    fireEvent.click(screen.getByRole("button", { name: "Back to the folder" }));
    expect(file().getByText("Choose a file to see what is in it.")).toBeTruthy();
  });

  it("reads the folder again on request", () => {
    render(<ArtifactsWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Reload folder" }));
    expect(filesState.reload).toHaveBeenCalled();
  });

  it("selects a text file, fetches it and previews its bytes", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("hello world")));
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("scratch.txt").closest("button")!);
    await waitFor(() => expect(screen.getByTestId("monaco-fallback").textContent).toBe("hello world"));
    expect(fetchSpy).toHaveBeenCalledWith("/api/files/raw?path=scratch.txt", AUTHED);
    expect(file().getByText(/^Changed /)).toBeTruthy();
    expect(screen.getAllByTitle("scratch.txt").length).toBeGreaterThanOrEqual(1);
  });

  it("does not read a file that is no text, and still downloads it", async () => {
    filesState.fetchFileBlob.mockResolvedValue(new Blob(["bin"]));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("raw.bin").closest("button")!);
    expect(screen.getByText("This kind of file cannot be shown here. Download it instead.")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    await waitFor(() => expect(filesState.fetchFileBlob).toHaveBeenCalledWith("raw.bin"));
  });

  it("shows the HTTP error when the file preview fetch fails", async () => {
    fetchSpy.mockImplementation(() => Promise.resolve(textResponse("", {}, false, 404)));
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("scratch.txt").closest("button")!);
    expect(await screen.findByText("The file could not be read: HTTP 404")).toBeTruthy();
  });

  it("refuses an over-cap file from the Content-Length header without reading the body", async () => {
    const BIG = previewMaxBytes + 1;
    const res = textResponse("", { "content-length": String(BIG) });
    fetchSpy.mockResolvedValue(res);
    render(<ArtifactsWorkspace />);

    fireEvent.click(screen.getByText("big.log").closest("button")!);
    expect(
      await screen.findByText(`This file is too large to show here (${humanSize(BIG)}; the limit is 2.0 MB). Download it instead.`),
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
    expect(
      await screen.findByText(`This file is too large to show here (${humanSize(BIG)}; the limit is 2.0 MB). Download it instead.`),
    ).toBeTruthy();
    expect(screen.queryByTestId("monaco-fallback")).toBeNull();
    cleanup();

    // Missing header: the body length is the only measurement.
    fetchSpy.mockResolvedValue(textResponse(body));
    render(<ArtifactsWorkspace />);
    fireEvent.click(screen.getByText("big.log").closest("button")!);
    expect(await screen.findByText(/^This file is too large/)).toBeTruthy();
  });

  it("surfaces the unsafe-path rejection without fetching", async () => {
    filesState.isSafe.mockImplementation((p: string) => p !== "notes/README.md");
    render(<ArtifactsWorkspace initialPath="notes/README.md" />);

    expect(await screen.findByText("This path leads out of the workspace, so it is not opened.")).toBeTruthy();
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

    fireEvent.click(screen.getByRole("button", { name: "Download" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(await screen.findByText("The download failed: blob down")).toBeTruthy();
  });
});

// ─────────────── one copy of the rules, one copy of the dialog + workspace ───────────────

describe("the Artifacts row and its shared pieces share one copy of the rules", () => {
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
    expect(lib).toContain("export function tooLargeReason");
    expect(lib).toContain("export function fileManagerHash");
    expect(lib).toContain("export function looksLikePath");
  });

  it("wires ArtifactsV2 into the App's dispatch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/artifacts")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/knowledge\/artifacts"\)\.then\(\(m\) => \(\{ default: m\.ArtifactsV2 \}\)\)/,
    );
    expect(app).toMatch(/active === "artifacts" \? \(\s*<ArtifactsV2 \/>\s*\) :/);

  });
});
