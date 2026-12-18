// The artifact preview dialog — ONE implementation, both shells (V2-3f-4).
//
// WHY THIS EXISTS
//
// The Artifacts gallery opens a preview for any card: type badge, metadata
// column, the preview body (image / svg / pdf / sandboxed HTML / markdown /
// Monaco), fullscreen, download, delete and the "open in file manager" jump.
// That body sat inside the legacy page's hand-rolled `Modal` viewer — a legacy
// primitive the V2 layer may not borrow, and a second implementation nobody
// wants.
//
// So the viewer is a Radix Dialog on the V2 skin, written ONCE, and BOTH shells
// open it: the V2 gallery (`components/v2/knowledge/artifacts.tsx`) and the
// legacy page (`features/artifacts/components/page.tsx`), which the console
// still serves while the V2 flag is off. The rules — the category, the path
// heuristic, the preview cap, the raw URL, the pretty-printer — come from
// `lib/artifacts.ts`; this file is presentation and the callbacks.
import * as React from "react";
import { Download, FolderTree, Loader2, Maximize2, Minimize2, Trash2, X } from "lucide-react";
import { authHeaders } from "@/app/api";
import { cn, fmtTime } from "@/app/utils";
import { BlobArtifact } from "@/components/BlobArtifact";
import { Markdown } from "@/components/Markdown";
import { MonacoView } from "@/components/MonacoView";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import {
  categoryOf,
  downloadArtifact,
  humanSize,
  looksLikePath,
  previewMaxBytes,
  prettyJSON,
  rawURL,
  type ArtifactCategory,
  type ArtifactEntry,
} from "@/lib/artifacts";

