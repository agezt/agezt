// V2 workflow graph — the node canvas, on the V2 tokens.
//
// WHY THIS EXISTS
//
// The graph was the last piece of the Workflows canvas that still spoke the
// legacy flat vocabulary: the node card drew itself with `bg-card`,
// `text-muted` and `bg-panel`, the palette did the same, and the whole thing
// carried fourteen node types with fourteen raw hues.
//
// V2-3c-6a moved the node **catalogue** (the label, the icon and the tone)
// into the V2 layer. This file moves the **graph** that wears it: the node
// card, the palette and the React Flow host.
//
// WHAT IT IS
//
//   - `WorkflowGraph` — the palette and the canvas, side by side;
//   - `WorkflowNodeView` — the node card, on the V2 tokens and the V2 tones;
//   - `toFlow` / `fromFlow` — the conversions between the daemon's graph and
//     React Flow's shapes.
//
// `toFlow` and `fromFlow` live HERE and not in `lib/` on purpose: they speak
// React Flow's shapes — a node is a `Node`, an edge is an `Edge`, and the
// arrowhead is React Flow's own `MarkerType`. The shared layer
// (`lib/workflowcanvas.ts`) holds the vocabulary that is NOT React Flow's: the
// field table, the reliability rules, the ports, the summary and the run fold.
//
// THE TONES
//
// The node card wears its type's **tone** — `good`, `accent`, `info` or
// `warn` — not a hue. A tone is a meaning the whole console shares; a hue is
// decoration no theme can change and no contrast gate can measure. The icon
// and the label still tell the types apart.
import * as React from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  addEdge,
  type Connection,
  type Edge as RFEdge,
  type Node as RFNode,
  type NodeProps,
  type OnEdgesChange,
  type OnNodesChange,
} from "@xyflow/react";
import { cn, clip } from "@/app/utils";
import { workflowNodePorts, workflowNodeSummary } from "@/lib/workflowcanvas";
import type { Wf, WfNode, WfSettings } from "@/lib/workflows";
// The node's data is ONE type: the panel edits it and the graph draws it. It
// lives with the panel (a type-only import — the graph does not pull the
// panel's code in) because the panel must not depend on React Flow.
import type { WorkflowNodeData } from "@/components/v2/automate/workflow-node-panel";
import {
  WORKFLOW_NODE_META,
  WORKFLOW_TONE_BORDER,
  WORKFLOW_TONE_COLOR,
  workflowNodeMeta,
} from "@/components/v2/automate/workflow-nodes";

/** A node on the canvas. */
export type WorkflowGraphNode = RFNode<WorkflowNodeData, "wf">;

/**
 * The status ring a node wears while a run is in flight.
 *
 * A tone, not a hue: a running node pulses in the accent, a node that ended
 * well is good, a node that failed is bad.
 */
const STATUS_RING: Record<string, string> = {
  running: "!border-accent breathe",
  done: "bg-status-good/10 !border-status-good",
  failed: "bg-status-bad/10 !border-status-bad",
};

/**
 * The node card.
 *
 * It says three things: what KIND of node this is (the tone, the icon and the
 * type's label), what the operator NAMED it, and what it is configured to do
 * (the one-line summary).
 */
function WorkflowNodeView({ data, selected }: NodeProps<WorkflowGraphNode>) {
  const meta = workflowNodeMeta(data.wfType);
  const Icon = meta.icon;
  const ports = workflowNodePorts(data.wfType, data.config);
  return (
    <div
      className={cn(
        "w-[200px] overflow-hidden rounded-control border-2 bg-surface-raised transition-colors",
        WORKFLOW_TONE_BORDER[meta.tone],
        data.status && STATUS_RING[data.status],
        selected && "ring-2 ring-accent/60",
      )}
    >
      {data.wfType !== "trigger" && (
        <Handle type="target" position={Position.Top} className="!bg-ink-muted" />
      )}
      {/* The coloured header band: a tint of the type's tone plus the icon, so
          the graph reads at a glance by shape and tone, not by reading labels. */}
      <div
        className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold tracking-normal uppercase"
        style={{
          color: WORKFLOW_TONE_COLOR[meta.tone],
          backgroundColor: `color-mix(in oklch, ${WORKFLOW_TONE_COLOR[meta.tone]} 14%, transparent)`,
        }}
      >
        <Icon className="size-3" />
        <span className="truncate">{meta.label}</span>
      </div>
      <div className="px-3 pb-3 pt-1.5">
        <div className="truncate text-xs font-semibold text-ink-primary">
          {clip(data.label || data.wfType, 26)}
        </div>
        <div className="truncate text-xs text-ink-muted">
          {clip(workflowNodeSummary(data.wfType, data.config), 30)}
        </div>
      {ports.map((p, i) => (
        <Handle
          key={p}
          id={p}
          type="source"
          position={Position.Bottom}
          style={{ left: `${((i + 1) / (ports.length + 1)) * 100}%` }}
          className={cn("!bg-ink-muted", p === "error" && "!bg-status-bad")}
          title={p}
        />
      ))}
      {ports.length > 1 && (
        <div className="mt-1 flex justify-around text-[8px] text-ink-muted">
          {ports.map((p) => (
            <span key={p} className={cn(p === "error" && "text-status-bad")}>
              {p}
            </span>
          ))}
        </div>
      )}
      </div>
    </div>
  );
}

