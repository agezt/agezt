import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X, Sparkles, Brain, ListTree, Check } from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON } from "@/app/api";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/v2/dialog";
import { skillToRef, memoryToRef, runToRef, type AttachRef, type RefKind } from "@/lib/attach";

// AttachPicker is the modal behind the composer's paperclip: pick an existing
// skill, memory, or past run to hand the agent as context for your next message.
// It loads the same list APIs the dedicated views use; selecting an item resolves
// it to an AttachRef (label + content) the caller stacks above the textarea.
//
// V2-4: the modal is a Radix Dialog now (the hand-rolled overlay claimed a
// dialog role and implemented its own Escape handling; the primitive ships
// both plus the focus trap and the scroll lock).
//
// Each tab carries its own loader rather than a path: the three lists are a
// parameterless read and two query reads, and naming the path inside the
// loader keeps every one of them checked against the catalogue.
const TABS: { kind: RefKind; label: string; icon: typeof Sparkles; load: () => Promise<any> }[] = [
  { kind: "skill", label: "Skills", icon: Sparkles, load: () => getJSON("/api/skills") },
  { kind: "memory", label: "Memory", icon: Brain, load: () => getJSON("/api/memory") },
  { kind: "run", label: "Runs", icon: ListTree, load: () => getJSON("/api/runs") },
];

export function AttachPicker({
  selectedIds,
  onPick,
  onClose,
}: {
  selectedIds: Set<string>;
  onPick: (ref: AttachRef) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<RefKind>("skill");
  const [data, setData] = useState<Record<RefKind, AttachRef[]>>({ skill: [], memory: [], run: [] });
  const [loading, setLoading] = useState<Record<RefKind, boolean>>({ skill: false, memory: false, run: false });
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Lazily load each tab's list the first time it's shown.
  useEffect(() => {
    if (data[tab].length || loading[tab]) return;
    setLoading((l) => ({ ...l, [tab]: true }));
    const t = TABS.find((x) => x.kind === tab)!;
    t.load()
      .then((d) => {
        const refs =
          tab === "skill"
            ? (d.skills || []).map(skillToRef)
            : tab === "memory"
              ? (d.records || []).map(memoryToRef)
              : (d.runs || []).map(runToRef);
        setData((prev) => ({ ...prev, [tab]: refs.filter(Boolean) as AttachRef[] }));
      })
      .catch(() => {
        /* leave empty; the tab just shows "nothing to attach" */
      })
      .finally(() => setLoading((l) => ({ ...l, [tab]: false })));
  }, [tab, data, loading]);

  const shown = useMemo(() => {
    const f = q.trim().toLowerCase();
    const list = data[tab];
    if (!f) return list;
    return list.filter((r) => `${r.label} ${r.content}`.toLowerCase().includes(f));
  }, [data, tab, q]);

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent
        size="md"
        hideClose
        className="max-h-[70vh] w-full max-w-lg flex-col p-0"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <DialogTitle className="sr-only">Attach from the workspace</DialogTitle>
        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-line-default px-2 py-2">
          {TABS.map((t) => (
            <button
              key={t.kind}
              onClick={() => setTab(t.kind)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-colors",
                tab === t.kind ? "bg-accent/15 text-accent" : "text-ink-muted hover:bg-surface-sunken",
              )}
            >
              <t.icon className="size-3.5" /> {t.label}
            </button>
          ))}
          <button onClick={onClose} className="ml-auto rounded p-1 text-ink-muted hover:text-ink-primary" title="Close">
            <X className="size-4" />
          </button>
        </div>

        {/* Search */}
        <div className="flex items-center gap-2 border-b border-line-default px-3 py-2">
          <Search className="size-4 shrink-0 text-ink-muted" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${tab}…`}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-muted"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-auto py-1">
          {loading[tab] ? (
            <div className="px-3 py-6 text-center text-xs text-ink-muted">loading…</div>
          ) : shown.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-ink-muted">nothing to attach</div>
          ) : (
            shown.map((r) => {
              const picked = selectedIds.has(r.id);
              return (
                <button
                  key={r.id}
                  onClick={() => onPick(r)}
                  disabled={picked}
                  className={cn(
                    "flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-surface-sunken disabled:opacity-50",
                    picked && "bg-accent/5",
                  )}
                >
                  <Check className={cn("mt-0.5 size-4 shrink-0", picked ? "text-accent" : "text-transparent")} />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{r.label}</div>
                    <div className="line-clamp-2 text-xs text-ink-muted">{r.content}</div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
