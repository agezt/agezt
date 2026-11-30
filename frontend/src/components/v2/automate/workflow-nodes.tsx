// V2 workflow nodes — the catalogue of node types.
//
// WHY THIS EXISTS
//
// The canvas had a `NODE_META` table inside the feature's page file: a label,
// an icon, a border accent class and a colour, per node type. It was the one
// place that said what a node TYPE is, and the node card, the palette and the
// configuration panel all read it.
//
// Two things forced it out of the feature:
//
//   1. The node panel moved to the V2 layer in V2-3c-6a, and the V2 layer may
//      not import a feature (src/boundaries.test.ts, R2).
//   2. The table carried six RAW COLOUR LITERALS — `#a78bfa`, `#f472b6`,
//      `#60a5fa`, `#34d399`, `#fbbf24`, `#818cf8` — and the token discipline
//      (src/tokens.v2.test.ts) holds that a component names no colour a theme
//      cannot change. The canvas node colours were the last raw literals in
//      the Workflows feature, and they are PAID here: the ledger entry for
//      `features/workflows/components/page.tsx` goes from 12 to nothing.
//
// THE RAINBOW BECAME FOUR TONES
//
// The old table gave fourteen node types fourteen different hues, which read
// as decoration: nothing about a colour told the operator anything, and a
// colour no theme can change is a colour no contrast gate can measure.
//
// The new table gives each type a TONE — and a tone is a meaning, the same
// meaning the rest of the console uses (`lib/tone.ts`):
//
//   good  — the graph starts here, and the graph ends well
//   accent — this node DOES something (a tool call, a thought, a rewrite)
//   info  — this node talks outward or waits (HTTP, a script, a delay)
//   warn  — this node BRANCHES or waits for a human (a condition, an approval)
//
// Four tones carry the same information fourteen hues pretended to. The icon
// and the label still tell the types apart.
import {
  Clock,
  Code2,
  Filter as FilterIcon,
  GitBranch,
  Globe,
  List,
  Merge as MergeIcon,
  ShieldCheck,
  Sparkles,
  Split,
  Wand2,
  Wrench,
  Workflow as WorkflowIcon,
  Zap,
  type LucideIcon,
} from "lucide-react";

/** The tone a node type wears. It is a meaning, not a colour. */
export type WorkflowNodeTone = "good" | "accent" | "warn" | "info";

/** One node type: what it is called, what it wears, what it looks like. */
export interface WorkflowNodeMeta {
  type: string;
  label: string;
  tone: WorkflowNodeTone;
  icon: LucideIcon;
}

/** The node types, in palette order. The trigger is first — it is the root. */
export const WORKFLOW_NODE_META: WorkflowNodeMeta[] = [
  { type: "trigger", label: "Trigger", tone: "good", icon: Zap },
  { type: "tool", label: "Tool", tone: "accent", icon: Wrench },
  { type: "llm", label: "LLM", tone: "accent", icon: Sparkles },
  { type: "condition", label: "If/Else", tone: "warn", icon: GitBranch },
  { type: "transform", label: "Transform", tone: "accent", icon: Wand2 },
  { type: "delay", label: "Delay", tone: "info", icon: Clock },
  { type: "http", label: "HTTP", tone: "info", icon: Globe },
  { type: "code", label: "Code", tone: "info", icon: Code2 },
  { type: "map", label: "Map", tone: "accent", icon: List },
  { type: "filter", label: "Filter", tone: "accent", icon: FilterIcon },
  { type: "switch", label: "Switch", tone: "warn", icon: Split },
  { type: "merge", label: "Merge", tone: "warn", icon: MergeIcon },
  { type: "approval", label: "Approval", tone: "warn", icon: ShieldCheck },
  { type: "subworkflow", label: "Sub-Workflow", tone: "accent", icon: WorkflowIcon },
];

/** The tone's border class — the accent a node card wears. */
export const WORKFLOW_TONE_BORDER: Record<WorkflowNodeTone, string> = {
  good: "border-status-good",
  accent: "border-accent",
  warn: "border-status-warn",
  info: "border-status-info",
};

/** The tone's colour — the header band and the icon. */
export const WORKFLOW_TONE_COLOR: Record<WorkflowNodeTone, string> = {
  good: "var(--status-good)",
  accent: "var(--accent)",
  warn: "var(--status-warn)",
  info: "var(--status-info)",
};

/**
 * The node type's own metadata.
 *
 * An unknown type still says something: the type name is the label, and the
 * accent tone is the neutral one.
 */
export function workflowNodeMeta(type: string): WorkflowNodeMeta {
  return (
    WORKFLOW_NODE_META.find((m) => m.type === type) ?? {
      type,
      label: type,
      tone: "accent",
      icon: WorkflowIcon,
    }
  );
}
