// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";

const getJSON = vi.fn();
const postAction = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
  authHeaders: () => new Headers({ Authorization: "Bearer test-token" }),
}));

import {
  ARTIFACT_CARD_WINDOW,
  CATEGORY_META,
  COLLECT_DAYS,
  artifactCollectConfirm,
  artifactCollectDoneToast,
  artifactCollectNothingToast,
  artifactDeleteConfirm,
  categoryOf,
  downloadArtifact,
  fetchRawBlob,
  fileManagerHash,
  groupByCategory,
  humanSize,
  isImage,
  isPdf,
  isRunInternal,
  looksLikePath,
  matchesQuery,
  previewMaxBytes,
  prettyJSON,
  rawURL,
  textKind,
  tooLargeReason,
  windowGroups,
  type ArtifactCategory,
  type ArtifactEntry,
} from "@/lib/artifacts";
import { BlobArtifact } from "@/components/BlobArtifact";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => {
  getJSON.mockReset();
  postAction.mockReset();
  postAction.mockResolvedValue({});
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-artifact");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Blob(["img"], { type: "image/png" })));
});

describe("pure helpers", () => {
  it("isImage by kind or mime", () => {
    expect(isImage({ id: "1", ref: "r", kind: "image" })).toBe(true);
    expect(isImage({ id: "1", ref: "r", mime: "image/png" })).toBe(true);
    expect(isImage({ id: "1", ref: "r", kind: "tool-output", mime: "text/plain" })).toBe(false);
  });
  it("rawURL carries ref + mime, and download params when asked", () => {
    expect(rawURL({ id: "1", ref: "abc", mime: "image/png" })).toBe("/api/artifact/raw?ref=abc&mime=image%2Fpng");
    const dl = rawURL({ id: "1", ref: "abc", mime: "image/png", name: "x.png" }, true);
    expect(dl).toContain("download=1");
    expect(dl).toContain("name=x.png");
  });
  it("isPdf by mime or extension", () => {
    expect(isPdf({ id: "1", ref: "r", mime: "application/pdf" })).toBe(true);
    expect(isPdf({ id: "1", ref: "r", name: "report.PDF" })).toBe(true);
    expect(isPdf({ id: "1", ref: "r", mime: "text/plain" })).toBe(false);
  });
  it("textKind classifies markdown/json/code/text and binary", () => {
    expect(textKind({ id: "1", ref: "r", mime: "text/markdown" })).toBe("markdown");
    expect(textKind({ id: "1", ref: "r", name: "notes.md" })).toBe("markdown");
    expect(textKind({ id: "1", ref: "r", mime: "application/json" })).toBe("json");
    expect(textKind({ id: "1", ref: "r", name: "main.go" })).toBe("code");
    expect(textKind({ id: "1", ref: "r", name: "data.csv", mime: "text/csv" })).toBe("text");
    expect(textKind({ id: "1", ref: "r", mime: "application/octet-stream" })).toBe("");
    expect(textKind({ id: "1", ref: "r", mime: "image/png" })).toBe("");
  });
  it("isRunInternal flags offloaded tool outputs but not real files/uploads", () => {
    expect(isRunInternal({ id: "1", ref: "r", kind: "tool-output", source: "run" })).toBe(true);
    expect(isRunInternal({ id: "1", ref: "r", source: "run" })).toBe(true);
    expect(isRunInternal({ id: "1", ref: "r", kind: "image", source: "telegram" })).toBe(false);
    expect(isRunInternal({ id: "1", ref: "r", kind: "download", source: "fetch" })).toBe(false);
    expect(isRunInternal({ id: "1", ref: "r", kind: "file", name: "report.md" })).toBe(false);
  });
});

