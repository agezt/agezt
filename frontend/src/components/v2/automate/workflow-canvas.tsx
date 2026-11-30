// V2 workflow canvas — the whole editor, on the V2 primitives.
//
// WHY THIS EXISTS
//
// The canvas was one branch of a 1,497-line page: the editor state, the live
// SSE subscription, the save and run paths, the toolbar, the graph and the
// panels around it. V2-3c-6a moved the **panels**; this slice moves the rest.
//
// So the canvas is ONE component now, and both consoles render it:
//
//   - the legacy console's Workflows page opens it (its list is still the
//     legacy card list — that surface is V2-4's business);
//   - the V2 console opens it from the ADDRESS (`#workflows/<name>`), so the
//     graph you were editing yesterday has a URL in either console.
//
// ONE IMPLEMENTATION, TWO SURFACES
//
// There is no second canvas to drift: the editor state, the live arc, the
// save and run paths, the copilot, the run history and the node form are one
// component, and both consoles point it at the same graph.
//
// WHAT DID NOT CHANGE
//
// The daemon's contract: the same endpoints (`/api/workflows/show`, `/save`,
// `/run`, `/test_node`, `/draft`, `/refine`, `/runs`), the same wire shape,
// the same refusals, and the same promise — the copilot's answer comes back
// **unsaved**, and Save is what persists it.
import * as React from "react";
import { ArrowLeft, History, Network, Play, Save, Sparkles } from "lucide-react";
import { useEdgesState, useNodesState, type Edge as RFEdge } from "@xyflow/react";
import { getJSON, postJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { useUI } from "@/components/ui/feedback";
import { Button } from "@/components/ui/v2/button";
import { Page } from "@/components/ui/v2/page";
import { WorkflowCopilotDialog } from "@/components/v2/automate/workflow-copilot";
import {
  WorkflowGraph,
  connectEdge,
  freshWorkflowID,
  fromFlow,
  toFlow,
  type WorkflowGraphNode,
} from "@/components/v2/automate/workflow-graph";
import { WorkflowNodePanel, type WorkflowNodeData } from "@/components/v2/automate/workflow-node-panel";
import { WorkflowRunsPanel } from "@/components/v2/automate/workflow-runs";
import { workflowRunStatus } from "@/lib/workflowcanvas";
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
  initial?: Wf;
  /** Leave the canvas. */
  onClose: () => void;
}) {
  const ui = useUI();
  const { subscribe } = useEvents();
  // The graph the caller handed over — read once, so a caller that rebuilds
  // the object on every render does not reload the canvas.
  const given = React.useRef(initial);

  const [wf, setWf] = React.useState<Wf | null>(given.current ?? null);
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowGraphNode>(
    given.current ? toFlow(given.current).nodes : [],
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<RFEdge>(
    given.current ? toFlow(given.current).edges : [],
  );
  const [selected, setSelected] = React.useState<string | null>(null);
  const [running, setRunning] = React.useState(false);
  const [copilotOpen, setCopilotOpen] = React.useState(false);
  const [runsOpen, setRunsOpen] = React.useState(false);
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
        if (!d.workflow) return;
        const { nodes: ns, edges: es } = toFlow(d.workflow);
        setNodes(ns);
        setEdges(es);
        setSelected(null);
        setNodeStatus({});
        setWf(d.workflow);
      } catch (e) {
        if (!cancelled) uiRef.current.toast((e as Error).message, "error");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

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
              `run completed — ${((ev.payload?.executed as string[]) || []).length} node(s)`,
              "success",
            );
          } else if (ev.kind === "workflow.failed") {
            setRunning(false);
            uiRef.current.toast(`run failed: ${ev.payload?.error ?? "see the journal"}`, "error");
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
      ui.toast(`${name} saved`, "success");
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
  async function runGraph() {
    if (running) return;
    if (!(await saveGraph())) return; // run what you see
    setRunning(true);
    setNodeStatus({});
    setNodeRunInfo({});
    try {
      await postJSON("/api/workflows/run", { ref: name, payload: {}, async: true });
      ui.toast("run started — watching it live on the canvas", "info");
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
      <div className="flex flex-wrap items-center gap-row-gap">
        <Button variant="ghost" size="sm" aria-label="Back to list" onClick={onClose}>
          <ArrowLeft />
        </Button>
        <Network className="size-4 text-accent" />
        <span className="font-mono text-sm text-ink-primary">{name}</span>
        <span className="text-xs text-ink-muted">
          {nodes.length} node(s) · {edges.length} edge(s)
        </span>
        <span className="ml-auto flex items-center gap-row-gap">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCopilotOpen(true)}
            aria-label="Toggle copilot"
          >
            <Sparkles />
            Copilot
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setRunsOpen((v) => !v)}
            aria-label="Toggle run history"
          >
            <History />
            Runs
          </Button>
          <Button variant="ghost" size="sm" onClick={saveGraph} aria-label="Save workflow">
            <Save />
            Save
          </Button>
          <Button variant="primary" size="sm" onClick={runGraph} disabled={running} aria-label="Run workflow">
            <Play />
            {running ? "Running…" : "Save & Run"}
          </Button>
        </span>
      </div>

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
            `copilot drafted ${draft.nodes?.length ?? 0} node(s) — review the canvas, then Save`,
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
                ? ` in ${((run.finished_ms - run.started_ms) / 1000).toFixed(1)}s`
                : "";
            ui.toast(
              `replaying ${run.status} run${dur} — ${(run.node_events || []).length} node event(s)`,
              "info",
            );
          }}
          onError={(msg) => ui.toast(msg, "error")}
        />
      )}

      <WorkflowGraph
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
                    (res.port ? ` — port ${res.port}` : "") +
                    ((res.attempts ?? 1) > 1 ? ` — ${res.attempts} attempts` : "");
                  ui.toast(`node test ok${extra}`, "success");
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
                ui.toast("node updated — Save to persist", "success");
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
      />
    </Page>
  );
}
