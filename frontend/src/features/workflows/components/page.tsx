// page.tsx — the workflow LIST. The CANVAS is the V2 one (V2-3c-6b).
//
// WHAT MOVED IN V2-3c-6b
//
// The GRAPH left this file: the React Flow host, the node view, the palette
// and the editor state around them now live in the V2 layer
// (`components/v2/automate/workflow-graph.tsx` and
// `components/v2/automate/workflow-canvas.tsx`). This page renders THAT
// canvas, so the legacy console and the V2 console edit the same graph — one
// implementation, two shells.
//
// The helpers that spoke React Flow's shapes (`toFlow`, `fromFlow`) moved
// with the graph, and the one pure helper that did not (`portsForNode`) moved
// up to `lib/workflowcanvas.ts` as `workflowNodePorts`. They are re-exported
// here under their old names, so the feature's public surface is unchanged.
//
// WHAT MOVED IN V2-3c-6a
//
// The PANELS left this file before that: the node configuration form, the
// copilot, the run history and the create flow are V2 components, written on
// the Radix primitives.
//
// WHAT STAYS HERE
//
// The LIST: a card per workflow, the enable/disable and remove actions, the
// last-run stamp, the create flow and the ADDRESS that opens a canvas.
import { useEffect, useRef, useState } from "react";
import { Network, Plus, Power, PowerOff, RefreshCw, Trash2 } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { cn, fmtWhen } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { useUI } from "@/components/ui/feedback";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import { Page } from "@/components/ui/page";
import { ErrorText } from "@/components/JsonView";
import { toneBar, toneBorder, toneForStatus, toneText } from "@/lib/tone";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";

// ---- types (extracted to ./types) ----
import type { Wf, WfTemplate } from "./types";
// The list's shared derivations (V2-3c-5): the wire types and the chain kinds
// live in `lib/workflows.ts`, because the V2 table must reach them too and the
// V2 layer may not import a feature (src/boundaries.test.ts, R2).
import { workflowChainKind, WORKFLOW_WINDOW } from "@/lib/workflows";
// The new workflow's starting graph (V2-3c-6b): the template's graph under a
// new name, UNSAVED — the same rule in both consoles.
import { workflowDraft } from "@/lib/workflowcanvas";
// The canvas address (V2-3c-5): `#workflows/<name>` opens a graph, so the
// canvas is bookmarkable and the V2 table can hand off to it.
import { closeWorkflow, openWorkflow, WORKFLOW_NEW, workflowNameFromHash } from "@/lib/workflownav";
// The canvas (V2-3c-6b): the graph and the editor around it are V2
// components, and this page renders them.
import { WorkflowCanvasV2 } from "@/components/v2/automate/workflow-canvas";
// The create flow (V2-3c-6a): one Radix dialog, opened by both consoles.
import { WorkflowCreateDialog } from "@/components/v2/automate/workflow-create";

/**
 * workflowChainKind names HOW a workflow gets started, in one word.
 *
 * It lives in `lib/workflows.ts` since V2-3c-5 — the V2 table reads the same
 * kinds, and the V2 layer may not import a feature (src/boundaries.test.ts,
 * R2). It is re-exported here so the feature's own public surface is
 * unchanged.
 */
export { workflowChainKind } from "@/lib/workflows";

// The canvas's derivations live in the shared layer (V2-3c-6a) and the graph's
// React Flow helpers live with the graph (V2-3c-6b). They are re-exported
// under their old names, so the feature's public surface is unchanged.
export { workflowNodeSummary as summarize } from "@/lib/workflowcanvas";
export { workflowRunStatus as runToStatus } from "@/lib/workflowcanvas";
export { workflowRunSourceLabel } from "@/lib/workflowcanvas";
export { workflowNodePorts as portsForNode } from "@/lib/workflowcanvas";
export { toFlow, fromFlow } from "@/components/v2/automate/workflow-graph";

// The panels moved to the V2 layer in V2-3c-6a; they are re-exported under
// their old names, so `CopilotPanel` and `RunsDrawer` still mean what they
// always meant.
export { WorkflowCopilotForm as CopilotPanel } from "@/components/v2/automate/workflow-copilot";
export { WorkflowRunsPanel as RunsDrawer } from "@/components/v2/automate/workflow-runs";