// CLI-004: the PDF preview frame renders agent-authored bytes from a blob: URL.
// Its sibling in Artifacts.tsx has always carried sandbox="" (empty value = every
// permission withheld: no scripts, no forms, no top-level navigation) plus
// referrerPolicy="no-referrer". This frame omitted both. Three outer controls
// currently keep hostile content out of it — categoryOf orders svg/html ahead of
// pdf, safeContentType allowlists the served type, and the console CSP has no
// frame-src so default-src 'none' blocks the frame entirely — but the frame's own
// attributes are the layer that survives any of those changing.
describe("BlobArtifact pdf frame is sandboxed (CLI-004)", () => {
  it("renders the pdf preview with sandbox and no-referrer", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Blob(["%PDF-1.7"], { type: "application/pdf" })),
    );
    render(<BlobArtifact entry={{ id: "1", ref: "abc", mime: "application/pdf", name: "doc.pdf" }} kind="pdf" />);

    const frame = (await waitFor(() => {
      const f = document.querySelector("iframe");
      expect(f).toBeTruthy();
      return f;
    })) as HTMLIFrameElement;

    // Present AND empty — sandbox="allow-scripts" would defeat the point.
    expect(frame.hasAttribute("sandbox")).toBe(true);
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  });
});

// ───────────────── the gallery's rules, moved UP to lib (V2-3f-4) ────────────

const entry = (over: Partial<ArtifactEntry>): ArtifactEntry => ({ id: "x", ref: "r", ...over });

describe("CATEGORY_META", () => {
  it("lists the nine buckets in display order with their labels and icons", () => {
    expect(CATEGORY_META.map((m) => m.key)).toEqual([
      "image",
      "svg",
      "html",
      "markdown",
      "json",
      "code",
      "pdf",
      "text",
      "other",
    ]);
    expect(CATEGORY_META.map((m) => m.label)).toEqual([
      "Images",
      "SVG",
      "HTML",
      "Markdown",
      "JSON",
      "Code",
      "PDF",
      "Text",
      "Other",
    ]);
    for (const m of CATEGORY_META) {
      expect(m.icon, m.key).toBeTruthy();
    }
  });
});

describe("categoryOf", () => {
  it("buckets svg and html before image and code, and pdf before text", () => {
    expect(categoryOf(entry({ name: "chart.svg", mime: "image/svg+xml" }))).toBe("svg");
    expect(categoryOf(entry({ name: "x.png", mime: "image/png" }))).toBe("image");
    expect(categoryOf(entry({ kind: "image" }))).toBe("image");
    expect(categoryOf(entry({ name: "report.html", mime: "text/html" }))).toBe("html");
    expect(categoryOf(entry({ name: "page.htm" }))).toBe("html");
    expect(categoryOf(entry({ mime: "text/html" }))).toBe("html");
    expect(categoryOf(entry({ name: "doc.pdf", mime: "application/pdf" }))).toBe("pdf");
    expect(categoryOf(entry({ name: "notes.md" }))).toBe("markdown");
    expect(categoryOf(entry({ name: "data.json" }))).toBe("json");
    expect(categoryOf(entry({ name: "main.go" }))).toBe("code");
    expect(categoryOf(entry({ name: "run.log" }))).toBe("text");
    expect(categoryOf(entry({ name: "blob.bin", mime: "application/octet-stream" }))).toBe("other");
  });
});

