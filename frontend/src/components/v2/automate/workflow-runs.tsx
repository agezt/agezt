// V2 workflow run history — what the workflow has done, and how to replay it.
//
// WHY THIS EXISTS
//
// The run history was a drawer inside the canvas: a heading, a refresh button
// and a list of runs, each a button that replays the run's node events onto
// the canvas so the operator can see what happened without leaving the graph.
//
// The behaviour did not need reinventing; the SURFACE did. This is the V2
// version of the same list, on the V2 tokens, and it is exported on its own so
// the canvas can dock it beside the graph.
//
// THE FOLD IS THE DAEMON'S
//
// The runs come from `/api/workflows/runs` — the daemon folds the journal —
// so the list is one request, not a journal read per run. The panel never
// computes a run's status; it shows what the daemon said.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON } from "@/app/api";
import { clip } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { workflowRunSourceLabel } from "@/lib/workflowcanvas";
import type { WfRun } from "@/lib/workflows";

/**
 * The run history of one workflow.
 *
 * It lists the workflow's past runs and lets the operator replay any of them
 * on the canvas.
 */
export function WorkflowRunsPanel({
  name,
  onReplay,
  onError,
}: {
  name: string;
  onReplay: (run: WfRun) => void;
  onError: (msg: string) => void;
}) {
  const [runs, setRuns] = React.useState<WfRun[] | null>(null);

  const load = React.useCallback(async () => {
    try {
      const d = await getJSON("/api/workflows/runs", { ref: name });
      setRuns(d.runs || []);
    } catch (e) {
      onError((e as Error).message);
      setRuns([]);
    }
  }, [name, onError]);

  React.useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="rounded-control border border-line-default bg-surface-raised p-field-gap">
      <div className="mb-field-gap flex items-center gap-row-gap">
        <span className="text-xs font-semibold text-ink-muted uppercase">Run history</span>
        <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh runs">
          <RefreshCw />
        </Button>
      </div>
      {runs === null && <div className="text-xs text-ink-muted">loading…</div>}
      {runs !== null && runs.length === 0 && (
        <div className="text-xs text-ink-muted">
          No runs yet — Save &amp; Run records the first arc in the journal.
        </div>
      )}
      <ul className="max-h-36 space-y-field-gap overflow-y-auto">
        {(runs || []).map((r) => {
          const when = r.started_ms ? new Date(r.started_ms).toLocaleString() : "?";
          const dur =
            r.finished_ms && r.started_ms
              ? ` · ${((r.finished_ms - r.started_ms) / 1000).toFixed(1)}s`
              : "";
          const source = workflowRunSourceLabel(r);
          return (
            <li key={r.correlation_id}>
              <button
                type="button"
                className="flex w-full items-center gap-row-gap rounded-control px-row-gap py-field-gap text-left text-xs text-ink-primary transition-colors hover:bg-surface-sunken"
                onClick={() => onReplay(r)}
                aria-label={`Replay run ${r.correlation_id}`}
              >
                <Badge
                  tone={r.status === "completed" ? "good" : r.status === "failed" ? "bad" : "neutral"}
                >
                  {r.status}
                </Badge>
                <span className="text-ink-muted">{when}</span>
                <span>
                  {(r.node_events || []).length} node(s){dur}
                </span>
                <span
                  className="rounded-control bg-surface-sunken px-field-gap py-0.5 font-mono text-xs text-ink-muted"
                  title={`runner: ${source}`}
                >
                  {source}
                </span>
                {r.error && <span className="truncate text-status-bad">{clip(r.error, 40)}</span>}
                <span className="ml-auto font-mono text-xs text-ink-muted">
                  {clip(r.correlation_id, 18)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
