// What this agent wrote into its own memory. The panel owns the write; this draws.
import { useState } from "react";
import { ArrowUpRight, Share2 } from "lucide-react";
import type { NativeWritePath, WritePath } from "@/app/api";
import { clip } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { EmptyState, LoadingState } from "@/components/ui/v2/page";
import { count, whenPast } from "@/components/v2/fleet/words";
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
        title="No private memory yet"
        description="What this agent learns for itself shows up here. What everyone shares is on the Memory page."
      />
    );
  const shown = Math.min(win, records.length);
  return (
    <div className="flex flex-col gap-inline">
      <div className="flex flex-wrap items-center justify-between gap-inline text-sm text-ink-muted">
        <p>
          {count(records.length, "note")} only this agent reads, kept under{" "}
          <code className="font-mono text-xs text-ink-secondary">{scope}</code>
        </p>
        <Button variant="ghost" size="sm" onClick={() => onManage("memory")}>
          Open Memory <ArrowUpRight className="size-3.5" aria-hidden />
        </Button>
      </div>
      <ul className="divide-y divide-line-subtle">
        {records.slice(0, win).map((r) => (
          <li key={r.id} className="flex items-start gap-inline py-inline">
            <div className="min-w-0 flex-1">
              {r.subject && <p className="break-words text-sm font-medium text-ink-primary">{r.subject}</p>}
              {r.content && <p className="whitespace-pre-wrap break-words text-sm text-ink-secondary">{clip(r.content, 280)}</p>}
              <p className="text-xs text-ink-muted">
                {[
                  r.type,
                  typeof r.confidence === "number" && `${Math.round(r.confidence * 100)}% sure`,
                  (r.last_seen_ms || r.created_ms) && whenPast((r.last_seen_ms || r.created_ms)!),
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              title="Promote to shared memory"
              onClick={() => r.id && onAction("/api/memory/promote", { id: r.id }, "promoted to shared")}
            >
              <Share2 className="size-3.5" aria-hidden /> Share
            </Button>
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
    </div>
  );
}