describe("groupByCategory", () => {
  it("buckets in CATEGORY_META order, keeps entry order and drops empty buckets", () => {
    const groups = groupByCategory([
      entry({ id: "j1", name: "b.json" }),
      entry({ id: "i1", name: "a.png", mime: "image/png" }),
      entry({ id: "h1", name: "c.html" }),
      entry({ id: "j2", name: "d.json" }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["image", "html", "json"]);
    expect(groups.find((g) => g.key === "json")!.entries.map((e) => e.id)).toEqual(["j1", "j2"]);
  });

  it("returns nothing for an empty list", () => {
    expect(groupByCategory([])).toEqual([]);
  });
});

describe("matchesQuery", () => {
  it("matches name, caption, source and sender case-insensitively", () => {
    const e = entry({ name: "Report.HTML", caption: "Weekly Summary", source: "telegram", sender: "Ersin" });
    expect(matchesQuery(e, "")).toBe(true);
    expect(matchesQuery(e, "report")).toBe(true);
    expect(matchesQuery(e, "weekly")).toBe(true);
    expect(matchesQuery(e, "TELEGRAM")).toBe(true);
    expect(matchesQuery(e, "ersin")).toBe(true);
    expect(matchesQuery(e, "nope")).toBe(false);
  });

  it("treats missing fields as empty strings", () => {
    expect(matchesQuery(entry({}), "x")).toBe(false);
    expect(matchesQuery(entry({}), "")).toBe(true);
  });
});

describe("windowGroups", () => {
  const group = (key: ArtifactCategory, n: number) => ({
    key,
    entries: Array.from({ length: n }, (_, i) => entry({ id: `${key}-${i}` })),
  });

  it("keeps the window at 60 cards, the collect cutoff at 30 days and the preview cap at 2 MiB", () => {
    expect(ARTIFACT_CARD_WINDOW).toBe(60);
    expect(COLLECT_DAYS).toBe(30);
    expect(previewMaxBytes).toBe(2 * 1024 * 1024);
  });

  it("spends one card budget across groups in order and keeps each group's total", () => {
    const out = windowGroups([group("image", 3), group("json", 3), group("text", 2)], 4);
    expect(out.map((g) => [g.key, g.entries.length, g.total])).toEqual([
      ["image", 3, 3],
      ["json", 1, 3],
    ]);
    expect(out[1].entries[0].id).toBe("json-0");
  });

  it("drops everything at a zero budget and passes everything through under the budget", () => {
    expect(windowGroups([group("image", 2)], 0)).toEqual([]);
    const all = windowGroups([group("image", 2), group("json", 1)], 60);
    expect(all.map((g) => g.entries.length)).toEqual([2, 1]);
    expect(all.map((g) => g.total)).toEqual([2, 1]);
  });
});

describe("fileManagerHash", () => {
  it("opens the file manager for the legacy #files alias and reads the path", () => {
    expect(fileManagerHash("#files")).toEqual({ workspace: true, path: "" });
    expect(fileManagerHash("#/files")).toEqual({ workspace: true, path: "" });
    expect(fileManagerHash("#files?path=notes%2FREADME.md")).toEqual({
      workspace: true,
      path: "notes/README.md",
    });
    expect(fileManagerHash("#files?path=notes/README.md")).toEqual({
      workspace: true,
      path: "notes/README.md",
    });
  });

  it("leaves every other hash in gallery mode", () => {
    expect(fileManagerHash("#artifacts")).toEqual({ workspace: false, path: "" });
    expect(fileManagerHash("")).toEqual({ workspace: false, path: "" });
    expect(fileManagerHash("#data?path=notes/README.md")).toEqual({ workspace: false, path: "" });
  });
});

describe("looksLikePath", () => {
  it("accepts a relative path and a bare known filename", () => {
    expect(looksLikePath("notes/README.md")).toBe("notes/README.md");
    expect(looksLikePath("README.md")).toBe("README.md");
    expect(looksLikePath("src/main.go")).toBe("src/main.go");
    expect(looksLikePath("config.YAML")).toBe("config.YAML");
  });

  it("rejects empty refs, absolute paths, NUL bytes and content-addressed refs", () => {
    expect(looksLikePath("")).toBeNull();
    expect(looksLikePath(undefined)).toBeNull();
    expect(looksLikePath("/etc/passwd")).toBeNull();
    expect(looksLikePath("C:notes/README.md")).toBeNull();
    expect(looksLikePath("notes/a\0b.md")).toBeNull();
    expect(looksLikePath("blob:deadbeef")).toBeNull();
    expect(looksLikePath("deadbeef0123")).toBeNull();
    expect(looksLikePath("photo.png")).toBeNull();
  });
});

describe("prettyJSON", () => {
  it("indents valid JSON with two spaces", () => {
    expect(prettyJSON('{"a":1,"b":[1,2]}')).toBe('{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}');
    expect(prettyJSON("123")).toBe("123");
  });

  it("returns an unparseable body unchanged", () => {
    expect(prettyJSON("{not json")).toBe("{not json");
    expect(prettyJSON("")).toBe("");
  });
});

describe("tooLargeReason", () => {
  it("returns null at or under the cap and the sentinel past it", () => {
    expect(tooLargeReason(null)).toBeNull();
    expect(tooLargeReason(null, 0)).toBeNull();
    expect(tooLargeReason(previewMaxBytes)).toBeNull();
    expect(tooLargeReason(previewMaxBytes + 1)).toBe(`too_large:${previewMaxBytes + 1}`);
    expect(tooLargeReason(null, previewMaxBytes * 2)).toBe(`too_large:${previewMaxBytes * 2}`);
  });

  it("prefers the observed body bytes over the Content-Length header", () => {
    expect(tooLargeReason(1024, previewMaxBytes * 5)).toBe(`too_large:${previewMaxBytes * 5}`);
    expect(tooLargeReason(previewMaxBytes * 10, 1024)).toBeNull();
  });
});

describe("the shared confirm and toast sentences", () => {
  it("names the artifact, or its id, in the delete confirmation", () => {
    expect(artifactDeleteConfirm({ id: "a1", name: "report.html" })).toEqual({
      title: "Delete artifact?",
      message: "report.html",
      confirmLabel: "Delete",
      danger: true,
    });
    expect(artifactDeleteConfirm({ id: "a1" })).toEqual({
      title: "Delete artifact?",
      message: "a1",
      confirmLabel: "Delete",
      danger: true,
    });
  });

  it("pluralizes the collect confirmation and carries the cutoff and the size", () => {
    expect(artifactCollectConfirm(1, 2048)).toEqual({
      title: "Collect 1 stale file?",
      message: "Permanently delete artifacts older than 30 days (~2.0 KB). The most recent files are kept.",
      confirmLabel: "Collect",
      danger: true,
    });
    expect(artifactCollectConfirm(3, 2048, 7)).toEqual({
      title: "Collect 3 stale files?",
      message: "Permanently delete artifacts older than 7 days (~2.0 KB). The most recent files are kept.",
      confirmLabel: "Collect",
      danger: true,
    });
  });

  it("words the nothing-to-collect and done toasts", () => {
    expect(artifactCollectNothingToast()).toBe("Nothing to collect — no files older than 30 days.");
    expect(artifactCollectNothingToast(7)).toBe("Nothing to collect — no files older than 7 days.");
    expect(artifactCollectDoneToast(1, 2048)).toBe("Collected 1 file (~2.0 KB).");
    expect(artifactCollectDoneToast(2, 2048)).toBe("Collected 2 files (~2.0 KB).");
  });

  it("is the shared byte formatter under the artifact domain's name", () => {
    expect(humanSize(2048)).toBe("2.0 KB");
    expect(humanSize(0)).toBe("0 B");
    expect(humanSize(undefined)).toBe("—");
  });
});

describe("fetchRawBlob and downloadArtifact", () => {
  it("fetchRawBlob rejects a non-ok response with the HTTP status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 503 }));
    await expect(fetchRawBlob({ id: "1", ref: "abc", mime: "text/plain" })).rejects.toThrow("HTTP 503");
  });

  it("downloadArtifact fetches with the download flag, clicks an anchor and revokes the URL", async () => {
    let downloaded = "";
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    await downloadArtifact({ id: "1", ref: "abc", mime: "image/png", name: "x.png" });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "/api/artifact/raw?ref=abc&mime=image%2Fpng&download=1&name=x.png",
      { headers: expect.anything() },
    );
    expect(downloaded).toBe("x.png");
    expect(click).toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test-artifact");
  });
});