const nodeTypes = { wf: WorkflowNodeView };

/**
 * toFlow converts a stored workflow into React Flow nodes and edges.
 *
 * Unpositioned nodes get a simple grid, so an old graph still renders.
 */
export function toFlow(wf: Wf): { nodes: WorkflowGraphNode[]; edges: RFEdge[] } {
  const nodes: WorkflowGraphNode[] = (wf.nodes || []).map((n, i) => ({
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
    const stroke = e.port === "error" ? "var(--status-bad)" : "var(--accent)";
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

/**
 * fromFlow converts the canvas back to the daemon's wire shape.
 *
 * The "out" handle is the kernel's default "" port.
 */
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
      const d = n.data as {
        wfType: string;
        label: string;
        config: Record<string, unknown>;
        settings?: WfSettings;
      };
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

/**
 * connectEdge wires two nodes together.
 *
 * A connection that leaves a named port KEEPS the port as the edge's label —
 * that is how the operator sees which branch they drew.
 */
export function connectEdge(connection: Connection, edges: RFEdge[]): RFEdge[] {
  return addEdge(
    {
      ...connection,
      label: connection.sourceHandle && connection.sourceHandle !== "out" ? connection.sourceHandle : undefined,
      markerEnd: { type: MarkerType.ArrowClosed },
    },
    edges,
  );
}

let idCounter = 0;

/** A fresh node id that no node on the canvas is already using. */
export function freshWorkflowID(type: string, taken: Set<string>): string {
  for (;;) {
    idCounter++;
    const id = `${type}_${idCounter}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * The graph: the palette on the left, the canvas in the middle, and whatever
 * panel the caller wants beside it on the right.
 */
export function WorkflowGraph({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onSelect,
  onAddNode,
  panel,
}: {
  nodes: WorkflowGraphNode[];
  edges: RFEdge[];
  onNodesChange: OnNodesChange<WorkflowGraphNode>;
  onEdgesChange: OnEdgesChange<RFEdge>;
  onConnect: (connection: Connection) => void;
  /** Select a node, or deselect when the id is null. */
  onSelect: (id: string | null) => void;
  /** Add a node of the given type to the canvas. */
  onAddNode: (type: string) => void;
  /** The panel beside the canvas — the node form. */
  panel?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[360px] flex-1 rounded-control border border-line-default">
      {/* The palette: every node type the graph can hold, with its tone. */}
      <div className="flex w-36 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line-default bg-surface-raised p-2">
        <div className="mb-1 text-xs font-semibold tracking-normal text-ink-muted uppercase">
          Nodes
        </div>
        {WORKFLOW_NODE_META.filter((m) => m.type !== "trigger").map((m) => {
          const Icon = m.icon;
          return (
            <button
              key={m.type}
              type="button"
              onClick={() => onAddNode(m.type)}
              aria-label={`Add ${m.label} node`}
              className={cn(
                "flex items-center gap-1.5 rounded-control border-2 bg-surface-sunken px-2 py-1 text-left text-[11px] transition-colors hover:bg-accent/10",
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
          onNodeClick={(_, n) => onSelect(n.id)}
          onPaneClick={() => onSelect(null)}
          fitView
          deleteKeyCode={["Delete", "Backspace"]}
          proOptions={{ hideAttribution: true }}
          minZoom={0.2}
        >
          <Background gap={16} color="var(--line-subtle)" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>

      {panel}
    </div>
  );
}