export function ArtifactViewerDialog({
  entry,
  onClose,
  onDelete,
  onOpenInFileManager,
}: {
  entry: ArtifactEntry;
  onClose: () => void;
  onDelete: () => void;
  onOpenInFileManager: (path: string) => void;
}) {
  const [full, setFull] = React.useState(false);
  const category = categoryOf(entry);

  // "Open in File Manager" only makes sense when the artifact's `ref` is a
  // path-shaped string (e.g. "notes/README.md" written by the coding/file
  // tools). Raw blob hashes and inbound channel refs are content addresses,
  // not FS paths, so the button stays hidden for those.
  const filePath = looksLikePath(entry.ref);
  // Switches the surface into file-manager mode on that path.
  const openInFileManager = () => {
    if (filePath) onOpenInFileManager(filePath);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        size={full ? "full" : "lg"}
        hideClose
        className={full ? "max-w-none" : "w-full max-w-4xl"}
      >
        <DialogTitle className="sr-only">{`Artifact preview: ${entry.name || entry.id}`}</DialogTitle>
        <DialogDescription className="sr-only">
          {`${category} artifact · ${humanSize(entry.size)}`}
        </DialogDescription>
        <div className="flex items-center gap-2 border-b border-line-default px-inline py-block">
          <Badge tone="accent">{category}</Badge>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink-primary">
            {entry.name || entry.id}
          </span>
          {filePath && (
            <Button
              variant="ghost"
              size="sm"
              onClick={openInFileManager}
              title={`Open ${filePath} in the File Manager workspace`}
            >
              <FolderTree className="size-3.5" /> file manager
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setFull((v) => !v)}
            className="px-1.5"
            title={full ? "Exit fullscreen" : "Fullscreen"}
            aria-label={full ? "Exit fullscreen" : "Fullscreen"}
          >
            {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void downloadArtifact(entry).catch(console.error)}
            className="px-1.5"
            title="Download"
            aria-label="Download"
          >
            <Download className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            className="px-1.5"
            title="Delete"
            aria-label="Delete"
          >
            <Trash2 className="size-4" />
          </Button>
          <DialogClose asChild>
            <Button variant="ghost" size="sm" className="px-1.5" aria-label="Close viewer">
              <X className="size-4" />
            </Button>
          </DialogClose>
        </div>
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Persistent metadata column on the left — full-height, narrow,
              readable. The body region keeps the centred preview. */}
          <aside className="hidden w-52 shrink-0 flex-col gap-1 overflow-auto border-r border-line-default bg-surface-raised/40 p-3 text-[11px] text-ink-muted md:flex">
            <div className="text-xs font-semibold uppercase tracking-normal text-ink-secondary">
              Metadata
            </div>
            {entry.name && <MetaField label="name" value={entry.name} />}
            {entry.ref && <MetaField label="ref" value={entry.ref} mono />}
            {entry.mime && <MetaField label="mime" value={entry.mime} mono />}
            {entry.kind && entry.kind !== "file" && <MetaField label="kind" value={entry.kind} />}
            {entry.source && <MetaField label="source" value={entry.source} />}
            {entry.sender && <MetaField label="from" value={entry.sender} />}
            {entry.corr && <MetaField label="corr" value={entry.corr} mono />}
            <MetaField label="size" value={humanSize(entry.size)} />
            <MetaField label="created" value={fmtTime(entry.created_ms)} />
            {entry.caption && (
              <div className="mt-2">
                <div className="text-ink-secondary">caption</div>
                <div className="text-ink-primary/90">“{entry.caption}”</div>
              </div>
            )}
          </aside>
          {/* Preview body. md+ works with the metadata column; below md the
              column collapses and the preview fills width. */}
          <div className="min-h-0 flex-1 overflow-auto bg-surface-raised/40 p-3">
            <ArtifactPreviewBody entry={entry} category={category} full={full} />
          </div>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-line-default px-inline py-block text-[11px] text-ink-muted md:hidden">
          {entry.source && <span>source: {entry.source}</span>}
          {entry.sender && <span>from: {entry.sender}</span>}
          {entry.mime && <span>{entry.mime}</span>}
          <span>{humanSize(entry.size)}</span>
          <span>{fmtTime(entry.created_ms)}</span>
          {entry.caption && <span className="text-ink-secondary">“{entry.caption}”</span>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// MetaField is one metadata row inside the persistent column. Mono-styled
// values render longer refs/IDs/paths on one line without wrapping the layout.
function MetaField({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="leading-tight">
      <div className="text-[10px] uppercase tracking-normal text-ink-muted/80">{label}</div>
      <div
        className={cn("break-all text-ink-primary/90", mono && "font-mono text-[11px]")}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}

// ArtifactPreviewBody renders the artifact by category. HTML artifacts render
// inside a fully-sandboxed iframe via srcdoc. Security (VULN-008): the sandbox
// grants NO tokens — in particular no `allow-scripts` — so artifact markup
// (which is attacker-influenceable via channel/agent output) is shown as STATIC
// HTML/CSS and cannot execute JavaScript. Combined with the absent
// `allow-same-origin`, the frame can neither run scripts nor reach the console's
// token/API/cookies. `referrerpolicy=no-referrer` keeps the parent URL out of
// any markup-triggered request.
function ArtifactPreviewBody({
  entry,
  category,
  full,
}: {
  entry: ArtifactEntry;
  category: ArtifactCategory;
  full: boolean;
}) {
  const fetchText =
    category === "html" || category === "markdown" || category === "json" || category === "code" || category === "text";
  const [text, setText] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!fetchText) return;
    if ((entry.size ?? 0) > previewMaxBytes) {
      setErr(`File is too large to preview inline (${humanSize(entry.size)}) — download it.`);
      return;
    }
    let cancelled = false;
    setText(null);
    setErr(null);
    fetch(rawURL(entry), { headers: authHeaders() })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((t) => !cancelled && setText(category === "json" ? prettyJSON(t) : t))
      .catch((e) => !cancelled && setErr((e as Error).message));
    return () => {
      cancelled = true;
    };
  }, [entry, category, fetchText]);

  const frameH = full ? "h-full min-h-[60vh]" : "h-[68vh]";

  if (category === "image" || category === "svg") {
    return (
      <BlobArtifact
        entry={entry}
        kind="image"
        alt={entry.caption || entry.name || "artifact"}
        className={cn("mx-auto rounded-control", full ? "max-h-full" : "max-h-[68vh]", category === "svg" && "bg-white p-3")}
      />
    );
  }
  if (category === "pdf") {
    return (
      <BlobArtifact
        entry={entry}
        kind="pdf"
        title={entry.name || "pdf"}
        className={cn("w-full rounded-control border border-line-default bg-white", frameH)}
      />
    );
  }
  if (!fetchText) {
    return (
      <p className="py-12 text-center text-sm text-ink-muted">
        No inline preview for this file type — use Download.
      </p>
    );
  }
  if (err) return <p className="py-12 text-center text-sm text-ink-muted">{err}</p>;
  if (text === null) {
    return (
      <p className="flex items-center justify-center gap-2 py-12 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" /> loading…
      </p>
    );
  }
  if (category === "html") {
    return (
      <iframe
        srcDoc={text}
        sandbox=""
        referrerPolicy="no-referrer"
        title={entry.name || "html"}
        className={cn("w-full rounded-control border border-line-default bg-white", frameH)}
      />
    );
  }
  if (category === "markdown") {
    return <Markdown source={text} className="prose-sm max-w-none text-sm text-ink-primary/90" />;
  }
  // code / json / text → Monaco. Monaco's built-in JSON formatter handles the
  // json case out of the box (its language id is "json"). The path picker
  // keeps syntax highlighting reasonable for every text-shaped artifact.
  return (
    <MonacoView
      value={text}
      path={entry.name || `artifact.${category}`}
      readOnly
      height={Math.min(560, text.split("\n").length * 18 + 60)}
    />
  );
}