// WORKFLOW_WINDOW caps how many workflow rows render at once; a Load-more
// footer grows it client-side. The header count stays over the FULL list. It
// lives in `lib/workflows.ts` since V2-3c-5 — the V2 table windows the same
// way, and the shared layer is where both of them reach it.

// LastRun is the thing an automation list owes you and this one did not have:
// did it work, and when. Absent for a workflow that has never run.
function LastRun({ run }: { run?: Wf["last_run"] }) {
  if (!run?.status) return <span className="text-xs text-muted/70">never run</span>;
  const tone = toneForStatus(run.status);
  const secs = run.duration_ms ? ` · ${(run.duration_ms / 1000).toFixed(1)}s` : "";
  return (
    <span
      className={cn("inline-flex items-center gap-1 text-xs", toneText[tone])}
      title={`Last run ${run.status}${run.at_ms ? ` at ${new Date(run.at_ms).toLocaleString()}` : ""}`}
    >
      <span className={cn("size-1.5 rounded-full", toneBar[tone], run.status === "running" && "animate-pulse")} />
      {run.status}
      {run.at_ms ? ` ${fmtWhen(run.at_ms)}` : ""}
      {secs}
    </span>
  );
}

// ---- the view -----------------------------------------------------------------

export function Workflows({ openName }: { openName?: string } = {}) {
  const ui = useUI();
  const [list, setList] = useState<Wf[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [templates, setTemplates] = useState<WfTemplate[] | null>(null);
  // The graph the canvas is showing. It is the workflow the ADDRESS names, or
  // the one the create flow just made (which is not saved yet).
  const [editing, setEditing] = useState<Wf | null>(null);
  // The workflow list arrives whole (/api/workflows has no cursor), so the
  // render is windowed — the same guard every other list on the console uses.
  const [listWindow, setListWindow] = useState(WORKFLOW_WINDOW);

  async function reload() {
    setLoading(true);
    try {
      // with_runs makes the daemon fold the journal ONCE for the whole list, so
      // every row can say whether it last succeeded. Without it the list is the
      // cheap answer the CLI wants.
      const d = await getJSON("/api/workflows", { with_runs: "true" });
      setList(d.workflows || []);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The gallery loads lazily, the first time the create form opens.
  useEffect(() => {
    if (!creating || templates !== null) return;
    getJSON("/api/workflows/templates")
      .then((d) => setTemplates(d.templates || []))
      .catch(() => setTemplates([]));
  }, [creating, templates]);

  async function openByName(name: string) {
    try {
      const d = await getJSON("/api/workflows/show", { ref: name });
      if (d.workflow) setEditing(d.workflow);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  /**
   * Open the canvas on a NEW workflow.
   *
   * The name and the starting point come from the create dialog (V2-3c-6a),
   * which owns the name rule and shows its refusal beside the field. What
   * arrives here is already legal.
   */
  function startNew(name: string, templateName: string) {
    setCreating(false);
    const tpl = templates?.find((t) => t.name === templateName);
    setEditing(workflowDraft(name, tpl));
    if (tpl) {
      ui.toast(`canvas loaded from template "${tpl.title}" — review, then Save`, "info");
    }
  }

  /**
   * The addressed workflow (V2-3c-5).
   *
   * `#workflows/<name>` opens a graph on the canvas, and `#workflows/_new`
   * asks for the create flow — so the V2 table can hand off to the canvas
   * with an ADDRESS instead of a component-to-component call it may not make
   * (the V2 layer may not import a feature, R2).
   *
   * The address is read from the HASH, so a bookmark opens the same graph in
   * either console; the prop is the test seam that names it outright.
   *
   * The reserved name opens the create form; anything else opens the saved
   * graph. The canvas itself is the V2 one (V2-3c-6b) — the same component
   * the V2 console renders.
   */
  const addressedName = openName ?? workflowNameFromHash();
  const addressed = useRef<string | null>(null);
  useEffect(() => {
    if (!addressedName) {
      // The address emptied — the operator went back to the list. The guard
      // resets, so the SAME workflow can be opened again afterwards.
      addressed.current = null;
      return;
    }
    if (addressed.current === addressedName) return;
    addressed.current = addressedName;
    if (addressedName === WORKFLOW_NEW) {
      setCreating(true);
      return;
    }
    void openByName(addressedName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addressedName]);

  // ---- canvas mode ----
  if (editing) {
    return (
      <WorkflowCanvasV2
        // The canvas reads the graph it is handed ONCE, so a different
        // workflow is a different canvas.
        key={editing.name}
        name={editing.name}
        initial={editing}
        onClose={() => {
          setEditing(null);
          // Leaving the canvas leaves the ADDRESS too (V2-3c-5): the list is
          // what the address takes the operator back to.
          closeWorkflow();
          // The canvas may have saved the graph — the list must show it.
          reload();
        }}
      />
    );
  }

  // ---- list mode ----
  return (
    <Page
      icon={Network}
      title="Workflows"
      width="wide"
      actions={
        <>
          {list && <span className="text-xs text-muted">{list.length} workflow(s)</span>}
          <Button size="sm" variant="ghost" onClick={reload} disabled={loading} aria-label="Refresh">
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </Button>
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="h-3.5 w-3.5" />
            New workflow
          </Button>
        </>
      }
    >

      <WorkflowCreateDialog
        open={creating}
        onOpenChange={(open) => {
          setCreating(open);
          // Closing the create flow gives the ADDRESS back too: it asked for
          // the flow, and the flow is over.
          if (!open) closeWorkflow();
        }}
        templates={templates || []}
        onCreate={startNew}
      />

      {err && <ErrorText>{err}</ErrorText>}
      {!list && !err && <SkeletonList count={3} />}
      {list && list.length === 0 && !creating && (
        <EmptyState
          icon={Network}
          title="No workflows yet"
          hint="Create one and build it on the canvas — or save a graph JSON with `agt workflow save --file`."
        />
      )}

      <ul className="space-y-2">
        {(list || []).slice(0, listWindow).map((w) => {
          const kind = workflowChainKind(w);
          return (
          <li key={w.id || w.name} className="glass rounded-xl p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                className="font-mono text-sm text-foreground hover:text-accent"
                onClick={() => openWorkflow(w.name)}
                aria-label={`Open ${w.name}`}
              >
                {w.name}
              </button>
              <Badge variant={w.enabled ? "good" : "default"}>{w.enabled ? "enabled" : "disabled"}</Badge>
              <span
                className={cn("rounded-full border px-2 py-0.5 text-[11px]", toneBorder[kind.tone], toneText[kind.tone])}
                title={kind.detail}
              >
                {kind.label}
              </span>
              {w.trigger_kind && (
                <span className="text-xs text-muted">
                  {w.trigger_kind}
                  {w.trigger_detail ? ` (${w.trigger_detail})` : ""}
                </span>
              )}
              <span className="text-xs text-muted">{w.node_count ?? "?"} node(s)</span>
              <LastRun run={w.last_run} />
              <span className="ml-auto flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={w.enabled ? `Disable ${w.name}` : `Enable ${w.name}`}
                  onClick={async () => {
                    try {
                      await postAction("/api/workflows/enable", { ref: w.name, enabled: w.enabled ? "false" : "true" });
                      reload();
                    } catch (e) {
                      ui.toast((e as Error).message, "error");
                    }
                  }}
                >
                  {w.enabled ? <Power className="h-3.5 w-3.5" /> : <PowerOff className="h-3.5 w-3.5" />}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove ${w.name}`}
                  onClick={async () => {
                    if (
                      !(await ui.confirm({
                        title: `Remove workflow ${w.name}?`,
                        message: "The graph is deleted; past runs stay in the journal.",
                        confirmLabel: "Remove",
                        danger: true,
                      }))
                    )
                      return;
                    try {
                      await postAction("/api/workflows/remove", { ref: w.name });
                      ui.toast(`${w.name} removed`, "success");
                      reload();
                    } catch (e) {
                      ui.toast((e as Error).message, "error");
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </span>
            </div>
            {w.description && <div className="mt-1.5 text-xs text-muted">{w.description}</div>}
          </li>
          );
        })}
      </ul>
      {(list || []).length > WORKFLOW_WINDOW && (
        <LoadMoreFooter
          hasMore={listWindow < (list || []).length}
          loadingMore={false}
          onLoadMore={() => setListWindow((v) => v + WORKFLOW_WINDOW)}
          pageSize={Math.min(WORKFLOW_WINDOW, Math.max(1, (list || []).length - listWindow))}
          label="workflows"
        />
      )}
    </Page>
  );
}
