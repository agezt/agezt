// The past runs of a workflow. Picking one shows on the canvas how it went.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON } from "@/app/api";
import { clip } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { Section } from "@/components/ui/v2/page";
import { useNow } from "@/components/v2/observe/people";
import { runBadge } from "@/components/v2/observe/story";
import { moment, plural, sentence, took } from "@/components/v2/observe/words";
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
  const now = useNow();
  const [runs, setRuns] = React.useState<WfRun[] | null>(null);
  const [failed, setFailed] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const d = await getJSON("/api/workflows/runs", { ref: name });
      setRuns(d.runs || []);
      setFailed(false);
    } catch (e) {
      // Not an empty list: that would say it never ran.
      setFailed(true);
      onError((e as Error).message);
    }
  }, [name, onError]);

  React.useEffect(() => {
    load();
  }, [load]);

  return (
    <Section
      title="Past runs"
      aside={
        <Button size="icon" variant="ghost" onClick={load} aria-label="Refresh runs" title="Refresh">
          <RefreshCw />
        </Button>
      }
    >
      {failed ? (
        <p className="text-sm text-status-bad">The past runs could not be read.</p>
      ) : runs === null ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : (
        runs.length === 0 && <p className="text-sm text-ink-muted">No runs yet. Save and run it, and it is listed here.</p>
      )}
      <ul className="max-h-48 divide-y divide-line-subtle overflow-y-auto">
        {(runs || []).map((r) => {
          const badge = runBadge(r.status);
          const took_ = r.finished_ms && r.started_ms ? `, took ${took(r.finished_ms - r.started_ms)}` : "";
          return (
            <li key={r.correlation_id}>
              <button
                type="button"
                className="flex w-full items-start gap-inline rounded-lg px-field-gap py-row-gap text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring"
                onClick={() => onReplay(r)}
                aria-label={`Replay run ${r.correlation_id}`}
                title={r.correlation_id}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-ink-primary">
                    {r.started_ms ? sentence(moment(r.started_ms, now)) : "At a time that is not known"}
                    {took_}
                  </span>
                  <span className="block text-xs text-ink-muted">
                    Started by <span>{workflowRunSourceLabel(r)}</span>, {plural((r.node_events || []).length, "step")}
                  </span>
                  {r.error && <span className="block break-words text-sm text-status-bad">{clip(r.error, 200)}</span>}
                </span>
                {badge && <Badge tone={badge.tone}>{badge.word}</Badge>}
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
