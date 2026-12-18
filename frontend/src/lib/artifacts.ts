import { authHeaders } from "@/app/api";
import { bytes as humanSize } from "@/app/format";
import {
  File as FileIcon,
  FileCode2,
  FileJson2,
  FileText,
  FileType2,
  Globe,
  Image as ImageIcon,
  PenLine,
  Shapes,
  type LucideIcon,
} from "lucide-react";
import type {
  ArtifactListResponse,
  ArtifactListResponseEntriesItem,
} from "@/app/api/types.generated";


// The artifact domain: what a stored artifact IS, how to classify it, and how to
// get its bytes. The daemon indexes every agent output and inbound channel file
// (M822); metadata comes from /api/artifacts, bytes from the binary
// /api/artifact/raw route. Artifacts are content-addressed — read + delete only.
//
// This lived inside views/Files.tsx until the 2026-09 IA pass, which made four
// unrelated modules (the Artifacts gallery, Inbox, ChannelSessions and the file
// manager workspace) import domain logic *from a view*. A view is a screen, not
// a module other screens depend on; the dependency is why the Files/Artifacts
// duplicate pair could not be merged without breaking the inbox.
//
// It lived inside the artifacts FEATURE until W5.3, which made four other
// modules (the inbox, the channels view, the file manager and the shared
// layer) import it from a feature. The same argument applies: what several
// screens share belongs in the shared layer, not in one feature's pocket.
//
// V2-3f-4 moved the rest of the gallery's rules UP here (R2 — the V2 layer may
// not import a feature): the category table, the bucket fold, the search
// match, the card window, the `#files` deep-link parser, the path heuristic,
// the pretty-printer, the preview-cap sentinel and the confirm/toast
// sentences. BOTH shells (the V2 surface and the legacy page) read this copy.

export type ArtifactEntry = {
  id: ArtifactListResponseEntriesItem["id"];
  ref: ArtifactListResponseEntriesItem["ref"];
  name?: ArtifactListResponseEntriesItem["name"];
  mime?: ArtifactListResponseEntriesItem["mime"];
  kind?: ArtifactListResponseEntriesItem["kind"];
  source?: ArtifactListResponseEntriesItem["source"];
  sender?: ArtifactListResponseEntriesItem["sender"];
  corr?: ArtifactListResponseEntriesItem["corr"];
  size?: ArtifactListResponseEntriesItem["size"];
  created_ms?: ArtifactListResponseEntriesItem["created_ms"];
  caption?: ArtifactListResponseEntriesItem["caption"];};

export type ArtifactList = {
  count: ArtifactListResponse["count"];
  entries: ArtifactListResponse["entries"];};

// isImage decides whether an entry renders as a gallery thumbnail.
export function isImage(e: ArtifactEntry): boolean {
  return e.kind === "image" || (e.mime ?? "").toLowerCase().startsWith("image/");
}

// isRunInternal flags an entry that is a RUN BYPRODUCT, not something a human or
// agent deliberately produced or uploaded: the agent loop offloads any large tool
// output (code-exec / introspect / shell / skill stdout > the artifact threshold)
// to the blob store and auto-indexes it as kind="tool-output", source="run". These
// pile up fast and drown the real files/artifacts. The galleries hide them by
// default (a toggle reveals them); the bytes stay retrievable by raw_ref from the
// run, so nothing is lost — they just don't clutter the human-facing view.
export function isRunInternal(e: ArtifactEntry): boolean {
  return e.kind === "tool-output" || e.source === "run";
}

// isPdf / textKind classify an entry for inline preview (M842). textKind returns
// "markdown" | "json" | "code" | "text" for text-like artifacts, or "" otherwise —
// driving how the preview pane renders the fetched bytes.
export function isPdf(e: ArtifactEntry): boolean {
  return (e.mime ?? "").toLowerCase().includes("pdf") || (e.name ?? "").toLowerCase().endsWith(".pdf");
}

