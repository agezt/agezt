// The kinds of steps a workflow can have: what each is called, its icon and its tone. A
// tone is a meaning (it starts, it does, it waits or branches), not a colour of its own.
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
  { type: "trigger", label: "Start", tone: "good", icon: Zap },
  { type: "tool", label: "Tool", tone: "accent", icon: Wrench },
  { type: "llm", label: "Ask a model", tone: "accent", icon: Sparkles },
  { type: "condition", label: "If/Else", tone: "warn", icon: GitBranch },
  { type: "transform", label: "Transform", tone: "accent", icon: Wand2 },
  { type: "delay", label: "Wait", tone: "info", icon: Clock },
  { type: "http", label: "Web request", tone: "info", icon: Globe },
  { type: "code", label: "Run code", tone: "info", icon: Code2 },
  { type: "map", label: "For each", tone: "accent", icon: List },
  { type: "filter", label: "Filter", tone: "accent", icon: FilterIcon },
  { type: "switch", label: "Switch", tone: "warn", icon: Split },
  { type: "merge", label: "Merge", tone: "warn", icon: MergeIcon },
  { type: "approval", label: "Approval", tone: "warn", icon: ShieldCheck },
  { type: "subworkflow", label: "Other workflow", tone: "accent", icon: WorkflowIcon },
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
