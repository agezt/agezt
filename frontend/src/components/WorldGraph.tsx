// The world as a picture: names, with a line and a verb between those that are connected.
//
// Connected names stand near each other. Dragging moves the picture and the buttons
// zoom; the wheel scrolls the page, because the picture sits in the middle of one.
import * as React from "react";
import {
  BaseEdge,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useInternalNode,
  type Edge,
  type EdgeProps,
  type InternalNode,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { worldGraphEntities, worldLayout, worldVerb } from "@/lib/world";
import type { WorldListResponseEdgesItem, WorldListResponseEntitiesItem } from "@/app/api/types.generated";

type Entity = {
  id: WorldListResponseEntitiesItem["id"];
  name?: WorldListResponseEntitiesItem["name"];
  kind?: WorldListResponseEntitiesItem["kind"];
  weight?: WorldListResponseEntitiesItem["weight"];
};
type WorldEdge = {
  from: WorldListResponseEdgesItem["from"];
  to: WorldListResponseEdgesItem["to"];
  verb?: WorldListResponseEdgesItem["verb"];
};
type Thing = Node<{ name: string; kind: string }, "thing">;

function ThingNode({ data }: NodeProps<Thing>) {
  return (
    <div
      className="flex w-40 flex-col items-center rounded-xl border border-line-default bg-surface-raised px-3 py-1.5 text-center shadow-e1"
      title={data.name}
    >
      <span className="line-clamp-2 break-words text-sm font-medium leading-tight text-ink-primary">{data.name}</span>
      <span className="text-xs text-ink-muted">{data.kind}</span>
      {/* React Flow draws no line without handles; ours start at the border instead. */}
      <Handle type="target" position={Position.Top} className="invisible" />
      <Handle type="source" position={Position.Bottom} className="invisible" />
    </div>
  );
}

/** Where the line from the middle of `a` towards the middle of `b` leaves `a`. */
function borderPoint(a: InternalNode, b: InternalNode): { x: number; y: number } {
  const w = (a.measured.width ?? 0) / 2;
  const h = (a.measured.height ?? 0) / 2;
  const ax = a.internals.positionAbsolute.x + w;
  const ay = a.internals.positionAbsolute.y + h;
  const dx = b.internals.positionAbsolute.x + (b.measured.width ?? 0) / 2 - ax;
  const dy = b.internals.positionAbsolute.y + (b.measured.height ?? 0) / 2 - ay;
  const t = Math.min(dx ? w / Math.abs(dx) : Infinity, dy ? h / Math.abs(dy) : Infinity, 1);
  return { x: ax + dx * t, y: ay + dy * t };
}

function StraightEdge({ source, target, label, markerEnd }: EdgeProps) {
  const a = useInternalNode(source);
  const b = useInternalNode(target);
  if (!a || !b) return null;
  const from = borderPoint(a, b);
  const to = borderPoint(b, a);
  return (
    <BaseEdge
      path={`M${from.x},${from.y}L${to.x},${to.y}`}
      markerEnd={markerEnd}
      label={label}
      labelX={(from.x + to.x) / 2}
      labelY={(from.y + to.y) / 2}
      labelStyle={{ fontSize: 11, fill: "var(--ink-secondary)" }}
      labelBgStyle={{ fill: "var(--surface-sunken)" }}
      labelBgPadding={[4, 2]}
      style={{ stroke: "var(--line-control)" }}
    />
  );
}

// React Flow paints its buttons for a light page unless it is told the colours.
const CONTROLS = {
  "--xy-controls-button-background-color": "var(--surface-raised)",
  "--xy-controls-button-background-color-hover": "var(--surface-sunken)",
  "--xy-controls-button-color": "var(--ink-primary)",
  "--xy-controls-button-color-hover": "var(--ink-primary)",
  "--xy-controls-button-border-color": "var(--line-subtle)",
} as React.CSSProperties;

const nodeTypes = { thing: ThingNode };
const edgeTypes = { straight: StraightEdge };

export function WorldGraph({ entities, edges }: { entities: Entity[]; edges: WorldEdge[] }) {
  const { nodes, lines } = React.useMemo(() => {
    const drawn = worldGraphEntities(entities, edges);
    const at = worldLayout(
      drawn.map((e) => e.id),
      edges,
    );
    const nodes: Thing[] = drawn.map((e) => ({
      id: e.id,
      type: "thing",
      position: at[e.id],
      data: { name: e.name || e.id, kind: e.kind || "" },
    }));
    const lines: Edge[] = edges
      .filter((e) => at[e.from] && at[e.to] && e.from !== e.to)
      .map((e, i) => ({
        id: `${e.from}-${e.to}-${i}`,
        type: "straight",
        source: e.from,
        target: e.to,
        label: worldVerb(e.verb ?? ""),
        markerEnd: { type: MarkerType.ArrowClosed, color: "var(--line-control)" },
      }));
    return { nodes, lines };
  }, [entities, edges]);

  return (
    <ReactFlow
      // A new set of names is a new picture, and is fitted to the frame again.
      key={nodes.map((n) => n.id).join()}
      nodes={nodes}
      edges={lines}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      fitView
      fitViewOptions={{ padding: 0.06, minZoom: 0.62, maxZoom: 1.1 }}
      nodesConnectable={false}
      nodesDraggable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      elementsSelectable={false}
      zoomOnScroll={false}
      preventScrolling={false}
      minZoom={0.1}
      style={CONTROLS}
    >
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