export function textKind(e: ArtifactEntry): "markdown" | "json" | "code" | "text" | "" {
  const mime = (e.mime ?? "").toLowerCase();
  const name = (e.name ?? "").toLowerCase();
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  if (mime === "text/markdown" || ext === "md" || ext === "markdown") return "markdown";
  if (mime.includes("json") || ext === "json") return "json";
  if (
    ["js", "ts", "tsx", "jsx", "go", "py", "rs", "java", "c", "cpp", "h", "sh", "yaml", "yml", "toml", "css", "html", "xml", "sql"].includes(ext) ||
    mime.includes("javascript") ||
    mime.includes("yaml") ||
    mime.includes("xml")
  )
    return "code";
  if (mime.startsWith("text/") || ["txt", "log", "csv", "tsv", "ini", "env", "conf"].includes(ext)) return "text";
  // Unknown mime with a known-text-ish nothing → not previewable as text.
  return "";
}

// categoryOf buckets an entry for the Artifacts gallery (M931): the file types
// agents actually produce, each with its own preview treatment. Checked before
// textKind so html/svg get their dedicated buckets rather than "code"/"image".
export type ArtifactCategory = "image" | "svg" | "html" | "pdf" | "markdown" | "json" | "code" | "text" | "other";

export function categoryOf(e: ArtifactEntry): ArtifactCategory {
  const mime = (e.mime ?? "").toLowerCase();
  const name = (e.name ?? "").toLowerCase();
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  if (mime.includes("svg") || ext === "svg") return "svg";
  if (isImage(e)) return "image";
  if (mime === "text/html" || ext === "html" || ext === "htm") return "html";
  if (isPdf(e)) return "pdf";
  const t = textKind(e);
  return t === "" ? "other" : t;
}

// previewMaxBytes caps inline text fetches so a giant artifact can't hang the UI.
export const previewMaxBytes = 2 * 1024 * 1024;

// rawURL builds the binary URL for an entry. Fetch callers attach bearer auth;
// browser navigations must use a Blob URL produced by fetchRawBlob instead.
export function rawURL(e: ArtifactEntry, download = false): string {
  const params = new URLSearchParams({ ref: e.ref });
  if (e.mime) params.set("mime", e.mime);
  if (download) {
    params.set("download", "1");
    params.set("name", e.name || `${e.kind || "artifact"}-${e.id}`);
  }
  return `/api/artifact/raw?${params.toString()}`;
}

