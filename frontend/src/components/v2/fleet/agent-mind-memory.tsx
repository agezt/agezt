// The Mind tab's memory list — the records this agent wrote into its own scope.
//
// WHY THIS EXISTS
//
// V2-3e-7e moves the AgentDetail Mind tab up into the V2 layer, one list at a
// time. This is the first: what `features/agents/components/agentdetail/
// MemoryTab.tsx` drew. The list is small but it carries three rules the port has
// to keep exactly — the 60-row window, the promote write, and the 280-character
// clip on a record body — so it moves as its own file rather than as a fold
// inside the panel.
//
// WHAT DID NOT CHANGE
//
// Every word, the scope line, the promote payload (`/api/memory/promote` with
// `{ id }`) and the sentence a successful write reports, the window and its
// load-more row, and the "Open Memory" hand-off. The panel that renders this
// still owns the busy flag, the write itself and the navigation: this file only
// draws, and calls back.
//
// WHAT DID CHANGE
//
// The vocabulary. The legacy list borrowed `SkeletonList`, `EmptyState`,
// `LoadMoreFooter` and `Button` from the primitive layer, which a
// `components/v2/**` surface may not import; the three states are the V2 ones,
// the list is a `DetailRow`-era card and the colours are semantic tokens.
import { useState } from "react";
import { ArrowUpRight, Brain, Share2 } from "lucide-react";
import type { NativeWritePath, WritePath } from "@/app/api";
import { clip, fmtAgo } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { EmptyState, LoadingState } from "@/components/ui/v2/page";
import { MindLoadMore } from "@/components/v2/fleet/agent-mind-loadmore";
import { type MemoryRecord } from "@/lib/agentdetail";

// MEMORY_ROW_WINDOW is how many memory records render at once — the records
// prop is already bounded and filtered per-agent upstream; the window keeps a
// dense scope from ballooning the DOM, grown client-side via load-more.
const MEMORY_ROW_WINDOW = 60;

export function MindMemory({
  records,
  scope,
  busy,
  onAction,
  onManage,
}: {
  records: MemoryRecord[] | null;
  scope: string;
  busy: boolean;
  onAction: (
    path: WritePath | NativeWritePath,
    params: Record<string, string>,
    success: string,
  ) => void;
  onManage: (view: string) => void;
}) {
  const [win, setWin] = useState(MEMORY_ROW_WINDOW);
  if (!records) return <LoadingState label="memory records" />;
  if (records.length === 0)
    return (
      <EmptyState
        icon={Brain}
        title="No private memory yet"
        description={`Records this agent writes to its private scope (${scope}) appear here. Shared knowledge lives in the Memory page.`}
      />
    );
  const shown = Math.min(win, records.length);
  return (
    <div className="flex flex-col gap-field-gap">
      <div className="text-xs uppercase tracking-normal text-ink-muted">
        private to scope <span className="font-mono text-ink-secondary">{scope}</span> ·{" "}
        {records.length} record(s)
      </div>
      <ul className="flex flex-col gap-row-gap">
        {records.slice(0, win).map((r) => (
          <li
            key={r.id}
            className="rounded-control border border-line-subtle bg-surface-raised p-inline"
          >
            <div className="flex flex-wrap items-center gap-field-gap">
              {r.type && (
                <span className="rounded-control bg-surface-inset px-field-gap py-0.5 font-mono text-xs text-accent">
                  {r.type}
                </span>
              )}
              {r.subject && (
                <span className="text-xs font-medium text-ink-primary">{r.subject}</span>
              )}
              {typeof r.confidence === "number" && (
                <span className="text-xs text-ink-muted">conf {r.confidence.toFixed(2)}</span>
              )}
              <span className="ml-auto flex items-center gap-field-gap">
                <span className="font-mono text-xs text-ink-muted">
                  {fmtAgo(r.last_seen_ms || r.created_ms)}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  title="Promote to shared memory"
                  onClick={() =>
                    r.id &&
                    onAction("/api/memory/promote", { id: r.id }, "promoted to shared")
                  }
                >
                  <Share2 className="size-3.5" aria-hidden />
                </Button>
              </span>
            </div>
            {r.content && (
              <div className="mt-field-gap whitespace-pre-wrap text-[11px] text-ink-muted">
                {clip(r.content, 280)}
              </div>
            )}
          </li>
        ))}
      </ul>
      {records.length > MEMORY_ROW_WINDOW && (
        <MindLoadMore
          shown={shown}
          total={records.length}
          page={MEMORY_ROW_WINDOW}
          label="memory records"
          onLoadMore={() => setWin((w) => w + MEMORY_ROW_WINDOW)}
        />
      )}
      <div className="flex flex-wrap gap-row-gap">
        <Button variant="ghost" size="sm" onClick={() => onManage("memory")}>
          Open Memory <ArrowUpRight className="size-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
