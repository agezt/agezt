import { useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON } from "@/app/api";
import { Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/v2/dialog";
import { SearchInput } from "@/components/ui/v2/search";
import { skillToRef, memoryToRef, runToRef, type AttachRef, type RefKind } from "@/lib/attach";

// What can be handed to the agent with the next message: a skill, a memory or an older
// run. Each kind has its own reader, so that every path is checked against the catalogue.
const KINDS: { kind: RefKind; label: string; load: () => Promise<(AttachRef | null)[]> }[] = [
  { kind: "skill", label: "Skills", load: async () => ((await getJSON("/api/skills")).skills ?? []).map(skillToRef) },
  { kind: "memory", label: "Memories", load: async () => ((await getJSON("/api/memory")).records ?? []).map(memoryToRef) },
  { kind: "run", label: "Runs", load: async () => ((await getJSON("/api/runs")).runs ?? []).map(runToRef) },
];

/** One list: `refs` once it is read, `error` when it could not be. */
interface Listed {
  refs?: AttachRef[];
  error?: string;
}

export function AttachPicker({
  selectedIds,
  onPick,
  onClose,
}: {
  selectedIds: Set<string>;
  onPick: (ref: AttachRef) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<RefKind>("skill");
  const [lists, setLists] = useState<Partial<Record<RefKind, Listed>>>({});
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const list = lists[kind];

  // Each list is read once, when it is first shown. An empty one counts as read, and a
  // failed one is read again only when asked.
  useEffect(() => {
    if (list) return;
    let live = true;
    KINDS.find((k) => k.kind === kind)!
      .load()
      .then((refs): Listed => ({ refs: refs.filter((r) => r !== null) }))
      .catch((e: Error): Listed => ({ error: e.message }))
      .then((read) => {
        if (live) setLists((prev) => ({ ...prev, [kind]: read }));
      });
    return () => {
      live = false;
    };
  }, [kind, list]);

  const shown = useMemo(() => {
    const f = q.trim().toLowerCase();
    return (list?.refs ?? []).filter((r) => !f || `${r.label} ${r.content}`.toLowerCase().includes(f));
  }, [list, q]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-h-[70vh]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <DialogHeader>
          <div>
            <DialogTitle>Attach something to read first</DialogTitle>
            <DialogDescription>It goes along with your next message.</DialogDescription>
          </div>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-field-gap px-gutter pb-field-gap">
          <SearchInput ref={inputRef} label="Search" value={q} onChange={(e) => setQ(e.target.value)} className="sm:w-full" />
          <ToggleGroup type="single" value={kind} onValueChange={(v) => v && setKind(v as RefKind)} aria-label="What to attach">
            {KINDS.map((k) => (
              <ToggleGroupItem key={k.kind} value={k.kind}>
                {k.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <div className="min-h-40 flex-1 overflow-auto px-row-gap pb-inline">
          {!list ? (
            <p className="px-inline py-row-gap text-sm text-ink-muted">Loading…</p>
          ) : list.error !== undefined ? (
            <p role="alert" className="flex flex-wrap items-center gap-field-gap px-inline py-row-gap text-sm text-status-bad">
              Could not read this list: {list.error}
              <Button size="sm" onClick={() => setLists((prev) => ({ ...prev, [kind]: undefined }))}>
                Try again
              </Button>
            </p>
          ) : shown.length === 0 ? (
            <p className="px-inline py-row-gap text-sm text-ink-muted">{q.trim() ? "Nothing matches." : "There are none yet."}</p>
          ) : (
            shown.map((r) => {
              const picked = selectedIds.has(r.id);
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onPick(r)}
                  disabled={picked}
                  className="flex w-full items-start gap-row-gap rounded-lg px-inline py-field-gap text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink-primary">{r.label}</span>
                    <span className="line-clamp-2 text-xs text-ink-muted">{r.content}</span>
                  </span>
                  <Check className={cn("mt-0.5 size-4 shrink-0 text-accent", !picked && "invisible")} />
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