export async function fetchRawBlob(e: ArtifactEntry, download = false): Promise<Blob> {
  const res = await fetch(rawURL(e, download), { headers: authHeaders() });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

export async function downloadArtifact(e: ArtifactEntry): Promise<void> {
  const blob = await fetchRawBlob(e, true);
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = e.name || `${e.kind || "artifact"}-${e.id}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

// ── the Artifacts gallery's rules (moved UP out of the feature, V2-3f-4) ────

// CATEGORY_META is the gallery's display order and vocabulary.
export const CATEGORY_META: { key: ArtifactCategory; label: string; icon: LucideIcon }[] = [
  { key: "image", label: "Images", icon: ImageIcon },
  { key: "svg", label: "SVG", icon: Shapes },
  { key: "html", label: "HTML", icon: Globe },
  { key: "markdown", label: "Markdown", icon: PenLine },
  { key: "json", label: "JSON", icon: FileJson2 },
  { key: "code", label: "Code", icon: FileCode2 },
  { key: "pdf", label: "PDF", icon: FileType2 },
  { key: "text", label: "Text", icon: FileText },
  { key: "other", label: "Other", icon: FileIcon },
];

// groupByCategory buckets entries in CATEGORY_META order, dropping empty buckets.
export function groupByCategory(entries: ArtifactEntry[]): { key: ArtifactCategory; entries: ArtifactEntry[] }[] {
  const buckets = new Map<ArtifactCategory, ArtifactEntry[]>();
  for (const e of entries) {
    const c = categoryOf(e);
    const list = buckets.get(c);
    if (list) list.push(e);
    else buckets.set(c, [e]);
  }
  return CATEGORY_META.filter((m) => buckets.has(m.key)).map((m) => ({ key: m.key, entries: buckets.get(m.key)! }));
}

// matchesQuery does a cheap case-insensitive match over the fields a human
// would search by: name, caption, source, sender.
export function matchesQuery(e: ArtifactEntry, q: string): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return [e.name, e.caption, e.source, e.sender].some((f) => (f ?? "").toLowerCase().includes(needle));
}

// ARTIFACT_CARD_WINDOW caps how many artifact tiles render at once.
// /api/artifacts has no cursor (kind/source/corr filters only), so the list
// arrives whole — the window keeps a big gallery from ballooning the DOM and
// grows client-side via the Load-more footer. Section headers and category
// chips keep the FULL counts; only the rendered tiles are windowed.
export const ARTIFACT_CARD_WINDOW = 60;

// windowGroups slices grouped entries down to a total budget of `limit` cards,
// preserving group order, and drops groups that end up empty.
export function windowGroups(
  groups: { key: ArtifactCategory; entries: ArtifactEntry[] }[],
  limit: number,
): { key: ArtifactCategory; entries: ArtifactEntry[]; total: number }[] {
  let budget = limit;
  const out: { key: ArtifactCategory; entries: ArtifactEntry[]; total: number }[] = [];
  for (const g of groups) {
    if (budget <= 0) break;
    const take = Math.min(g.entries.length, budget);
    budget -= take;
    out.push({ key: g.key, entries: g.entries.slice(0, take), total: g.entries.length });
  }
  return out;
}

// COLLECT_DAYS is the staleness cutoff the Collect action reaps at (M845).
export const COLLECT_DAYS = 30;

// entryFromHash reads the legacy `#files[?path=…]` deep link. `#files` is an
// alias for this view (nav.tsx VIEW_ALIASES), and it means "open the file
// manager" — optionally on a specific path, which is what the Artifacts viewer's
// "file manager" button links to.
export function fileManagerHash(hash: string): { workspace: boolean; path: string } {
  const [id, q] = hash.replace(/^#\/?/, "").split("?");
  if (id !== "files") return { workspace: false, path: "" };
  return { workspace: true, path: new URLSearchParams(q || "").get("path") || "" };
}

// looksLikePath is a cheap heuristic — does the ref look like a POSIX path?
// Returns null when it doesn't (so the File Manager button stays hidden for
// content-addressed blobs / channel refs).
export function looksLikePath(ref?: string): string | null {
  if (!ref) return null;
  if (ref.startsWith("/") || /^[A-Za-z]:/.test(ref)) return null;
  if (ref.includes("\0")) return null;
  // must contain at least one path separator, OR end in a known file extension
  if (ref.includes("/")) return ref;
  if (/\.(md|txt|json|ya?ml|toml|sh|ts|tsx|js|jsx|go|py|rs|html|css|sql)$/i.test(ref)) return ref;
  return null;
}

// prettyJSON re-indents a JSON artifact for the preview; a non-JSON body is
// shown as it came.
export function prettyJSON(s: string): string {
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

// tooLargeReason returns the sentinel `too_large:<bytes>` if the file exceeds
// the preview cap, otherwise null. The cap is the SAME `previewMaxBytes` the
// viewer uses — the two surfaces share one number.
export function tooLargeReason(contentLength: number | null, actualBytes?: number): string | null {
  // Prefer the Content-Length header when present (cheap; bails before the
  // round-trip completes). Fall back to the actual byte count we observed in
  // the body, which catches servers that lie or omit the header.
  const probe = actualBytes ?? contentLength;
  if (probe === null || probe === undefined) return null;
  return probe > previewMaxBytes ? `too_large:${probe}` : null;
}

// artifactDeleteConfirm is the ONE delete confirmation both shells ask.
export function artifactDeleteConfirm(e: Pick<ArtifactEntry, "id" | "name">): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return { title: "Delete artifact?", message: e.name || e.id, confirmLabel: "Delete", danger: true };
}

// artifactCollectConfirm is the ONE confirm the Collect action asks after the
// dry run answers how many stale files would go.
export function artifactCollectConfirm(count: number, bytes: number, days = COLLECT_DAYS): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: `Collect ${count} stale file${count === 1 ? "" : "s"}?`,
    message: `Permanently delete artifacts older than ${days} days (~${humanSize(bytes)}). The most recent files are kept.`,
    confirmLabel: "Collect",
    danger: true,
  };
}

// artifactCollectNothingToast is what the operator hears when the dry run finds
// nothing to reap.
export function artifactCollectNothingToast(days = COLLECT_DAYS): string {
  return `Nothing to collect — no files older than ${days} days.`;
}

// artifactCollectDoneToast reports what the reap actually removed.
export function artifactCollectDoneToast(count: number, bytes: number): string {
  return `Collected ${count} file${count === 1 ? "" : "s"} (~${humanSize(bytes)}).`;
}

// humanSize is the artifact domain's name for the shared byte formatter; the
// implementation lives in lib/format so every page agrees on it.
export { humanSize };
