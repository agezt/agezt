// The canvas of one workflow: draw it, save it, run it and watch it run.
//
// The copilot's answer is never saved by itself: it lands on the canvas to be looked at,
// and Save keeps it.
import * as React from "react";
import { ArrowLeft, History, Play, Save, Sparkles } from "lucide-react";
import { useEdgesState, useNodesState, type Edge as RFEdge } from "@xyflow/react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { ErrorState, Page } from "@/components/ui/v2/page";
import { WorkflowCopilotDialog } from "@/components/v2/automate/workflow-copilot";
import {
  WorkflowGraph,
  connectEdge,
  freshWorkflowID,
  fromFlow,
  toFlow,
  type WorkflowGraphNode,
} from "@/components/v2/automate/workflow-graph";
import { WorkflowInputDialog } from "@/components/v2/automate/workflow-input";
import { WorkflowNodePanel, type WorkflowNodeData } from "@/components/v2/automate/workflow-node-panel";
import { WorkflowRunsPanel } from "@/components/v2/automate/workflow-runs";
import { plural, took } from "@/components/v2/observe/words";
import { workflowInputDraft, workflowRunStatus, type WfDraft, type WorkflowInput } from "@/lib/workflowcanvas";
import type { Wf, WfRunNodeEvent } from "@/lib/workflows";

/**
 * The canvas.
 *
 * It opens the named workflow, and it opens an UNSAVED graph when the caller
 * hands one over (that is what the create flow does: a template's graph under
 * a new name, waiting to be reviewed and saved).
 */
