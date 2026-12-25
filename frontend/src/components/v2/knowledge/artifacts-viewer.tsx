// The dialog that shows one file: a preview, what is known about it, and what can be done
// with it.
import * as React from "react";
import { Download, Loader2, Maximize2, Minimize2, Trash2, X } from "lucide-react";
import { authHeaders } from "@/app/api";
import { cn } from "@/app/utils";
import { BlobArtifact } from "@/components/BlobArtifact";
import { Markdown } from "@/components/Markdown";
import { MonacoView } from "@/components/MonacoView";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/v2/dialog";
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
import { whoName, type AgentNames } from "./who";
import { capital } from "./words";

export function ArtifactViewerDialog({
  entry,
  names,
  onClose,
  onDelete,
  onOpenInFileManager,
}: {
  entry: ArtifactEntry;
  names: AgentNames;
  onClose: () => void;
  onDelete: () => void;
  onOpenInFileManager: (path: string) => void;
}) {
  const ui = useUI();
  const [full, setFull] = React.useState(false);
  const category = categoryOf(entry);
  // Only a file that lies in the workspace has a path; the others are known by a hash.
  const filePath = looksLikePath(entry.ref);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size={full ? "full" : "lg"} hideClose className={full ? "max-w-none" : "w-full max-w-4xl"}>
        <div className="flex flex-wrap items-center gap-field-gap border-b border-line-subtle px-block py-inline">
          <div className="min-w-0 flex-1 basis-48">
            <DialogTitle className="truncate">{entry.name || entry.caption || "No name"}</DialogTitle>
            <DialogDescription className="truncate">{entry.caption || humanSize(entry.size)}</DialogDescription>
          </div>
          <div className="flex items-center">
            {filePath && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOpenInFileManager(filePath)}
                title={`Show ${filePath} in the workspace`}
              >
                Show in workspace
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void downloadArtifact(entry).catch((e: Error) => ui.toast(`The download failed: ${e.message}`, "error"))}
              title="Download"
              aria-label="Download"
            >
              <Download />
            </Button>
            <Button variant="ghost" size="icon" className="hover:text-status-bad" onClick={onDelete} title="Delete" aria-label="Delete">
              <Trash2 />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setFull((v) => !v)}
              title={full ? "Exit fullscreen" : "Fullscreen"}
              aria-label={full ? "Exit fullscreen" : "Fullscreen"}
            >
              {full ? <Minimize2 /> : <Maximize2 />}
            </Button>
            <DialogClose asChild>
              <Button variant="ghost" size="icon" title="Close" aria-label="Close viewer">
                <X />
              </Button>
            </DialogClose>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-auto md:flex-row md:overflow-hidden">
          <div className="min-h-0 min-w-0 flex-1 shrink-0 p-inline md:shrink md:overflow-auto">
            <ArtifactPreviewBody entry={entry} category={category} full={full} />
          </div>
          <dl
            aria-label="Details"
            className="grid shrink-0 grid-cols-2 content-start gap-inline p-block text-sm md:w-56 md:grid-cols-1 md:overflow-auto md:border-l md:border-line-subtle"
          >
            <Detail label="From" value={entry.source && capital(whoName(entry.source, names).replaceAll("_", " "))} />
            <Detail label="Sent by" value={entry.sender} />
            <Detail label="Added" value={entry.created_ms ? new Date(entry.created_ms).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : ""} />
            <Detail label="Size" value={humanSize(entry.size)} />
            <Detail label="Kind" value={entry.kind === "file" ? "" : entry.kind} />
            <Detail label="File type" value={entry.mime} mono />
            <Detail label="Run ID" value={entry.corr} mono />
            <Detail label={filePath ? "In the workspace" : "Stored as"} value={entry.ref} mono />
          </dl>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Detail({ label, value, mono }: { label: string; value?: string; mono?: boolean }) {
  if (!value) return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className={cn("break-all text-ink-primary", mono && "font-mono text-xs")} title={value}>
        {value}
      </dd>
    </div>
  );
}

// Markup comes from agents and channels, so it is not trusted. The frame grants nothing
// (`sandbox=""`): no scripts run in it, and it cannot reach the console's token, API or
// cookies. `no-referrer` keeps this address out of any request the markup makes.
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
      setErr(`This file is too large to show here (${humanSize(entry.size)}). Download it instead.`);
      return;
    }
    let cancelled = false;
    setText(null);
    setErr(null);
    fetch(rawURL(entry), { headers: authHeaders() })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((t) => !cancelled && setText(category === "json" ? prettyJSON(t) : t))
      .catch((e) => !cancelled && setErr(`The file could not be read: ${(e as Error).message}`));
    return () => {
      cancelled = true;
    };
  }, [entry, category, fetchText]);

  const frameH = full ? "h-full min-h-[60vh]" : "h-[50vh] md:h-[68vh]";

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
        className={cn("w-full rounded-control border border-line-subtle bg-white", frameH)}
      />
    );
  }
  if (!fetchText) {
    return (
      <p className="py-12 text-center text-sm text-ink-muted">
        This kind of file cannot be shown here. Download it instead.
      </p>
    );
  }
  if (err) return <p role="alert" className="py-12 text-center text-sm text-ink-muted">{err}</p>;
  if (text === null) {
    return (
      <p className="flex items-center justify-center gap-2 py-12 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" /> Loading…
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
        className={cn("w-full rounded-control border border-line-subtle bg-white", frameH)}
      />
    );
  }
  if (category === "markdown") {
    return <Markdown source={text} className="prose-sm max-w-none text-sm text-ink-primary/90" />;
  }
  return (
    <MonacoView
      value={text}
      path={entry.name || `artifact.${category}`}
      readOnly
      height={Math.min(560, text.split("\n").length * 18 + 60)}
    />
  );
}
