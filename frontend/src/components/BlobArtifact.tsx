import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { fetchRawBlob, type ArtifactEntry } from "@/lib/artifacts";

// BlobArtifact renders bytes that a plain <img src>/<iframe src> cannot fetch:
// the raw route needs a bearer header, so the blob is fetched then handed to the
// element as an object URL (revoked on unmount).
//
// The component lives in the shared layer because four views render an artifact
// (the gallery, the inbox, the channels view and the file manager) — and the
// domain it draws on lives in `lib/artifacts.ts` beside it (W5.3).
export function BlobArtifact({ entry, kind, alt, title, className }: { entry: ArtifactEntry; kind: "image" | "pdf"; alt?: string; title?: string; className?: string }) {
  const [href, setHref] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectURL = "";
    setHref(null);
    setErr(null);
    fetchRawBlob(entry)
      .then((blob) => {
        if (cancelled) return;
        // Read as a PDF whatever it is: a page in disguise must not run here. Chrome shows no
        // PDF in a frame with a sandbox, so the type and the console's policy are what holds.
        objectURL = URL.createObjectURL(kind === "pdf" ? new Blob([blob], { type: "application/pdf" }) : blob);
        setHref(objectURL);
      })
      .catch((e) => !cancelled && setErr((e as Error).message));
    return () => {
      cancelled = true;
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [entry, kind]);

  if (err) return <p className="py-6 text-center text-sm text-ink-muted">{err}</p>;
  if (!href) {
    return (
      <p className="flex items-center justify-center gap-2 py-6 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" /> loading preview…
      </p>
    );
  }
  if (kind === "pdf")
    return (
      <iframe
        src={href}
        referrerPolicy="no-referrer"
        title={title || entry.name || "pdf"}
        className={className}
      />
    );
  return <img src={href} alt={alt || entry.caption || entry.name || "image"} className={className} loading="lazy" />;
}
