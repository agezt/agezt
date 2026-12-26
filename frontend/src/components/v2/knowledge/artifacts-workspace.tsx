// The agents' workspace: the open folder on the left, the chosen file on the right. On a
// narrow screen the file takes the place of the folder.
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Download, File as FileIcon, Folder, Loader2, RefreshCw } from "lucide-react";
import { authHeaders } from "@/app/api";
import { cn, fmtWhen } from "@/app/utils";
import { MonacoView } from "@/components/MonacoView";
import { Button } from "@/components/ui/v2/button";
import { ErrorState } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { basename, fetchFileBlob, isPathSafe, parentPath, rawFileURL, useFileTree, type FileNode } from "@/lib/files";
import { humanSize, previewMaxBytes, textKind, tooLargeReason } from "@/lib/artifacts";

// The kinds of file that can be shown as text.
const TEXT_LANGS = new Set(["markdown", "json", "code", "text"]);

/** `initialPath` opens the workspace on that file, in its folder. */
export function ArtifactsWorkspace({ initialPath = "" }: { initialPath?: string } = {}) {
  const [cwd, setCwd] = useState(() => parentPath(initialPath));
  const [selected, setSelected] = useState<string | null>(initialPath || null);
  const [query, setQuery] = useState("");
  const tree = useFileTree(cwd);
  const crumbs = useMemo(() => cwd.split("/").filter(Boolean), [cwd]);

  const nodes = useMemo(
    () =>
      [...(tree.data?.nodes ?? [])].sort(
        (a, b) => Number(b.type === "dir") - Number(a.type === "dir") || a.name.localeCompare(b.name),
      ),
    [tree.data],
  );
  const listed = nodes.filter((n) => n.name.toLowerCase().includes(query.trim().toLowerCase()));

  function go(path: string) {
    setCwd(path);
    setSelected(null);
    setQuery("");
  }

  return (
    <div className="grid gap-section lg:grid-cols-[20rem_minmax(0,1fr)]">
      <section aria-label="Folder" className={cn("min-w-0 flex-col gap-inline", selected ? "hidden lg:flex" : "flex")}>
        <div className="flex items-center gap-field-gap">
          <nav aria-label="Where you are" className="flex min-w-0 flex-1 flex-wrap items-center text-sm">
            {["Workspace", ...crumbs].map((c, i) => (
              <span key={i} className="flex min-w-0 items-center">
                {i > 0 && (
                  <span aria-hidden className="text-ink-muted">
                    /
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => go(crumbs.slice(0, i).join("/"))}
                  aria-current={i === crumbs.length ? "location" : undefined}
                  className={cn(
                    "truncate rounded-control px-1.5 py-0.5 outline-none hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring",
                    i === crumbs.length ? "font-medium text-ink-primary" : "text-ink-secondary",
                  )}
                >
                  {c}
                </button>
              </span>
            ))}
          </nav>
          <Button variant="ghost" size="icon" onClick={tree.reload} title="Refresh" aria-label="Reload folder">
            <RefreshCw className={cn(tree.loading && "animate-spin")} />
          </Button>
        </div>

        {tree.error ? (
          <ErrorState title="The folder could not be read" message={tree.error} onRetry={tree.reload} />
        ) : tree.loading ? (
          <p className="text-sm text-ink-muted">Loading…</p>
        ) : nodes.length === 0 ? (
          <p className="text-sm text-ink-muted">This folder is empty.</p>
        ) : (
          <>
            <SearchInput label="Search this folder" value={query} onChange={(e) => setQuery(e.target.value)} className="sm:w-full" />
            {listed.length === 0 ? (
              <p role="status" className="text-sm text-ink-muted">
                Nothing in this folder matches “{query.trim()}”. Folders inside it are not searched.
              </p>
            ) : (
              <ul className="lg:max-h-[65vh] lg:overflow-y-auto">
                {listed.map((n) => (
                  <li key={n.path}>
                    <Row node={n} on={selected === n.path} onOpen={() => (n.type === "dir" ? go(n.path) : setSelected(n.path))} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section aria-label="File" className={cn("min-w-0", !selected && "hidden lg:block")}>
        {selected ? (
          <FileDetail path={selected} modified={nodes.find((n) => n.path === selected)?.modified_ms} onBack={() => setSelected(null)} />
        ) : (
          <p className="rounded-xl bg-surface-sunken p-gutter text-sm text-ink-muted">Choose a file to see what is in it.</p>
        )}
      </section>
    </div>
  );
}

function Row({ node, on, onOpen }: { node: FileNode; on: boolean; onOpen: () => void }) {
  const Icon = node.type === "dir" ? Folder : FileIcon;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={on ? "true" : undefined}
      title={node.path}
      className={cn(
        "flex w-full items-center gap-field-gap rounded-control px-field-gap py-1.5 text-left text-sm text-ink-primary outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring",
        on ? "bg-surface-inset font-medium" : "hover:bg-surface-sunken",
      )}
    >
      <Icon className="size-4 shrink-0 text-ink-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{node.name}</span>
      {node.type !== "dir" && (
        <span className="shrink-0 text-xs font-normal tabular-nums text-ink-muted">{humanSize(node.size)}</span>
      )}
    </button>
  );
}

function FileDetail({ path, modified, onBack }: { path: string; modified?: number; onBack: () => void }) {
  const [content, setContent] = useState<string | null>(null);
  const [size, setSize] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fakeEntry = useMemo(
    () => ({ id: path, ref: path, name: basename(path), mime: "", kind: "file", size: undefined as number | undefined }),
    [path],
  );
  const kind = textKind(fakeEntry);

  useEffect(() => {
    let cancelled = false;
    // The old file must not show under the new name.
    setErr(null);
    setContent(null);
    setSize(null);
    setLoading(false);

    if (!isPathSafe(path)) {
      setErr("This path leads out of the workspace, so it is not opened.");
      return () => {
        cancelled = true;
      };
    }
    if (!TEXT_LANGS.has(kind)) {
      return () => {
        cancelled = true;
      };
    }

    setLoading(true);
    fetch(rawFileURL(path), { headers: authHeaders() })
      .then((r) => {
        if (cancelled) return null;
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const lenHeader = parseInt(r.headers.get("content-length") || "0", 10) || null;
        // Known to be too large: do not read the body at all.
        const pre = tooLargeReason(lenHeader);
        if (pre) {
          setSize(lenHeader);
          setErr(pre);
          return null;
        }
        setSize(lenHeader);
        return r.text();
      })
      .then((t) => {
        if (cancelled || t === null) return;
        // The header can be missing or wrong, so the body is measured too.
        const post = tooLargeReason(null, t.length);
        if (post) {
          setSize(t.length);
          setErr(post);
          return;
        }
        setContent(t);
      })
      .catch((e: Error) => !cancelled && setErr(`The file could not be read: ${e.message}`))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [path, kind]);

  const download = async () => {
    try {
      const blob = await fetchFileBlob(path);
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = basename(path);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
    } catch (e: unknown) {
      setErr(`The download failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const tooLarge = err?.startsWith("too_large:") ?? false;
  return (
    <div className="flex min-w-0 flex-col gap-inline">
      <div className="flex items-center gap-field-gap">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={onBack} title="Back to the folder" aria-label="Back to the folder">
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-medium text-ink-primary" title={path}>
            {basename(path)}
          </h2>
          {modified ? <p className="text-xs text-ink-muted">Changed {fmtWhen(modified)}</p> : null}
        </div>
        <Button size="sm" onClick={() => void download()}>
          <Download className="size-3.5" /> Download
        </Button>
      </div>
      {err && !tooLarge && (
        <p role="alert" className="text-sm text-status-bad">
          {err}
        </p>
      )}
      {loading && !err && (
        <p className="flex items-center gap-field-gap text-sm text-ink-muted">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </p>
      )}
      {(tooLarge || (!err && !loading && content === null)) && (
        <p className="rounded-xl bg-surface-sunken p-gutter text-sm text-ink-muted">
          {tooLarge && size !== null
            ? `This file is too large to show here (${humanSize(size)}; the limit is ${humanSize(previewMaxBytes)}). Download it instead.`
            : "This kind of file cannot be shown here. Download it instead."}
        </p>
      )}
      {!loading && content !== null && (
        <MonacoView value={content} path={path} readOnly height={Math.min(560, content.split("\n").length * 18 + 60)} />
      )}
    </div>
  );
}
