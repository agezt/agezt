// page.tsx — workflow page + the GRAPH (extracted from Workflows.tsx).
// Day 23 god file split (3. attempt — minimal + types-only).
//
// WHAT MOVED IN V2-3c-6a
//
// The PANELS left this file: the node configuration form, the copilot, the
// run history and the create flow are now V2 components
// (`components/v2/automate/workflow-*.tsx`), written on the Radix
// primitives, and this page renders THEM — so the legacy console and the V2
// console have one implementation of each panel, not two.
//
// The node type catalogue moved with them
// (`components/v2/automate/workflow-nodes.tsx`), which also paid the last
// raw colour literals in this file: the twelve `#a78bfa`-style hues became
// four V2 tones.
//
// WHAT STAYS HERE
//
// The GRAPH: the React Flow host, the node view, the palette, and the
// `toFlow` / `fromFlow` / `portsForNode` helpers that speak React Flow's
// shapes. The graph is V2-3c-6b.
//
// The public surface is identical: the default export is still `Workflows`,
// and features/workflows/components/Workflows.tsx still re-exports the same
// CopilotPanel + RunsDrawer + 9 helpers as before.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  addEdge,
  useNodesState,
  useEdgesState,
  type Node as RFNode,
  type Edge as RFEdge,
  type NodeProps,
  type Connection,
} from "@xyflow/react";
import {
  ArrowLeft,
  History,
  Network,
  Play,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { cn, clip, fmtWhen } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { useUI } from "@/components/ui/feedback";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import { Page } from "@/components/ui/page";
import { ErrorText } from "@/components/JsonView";
import { useEvents } from "@/app/events";
import { toneBar, toneBorder, toneForStatus, toneText } from "@/lib/tone";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";


// ---- types (extracted to ./types) ----
import type {
  WfSettings, Wf, WfNode,
  WorkflowChainKind,
  WfTemplate, WfRunNodeEvent, WfRun,
} from "./types";
// The list's shared derivations (V2-3c-5): the wire types and the chain kinds
// live in `lib/workflows.ts`, because the V2 table must reach them too and the
// V2 layer may not import a feature (src/boundaries.test.ts, R2).
import { workflowChainKind, WORKFLOW_WINDOW } from "@/lib/workflows";
// The canvas address (V2-3c-5): `#workflows/<name>` opens a graph, so the
// canvas is bookmarkable and the V2 table can hand off to it.
import { closeWorkflow, WORKFLOW_NEW, workflowNameFromHash } from "@/lib/workflownav";
// The canvas's shared vocabulary (V2-3c-6a): the per-node-type field specs,
// the reliability rules, the node summary and the run fold live in the shared
// layer, because the V2 panels need them too and the V2 layer may not import
// a feature (src/boundaries.test.ts, R2).
import {
  WORKFLOW_FAILABLE,
  workflowNodeSummary,
  workflowRunStatus,
} from "@/lib/workflowcanvas";
// The node type catalogue (V2-3c-6a): one table of node types, with a V2 tone
// each, read by the graph and by the V2 panels alike.
import {
  WORKFLOW_NODE_META,
  WORKFLOW_TONE_BORDER,
  WORKFLOW_TONE_COLOR,
  workflowNodeMeta,
} from "@/components/v2/automate/workflow-nodes";
// The panels (V2-3c-6a): written on the Radix primitives, rendered by BOTH
// consoles — this page and the V2 canvas.
import { WorkflowNodePanel, type WorkflowNodeData } from "@/components/v2/automate/workflow-node-panel";
import { WorkflowCopilotDialog } from "@/components/v2/automate/workflow-copilot";
import { WorkflowRunsPanel } from "@/components/v2/automate/workflow-runs";
import { WorkflowCreateDialog } from "@/components/v2/automate/workflow-create";
// ---- graph model (mirrors kernel/workflow) ----------------------------------


// WfSettings is the per-node reliability tuple the panel edits.

// The node view's data shape — the one the V2 node panel edits too.
type WfNodeData = WorkflowNodeData;
type WfRFNode = RFNode<WfNodeData, "wf">;


/**
 * workflowChainKind names HOW a workflow gets started, in one word.
 *
 * It lives in `lib/workflows.ts` since V2-3c-5 — the V2 table reads the same
 * kinds, and the V2 layer may not import a feature (src/boundaries.test.ts,
 * R2). It is re-exported here so the feature's own public surface is
 * unchanged.
 */
export { workflowChainKind } from "@/lib/workflows";

// The canvas's derivations moved to the shared layer in V2-3c-6a; they are
// re-exported under their old names so the feature's public surface is
// unchanged.
export { workflowNodeSummary as summarize } from "@/lib/workflowcanvas";
export { workflowRunStatus as runToStatus } from "@/lib/workflowcanvas";
export { workflowRunSourceLabel } from "@/lib/workflowcanvas";

// The panels moved to the V2 layer in V2-3c-6a; they are re-exported under
// their old names, so `CopilotPanel` and `RunsDrawer` still mean what they
// always meant.
export { WorkflowCopilotForm as CopilotPanel } from "@/components/v2/automate/workflow-copilot";
export { WorkflowRunsPanel as RunsDrawer } from "@/components/v2/automate/workflow-runs";

// portsForNode lists a node's SOURCE ports in display order. Pure +
// unit-tested ("out" stands for the kernel's default "" port).
export function portsForNode(type: string, config?: Record<string, unknown>): string[] {
  if (type === "condition") return ["true", "false"];
  if (type === "switch") {
    const cases = (config?.cases as { port?: string }[] | undefined) || [];
    const ports = cases.map((c) => c.port || "").filter(Boolean);
    return [...ports, "default"];
  }
  const ports = ["out"];
  if (WORKFLOW_FAILABLE.has(type)) ports.push("error");
  return ports;
}

// toFlow converts a stored workflow into React Flow nodes/edges. Pure +
// unit-tested. Unpositioned nodes get a simple grid so old graphs render.
export function toFlow(wf: Wf): { nodes: RFNode[]; edges: RFEdge[] } {
  const nodes: RFNode[] = (wf.nodes || []).map((n, i) => ({
    id: n.id,
    type: "wf",
    position: { x: n.x ?? (i % 4) * 240, y: n.y ?? Math.floor(i / 4) * 140 },
    data: {
      wfType: n.type,
      label: n.label || "",
      config: n.config || {},
      settings: {
        timeout_sec: n.timeout_sec,
        retries: n.retries,
        retry_delay_sec: n.retry_delay_sec,
      },
    },
  }));
  const edges: RFEdge[] = (wf.edges || []).map((e, i) => {
    // Animated flowing edges read as data in motion; the error branch is red so
    // failure paths are obvious at a glance, the rest ride the accent colour.
    const stroke = e.port === "error" ? "var(--bad)" : "var(--accent)";
    return {
      id: `e${i}-${e.from}-${e.to}`,
      source: e.from,
      target: e.to,
      sourceHandle: e.port || "out",
      label: e.port && e.port !== "out" ? e.port : undefined,
      animated: true,
      style: { stroke, strokeWidth: 2 },
      markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
    };
  });
  return { nodes, edges };
}

// fromFlow converts the canvas back to the kernel's wire shape. Pure +
// unit-tested ("out" handle → default "" port).
export function fromFlow(
  name: string,
  description: string,
  rfNodes: RFNode[],
  rfEdges: RFEdge[],
): Wf & { nodes: WfNode[] } {
  return {
    name,
    description,
    nodes: rfNodes.map((n) => {
      const d = n.data as { wfType: string; label: string; config: Record<string, unknown>; settings?: WfSettings };
      return {
        id: n.id,
        type: d.wfType,
        label: d.label || undefined,
        config: Object.keys(d.config || {}).length ? d.config : undefined,
        x: Math.round(n.position.x),
        y: Math.round(n.position.y),
        timeout_sec: d.settings?.timeout_sec || undefined,
        retries: d.settings?.retries || undefined,
        retry_delay_sec: d.settings?.retry_delay_sec || undefined,
      };
    }),
    edges: rfEdges.map((e) => ({
      from: e.source,
      to: e.target,
      port: e.sourceHandle && e.sourceHandle !== "out" ? e.sourceHandle : undefined,
    })),
  };
}

// ---- canvas node -------------------------------------------------------------

const statusRing: Record<string, string> = {
  running: "!border-accent breathe",
  done: "bg-status-good/10 !border-status-good",
  failed: "bg-status-bad/10 !border-status-bad",
};

function WfNodeView({ data, selected }: NodeProps<WfRFNode>) {
  const meta = workflowNodeMeta(data.wfType);
  const accent = WORKFLOW_TONE_BORDER[meta.tone];
  const color = WORKFLOW_TONE_COLOR[meta.tone];
  const label = meta.label;
  const Icon = meta.icon;
  const ports = portsForNode(data.wfType, data.config);
  return (
    <div
      className={cn(
        "w-[200px] overflow-hidden rounded-lg border-2 bg-card transition-colors",
        accent,
        data.status && statusRing[data.status],
        selected && "ring-2 ring-accent/60",
      )}
    >
      {data.wfType !== "trigger" && <Handle type="target" position={Position.Top} className="!bg-muted" />}
      {/* Coloured header band: a tint of the type colour + icon, so the graph
          reads at a glance by colour and shape, not by reading labels. */}
      <div
        className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold tracking-normal uppercase"
        style={{ color, backgroundColor: `color-mix(in oklch, ${color} 14%, transparent)` }}
      >
        {Icon && <Icon className="size-3" />}
        <span className="truncate">{label}</span>
      </div>
      <div className="px-3 pb-3 pt-1.5">
        <div className="truncate text-xs font-semibold">{clip(data.label || data.wfType, 26)}</div>
        <div className="truncate text-xs text-muted">{clip(workflowNodeSummary(data.wfType, data.config), 30)}</div>
      {ports.map((p, i) => (
        <Handle
          key={p}
          id={p}
          type="source"
          position={Position.Bottom}
          style={{ left: `${((i + 1) / (ports.length + 1)) * 100}%` }}
          className={cn("!bg-muted", p === "error" && "!bg-bad")}
          title={p}
        />
      ))}
      {ports.length > 1 && (
        <div className="mt-1 flex justify-around text-[8px] text-muted">
          {ports.map((p) => (
            <span key={p} className={cn(p === "error" && "text-bad")}>
              {p}
            </span>
          ))}
        </div>
      )}
      </div>
    </div>
  );
}

const nodeTypes = { wf: WfNodeView };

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

let idCounter = 0;
function freshID(type: string, taken: Set<string>): string {
  for (;;) {
    idCounter++;
    const id = `${type}_${idCounter}`;
    if (!taken.has(id)) return id;
  }
}

export function Workflows({ openName }: { openName?: string } = {}) {
  const ui = useUI();
  const { subscribe } = useEvents();
  const [list, setList] = useState<Wf[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [templates, setTemplates] = useState<WfTemplate[] | null>(null);

  // Editor state.
  const [editing, setEditing] = useState<Wf | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<RFNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<RFEdge>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [runsOpen, setRunsOpen] = useState(false);
  // The workflow list arrives whole (/api/workflows has no cursor), so the
  // render is windowed — the same guard every other list on the console uses.
  const [listWindow, setListWindow] = useState(WORKFLOW_WINDOW);
  const [nodeStatus, setNodeStatus] = useState<Record<string, string>>({});
  // Per-node last-run data (M808): input/output/attempts snippets, from the
  // live SSE arc or a replayed historical run.
  const [nodeRunInfo, setNodeRunInfo] = useState<Record<string, WfRunNodeEvent>>({});
  const editingName = useRef<string | null>(null);
  editingName.current = editing?.name ?? null;
  // Stable handle for the SSE subscription (it must not re-subscribe per render).
  const uiRef = useRef(ui);
  uiRef.current = ui;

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

  // Live node status from the journal arc while a run is in flight.
  useEffect(
    () =>
      subscribe((ev) => {
        if (!editingName.current || ev.payload?.workflow !== editingName.current) {
          if (ev.kind === "workflow.node") return;
        }
        if (ev.kind === "workflow.node" && ev.payload?.workflow === editingName.current) {
          const ok = ev.payload.ok !== false || ev.payload.handled === true;
          setNodeStatus((s) => ({ ...s, [ev.payload.node]: ok ? "done" : "failed" }));
          setNodeRunInfo((s) => ({ ...s, [ev.payload.node]: ev.payload as WfRunNodeEvent }));
        }
        if (ev.kind === "workflow.started" && ev.subject === "workflow." + editingName.current) {
          setNodeStatus({});
          setNodeRunInfo({});
        }
        // Async run terminals (M810): the run we fired (or any external
        // trigger's) finishing lands as a toast + releases the Run button.
        if (ev.subject === "workflow." + editingName.current) {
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
    [subscribe],
  );

  // Reflect status into node data so the canvas recolors.
  useEffect(() => {
    setNodes((ns) =>
      ns.map((n) => {
        const st = nodeStatus[n.id];
        const data = n.data as WfNodeData;
        if (data.status === st) return n;
        return { ...n, data: { ...data, status: st } };
      }),
    );
  }, [nodeStatus, setNodes]);

  // The gallery loads lazily, the first time the create form opens.
  useEffect(() => {
    if (!creating || templates !== null) return;
    getJSON("/api/workflows/templates")
      .then((d) => setTemplates(d.templates || []))
      .catch(() => setTemplates([]));
  }, [creating, templates]);

  function openEditor(wf: Wf) {
    const { nodes: ns, edges: es } = toFlow(wf);
    setNodes(ns);
    setEdges(es);
    setSelected(null);
    setNodeStatus({});
    setEditing(wf);
  }

  async function openByName(name: string) {
    try {
      const d = await getJSON("/api/workflows/show", { ref: name });
      if (d.workflow) openEditor(d.workflow);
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
    if (tpl) {
      // Instantiate: the template's graph under the new name, UNSAVED —
      // review on the canvas, Save persists.
      openEditor({ ...tpl.workflow, name, id: undefined, enabled: undefined });
      ui.toast(`canvas loaded from template "${tpl.title}" — review, then Save`, "info");
      return;
    }
    openEditor({
      name,
      nodes: [{ id: "start", type: "trigger", x: 0, y: 0 }],
      edges: [],
    });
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
   * graph. The canvas and the create form are still the legacy ones — they
   * migrate in V2-3c-6.
   */
  const addressedName = openName ?? workflowNameFromHash();
  const addressed = useRef<string | null>(null);
  useEffect(() => {
    if (!addressedName || addressed.current === addressedName) return;
    addressed.current = addressedName;
    if (addressedName === WORKFLOW_NEW) {
      setCreating(true);
      return;
    }
    void openByName(addressedName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addressedName]);

  function addNode(type: string) {
    const taken = new Set(nodes.map((n) => n.id));
    const id = freshID(type, taken);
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

  const onConnect = useCallback(
    (c: Connection) =>
      setEdges((es) =>
        addEdge(
          {
            ...c,
            label: c.sourceHandle && c.sourceHandle !== "out" ? c.sourceHandle : undefined,
            markerEnd: { type: MarkerType.ArrowClosed },
          },
          es,
        ),
      ),
    [setEdges],
  );

  async function saveGraph(): Promise<boolean> {
    if (!editing) return false;
    const wf = fromFlow(editing.name, editing.description || "", nodes, edges);
    try {
      await postJSON("/api/workflows/save", { workflow: wf });
      ui.toast(`${editing.name} saved`, "success");
      reload();
      return true;
    } catch (e) {
      ui.toast((e as Error).message, "error");
      return false;
    }
  }

  async function runGraph() {
    if (!editing || running) return;
    if (!(await saveGraph())) return; // run what you see
    setRunning(true);
    setNodeStatus({});
    setNodeRunInfo({});
    try {
      // Async (M810): the daemon accepts immediately and the canvas follows
      // the run live on the SSE arc — a long run is no longer hostage to
      // the HTTP proxy's timeout. Completion lands as a toast from the
      // workflow.completed/failed subscription below.
      await postJSON("/api/workflows/run", { ref: editing.name, payload: {}, async: true });
      ui.toast("run started — watching it live on the canvas", "info");
    } catch (e) {
      ui.toast((e as Error).message, "error");
      setRunning(false);
    }
  }

  const selectedNode = useMemo(
    () => (selected ? (nodes.find((n) => n.id === selected) as WfRFNode | undefined) : undefined),
    [selected, nodes],
  );

  // ---- editor mode ----
  if (editing) {
    return (
      <Page mode="fill" width="full" className="gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            aria-label="Back to list"
            onClick={() => {
              setEditing(null);
              // Leaving the canvas leaves the ADDRESS too (V2-3c-5): the V2
              // table is what the address takes the operator back to.
              closeWorkflow();
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Button>
          <Network className="h-4 w-4 text-accent" />
          <span className="font-mono text-sm">{editing.name}</span>
          <span className="text-xs text-muted">
            {nodes.length} node(s) · {edges.length} edge(s)
          </span>
          <span className="ml-auto flex items-center gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setCopilotOpen(true)} aria-label="Toggle copilot">
              <Sparkles className="h-3.5 w-3.5" /> Copilot
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRunsOpen((v) => !v)} aria-label="Toggle run history">
              <History className="h-3.5 w-3.5" /> Runs
            </Button>
            <Button size="sm" variant="ghost" onClick={saveGraph} aria-label="Save workflow">
              <Save className="h-3.5 w-3.5" /> Save
            </Button>
            <Button size="sm" onClick={runGraph} disabled={running} aria-label="Run workflow">
              <Play className={cn("h-3.5 w-3.5", running && "animate-pulse")} />
              {running ? "Running…" : "Save & Run"}
            </Button>
          </span>
        </div>
        <WorkflowCopilotDialog
          open={copilotOpen}
          onOpenChange={setCopilotOpen}
          name={editing.name}
          graph={fromFlow(editing.name, editing.description || "", nodes, edges)}
          onDraft={(wf) => {
            const { nodes: ns, edges: es } = toFlow(wf);
            setNodes(ns);
            setEdges(es);
            setSelected(null);
            setNodeStatus({});
            setEditing((cur) => (cur ? { ...cur, description: wf.description || cur.description } : cur));
            ui.toast(
              `copilot drafted ${wf.nodes?.length ?? 0} node(s) — review the canvas, then Save`,
              "success",
            );
          }}
          onError={(msg) => ui.toast(msg, "error")}
        />
        {runsOpen && (
          <WorkflowRunsPanel
            name={editing.name}
            onReplay={(run) => {
              setNodeStatus(workflowRunStatus(run));
              const info: Record<string, WfRunNodeEvent> = {};
              for (const ev of run.node_events || []) info[ev.node] = ev;
              setNodeRunInfo(info);
              const dur =
                run.finished_ms && run.started_ms ? ` in ${((run.finished_ms - run.started_ms) / 1000).toFixed(1)}s` : "";
              ui.toast(`replaying ${run.status} run${dur} — ${(run.node_events || []).length} node event(s)`, "info");
            }}
            onError={(msg) => ui.toast(msg, "error")}
          />
        )}
        <div className="flex min-h-[360px] flex-1 rounded-lg border border-border">
          <div className="flex w-36 shrink-0 flex-col gap-1 overflow-y-auto border-r border-border bg-card p-2">
            <div className="mb-1 text-xs font-semibold tracking-normal text-muted uppercase">Nodes</div>
            {WORKFLOW_NODE_META.filter((m) => m.type !== "trigger").map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.type}
                  onClick={() => addNode(m.type)}
                  aria-label={`Add ${m.label} node`}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md border-2 bg-panel px-2 py-1 text-left text-[11px] transition-colors hover:bg-accent/10",
                    WORKFLOW_TONE_BORDER[m.tone],
                  )}
                >
                  <Icon className="size-3 shrink-0" style={{ color: WORKFLOW_TONE_COLOR[m.tone] }} />
                  {m.label}
                </button>
              );
            })}
          </div>
          <div className="min-w-0 flex-1">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeClick={(_, n) => setSelected(n.id)}
              onPaneClick={() => setSelected(null)}
              fitView
              deleteKeyCode={["Delete", "Backspace"]}
              proOptions={{ hideAttribution: true }}
              minZoom={0.2}
            >
              <Background gap={16} color="var(--border)" />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
          {selectedNode && (
            <WorkflowNodePanel
              node={selectedNode}
              runInfo={nodeRunInfo[selectedNode.id]}
              onTest={async (data) => {
                // Probe JUST this node against the CURRENT canvas (unsaved
                // edits included); the result lands in the Last-run card via
                // the SSE event the probe publishes.
                const wf = fromFlow(editing.name, editing.description || "", nodes, edges);
                try {
                  const res = await postJSON(
                    "/api/workflows/test_node",
                    { workflow: wf, node: selectedNode.id, data },
                  );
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
                      ? { ...n, data: { ...(n.data as WfNodeData), label, config, settings } }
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
          )}
        </div>
      </Page>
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
        onOpenChange={setCreating}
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
                onClick={() => openByName(w.name)}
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