export function WorkflowCanvasV2({
  name,
  initial,
  onClose,
}: {
  /** The workflow's name — what the canvas shows and what Save writes. */
  name: string;
  /** The graph to open with. When it is absent the canvas loads the named one. */
  initial?: WfDraft;
  /** Leave the canvas. */
  onClose: () => void;
}) {
  const ui = useUI();
  const { subscribe } = useEvents();
  // The graph the caller handed over — read once, so a caller that rebuilds
  // the object on every render does not reload the canvas.
  const given = React.useRef(initial);
  const offOnce = React.useRef(false);

  const [wf, setWf] = React.useState<Wf | null>(given.current ?? null);
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowGraphNode>(
    given.current ? toFlow(given.current).nodes : [],
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<RFEdge>(
    given.current ? toFlow(given.current).edges : [],
  );
  const [selected, setSelected] = React.useState<string | null>(null);
  const [running, setRunning] = React.useState(false);
  // A workflow that could not be read must not be saved over with an empty canvas.
  const [loadError, setLoadError] = React.useState("");
  const [attempt, setAttempt] = React.useState(0);
  const [copilotOpen, setCopilotOpen] = React.useState(false);
  const [runsOpen, setRunsOpen] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  // What the last trial run was started with, or the example of the template.
  const [lastInput, setLastInput] = React.useState(initial?.example ?? "");
  const inputDraft = React.useMemo(() => workflowInputDraft(nodes.map((n) => n.data.config)), [nodes]);
  // The live status of each node in the running arc, and the last-run data
  // the node form shows.
  const [nodeStatus, setNodeStatus] = React.useState<Record<string, string>>({});
  const [nodeRunInfo, setNodeRunInfo] = React.useState<Record<string, WfRunNodeEvent>>({});

  // A stable handle for the SSE subscription (it must not re-subscribe per render).
  const uiRef = React.useRef(ui);
  uiRef.current = ui;

  // Load the named workflow — unless the caller handed one over.
  React.useEffect(() => {
    if (given.current) return;
    let cancelled = false;
    (async () => {
      try {
        const d = await getJSON("/api/workflows/show", { ref: name });
        if (cancelled) return;
        if (!d.workflow) throw new Error("the daemon has no workflow of this name");
        setLoadError("");
        const { nodes: ns, edges: es } = toFlow(d.workflow);
        setNodes(ns);
        setEdges(es);
        setSelected(null);
        setNodeStatus({});
        setWf(d.workflow);
      } catch (e) {
        if (!cancelled) setLoadError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, attempt]);

  // Live node status from the journal arc while a run is in flight.
  React.useEffect(
    () =>
      subscribe((ev) => {
        if (ev.kind === "workflow.node" && ev.payload?.workflow === name) {
          const ok = ev.payload.ok !== false || ev.payload.handled === true;
          setNodeStatus((s) => ({ ...s, [ev.payload.node]: ok ? "done" : "failed" }));
          setNodeRunInfo((s) => ({ ...s, [ev.payload.node]: ev.payload as WfRunNodeEvent }));
        }
        if (ev.kind === "workflow.started" && ev.subject === "workflow." + name) {
          setNodeStatus({});
          setNodeRunInfo({});
        }
        // The run we fired (or any external trigger's) finishing lands as a
        // toast and releases the Run button.
        if (ev.subject === "workflow." + name) {
          if (ev.kind === "workflow.completed") {
            setRunning(false);
            uiRef.current.toast(
              `The run is done: ${plural(((ev.payload?.executed as string[]) || []).length, "step")}`,
              "success",
            );
          } else if (ev.kind === "workflow.failed") {
            setRunning(false);
            uiRef.current.toast(`The run failed: ${ev.payload?.error ?? "no reason was given"}`, "error");
          }
        }
      }),
    [subscribe, name],
  );

  // Reflect the status into the node data so the canvas recolours.
  React.useEffect(() => {
    setNodes((ns) =>
      ns.map((n) => {
        const st = nodeStatus[n.id];
        const data = n.data as WorkflowNodeData;
        if (data.status === st) return n;
        return { ...n, data: { ...data, status: st } };
      }),
    );
  }, [nodeStatus, setNodes]);

  /** Add a node of the given type to the canvas. */
  function addNode(type: string) {
    const taken = new Set(nodes.map((n) => n.id));
    const id = freshWorkflowID(type, taken);
    setNodes((ns) => [
      ...ns,
      {
        id,
        type: "wf",
        position: { x: 120 + ns.length * 30, y: 120 + ns.length * 30 },
        data: { wfType: type, label: "", config: {} },
      },
    ]);
    setSelected(id);
  }

  const onConnect = React.useCallback(
    (c: Parameters<typeof connectEdge>[0]) => setEdges((es) => connectEdge(c, es)),
    [setEdges],
  );

  /** Save what the canvas shows. */
  async function saveGraph(): Promise<boolean> {
    const graph = fromFlow(name, wf?.description || "", nodes, edges);
    try {
      await postJSON("/api/workflows/save", { workflow: graph });
      // A template still has the addresses of its example: it must not start by itself
      // before somebody turned it on.
      const starts = nodes.find((n) => n.data.wfType === "trigger")?.data.config as { kind?: string } | undefined;
      if (given.current?.fromTemplate && !offOnce.current && starts?.kind && starts.kind !== "manual") {
        await postAction("/api/workflows/enable", { ref: name, enabled: "false" });
        ui.toast(`${name} is saved. It does not start by itself until you turn it on in the list.`, "success");
      } else ui.toast(`${name} is saved`, "success");
      offOnce.current = true;
      return true;
    } catch (e) {
      ui.toast((e as Error).message, "error");
      return false;
    }
  }

  /**
   * Save and run.
   *
   * The run is ASYNCHRONOUS: the daemon accepts immediately and the canvas
   * follows the run live on the SSE arc — a long run is no longer hostage to
   * the HTTP proxy's timeout.
   */
  async function runGraph(payload: WorkflowInput) {
    if (running) return;
    if (!(await saveGraph())) return; // run what you see
    setRunning(true);
    setNodeStatus({});
    setNodeRunInfo({});
    try {
      await postJSON("/api/workflows/run", { ref: name, payload, async: true });
      ui.toast("The run started. The canvas shows how far it is.", "info");
    } catch (e) {
      ui.toast((e as Error).message, "error");
      setRunning(false);
    }
  }

  const selectedNode = React.useMemo(
    () => (selected ? (nodes.find((n) => n.id === selected) as WorkflowGraphNode | undefined) : undefined),
    [selected, nodes],
  );

  return (
    <Page mode="fill" width="full">
      <div className="flex flex-wrap items-center gap-x-inline gap-y-field-gap pt-inline">
        <Button variant="ghost" size="icon" aria-label="Back to list" title="All workflows" onClick={onClose}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1 basis-40">
          <h1 className="truncate text-xl font-semibold text-ink-primary">{name}</h1>
          <p className="text-sm text-ink-muted">
            {plural(nodes.length, "step")}, {plural(edges.length, "link")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-field-gap">
          <Button size="sm" variant="ghost" onClick={() => setCopilotOpen(true)} aria-label="Toggle copilot" disabled={!!loadError}>
            <Sparkles className="size-4" />
            Describe it
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setRunsOpen((v) => !v)} aria-label="Toggle run history" aria-expanded={runsOpen}>
            <History className="size-4" />
            Past runs
          </Button>
          <Button size="sm" onClick={saveGraph} aria-label="Save workflow" disabled={!wf || !!loadError}>
            <Save className="size-4" />
            Save
          </Button>
          <Button size="sm" variant="primary" onClick={() => (inputDraft === null ? void runGraph({}) : setAsking(true))} disabled={running || !wf || !!loadError} aria-label="Run workflow">
            <Play className="size-4" />
            {running ? "Running…" : "Save and run"}
          </Button>
        </div>
      </div>

      {loadError && (
        <ErrorState title="This workflow could not be opened" message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
      )}

      <WorkflowInputDialog
        open={asking}
        onOpenChange={setAsking}
        initial={lastInput || inputDraft || ""}
        onRun={(text, payload) => {
          setLastInput(text);
          setAsking(false);
          void runGraph(payload);
        }}
      />
      <WorkflowCopilotDialog
        open={copilotOpen}
        onOpenChange={setCopilotOpen}
        name={name}
        graph={fromFlow(name, wf?.description || "", nodes, edges)}
        onDraft={(draft) => {
          const { nodes: ns, edges: es } = toFlow(draft);
          setNodes(ns);
          setEdges(es);
          setSelected(null);
          setNodeStatus({});
          setWf((cur) => (cur ? { ...cur, description: draft.description || cur.description } : cur));
          ui.toast(
            `Drafted ${plural(draft.nodes?.length ?? 0, "step")}. Look at them, then save.`,
            "success",
          );
        }}
        onError={(msg) => ui.toast(msg, "error")}
      />

      {runsOpen && (
        <WorkflowRunsPanel
          name={name}
          onReplay={(run) => {
            setNodeStatus(workflowRunStatus(run));
            const info: Record<string, WfRunNodeEvent> = {};
            for (const ev of run.node_events || []) info[ev.node] = ev;
            setNodeRunInfo(info);
            const dur =
              run.finished_ms && run.started_ms
                ? `, took ${took(run.finished_ms - run.started_ms)}`
                : "";
            ui.toast(
              `The canvas shows how that run went${dur}`,
              "info",
            );
          }}
          onError={(msg) => ui.toast(msg, "error")}
        />
      )}

      {!loadError && <WorkflowGraph
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onSelect={setSelected}
        onAddNode={addNode}
        panel={
          selectedNode ? (
            <WorkflowNodePanel
              node={{ id: selectedNode.id, data: selectedNode.data }}
              runInfo={nodeRunInfo[selectedNode.id]}
              onTest={async (data) => {
                // Probe JUST this node against the CURRENT canvas (unsaved
                // edits included); the result lands in the last-run card via
                // the SSE event the probe publishes.
                const graph = fromFlow(name, wf?.description || "", nodes, edges);
                try {
                  const res = await postJSON("/api/workflows/test_node", {
                    workflow: graph,
                    node: selectedNode.id,
                    data,
                  });
                  const extra =
                    (res.port ? `, went on to “${res.port}”` : "") +
                    ((res.attempts ?? 1) > 1 ? `, after ${res.attempts} tries` : "");
                  ui.toast(`The step works${extra}`, "success");
                } catch (e) {
                  ui.toast((e as Error).message, "error");
                }
              }}
              onApply={(label, config, settings) => {
                setNodes((ns) =>
                  ns.map((n) =>
                    n.id === selectedNode.id
                      ? { ...n, data: { ...(n.data as WorkflowNodeData), label, config, settings } }
                      : n,
                  ),
                );
                ui.toast("Changed on the canvas. Save to keep it.", "success");
              }}
              onDelete={() => {
                setNodes((ns) => ns.filter((n) => n.id !== selectedNode.id));
                setEdges((es) => es.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
                setSelected(null);
              }}
              onError={(msg) => ui.toast(msg, "error")}
            />
          ) : null
        }
      />}
    </Page>
  );
}
