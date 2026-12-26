// lib/workflows.ts — the shared workflow vocabulary (V2-3c-5).
//
// WHY THIS EXISTS
//
// The legacy Workflows view was one 1,537-line page with a React Flow canvas in
// it, and the workflow types and the list's derivations lived inside
// `features/workflows/components/types.ts` and `page.tsx`.
//
// The V2 layer cannot import a feature (src/boundaries.test.ts, R2), so the
// wire types and the derivations both surfaces need moved **up** here — the
// same move V2-3c-1 made for the schedules and V2-3c-3 for the standing
// orders.
//
// The types are narrowings of the generated daemon catalog
// (`@/app/api/types.generated`), not hand-written copies of it: when the
// contract changes, the catalog changes, and these narrowings change with it.
//
// THE CANVAS HELPERS STAY
//
// `toFlow`, `fromFlow`, `portsForNode` and `summarize` are the React Flow
// helpers — they belong to the canvas, and the canvas is V2-3c-6. They stay
// in the feature until that slice moves them, so this slice touches the LIST
// only.
import type { Tone } from "@/lib/tone";
import type {
  WorkflowDraftResponseWorkflow,
  WorkflowDraftResponseWorkflowEdgesItem,
  WorkflowDraftResponseWorkflowNodesItem,
  WorkflowListResponseWorkflowsItem,
  WorkflowRunsResponseRunsItem,
  WorkflowRunsResponseRunsItemNodeEventsItem,
  WorkflowTemplatesResponseTemplatesItem,
} from "@/app/api/types.generated";

// WfNode is a workflow node as the canvas reads it.
export type WfNode = {
  id: WorkflowDraftResponseWorkflowNodesItem["id"];
  type: WorkflowDraftResponseWorkflowNodesItem["type"];
  label?: WorkflowDraftResponseWorkflowNodesItem["label"];
  config?: WorkflowDraftResponseWorkflowNodesItem["config"];
  x?: WorkflowDraftResponseWorkflowNodesItem["x"];
  y?: WorkflowDraftResponseWorkflowNodesItem["y"];
  timeout_sec?: WorkflowDraftResponseWorkflowNodesItem["timeout_sec"];
  retries?: WorkflowDraftResponseWorkflowNodesItem["retries"];
  retry_delay_sec?: WorkflowDraftResponseWorkflowNodesItem["retry_delay_sec"];
};

export type WfSettings = {
  timeout_sec?: WorkflowDraftResponseWorkflowNodesItem["timeout_sec"];
  retries?: WorkflowDraftResponseWorkflowNodesItem["retries"];
  retry_delay_sec?: WorkflowDraftResponseWorkflowNodesItem["retry_delay_sec"];
};

// WfEdge is a workflow edge as the canvas reads it.
type WfEdge = {
  from: WorkflowDraftResponseWorkflowEdgesItem["from"];
  to: WorkflowDraftResponseWorkflowEdgesItem["to"];
  port?: WorkflowDraftResponseWorkflowEdgesItem["port"];
};

export type Wf = {
  id?: WorkflowDraftResponseWorkflow["id"];
  name: WorkflowDraftResponseWorkflow["name"];
  description?: WorkflowDraftResponseWorkflow["description"];
  enabled?: WorkflowDraftResponseWorkflow["enabled"];
  // The LIST answer carries the shape, not the graph: /api/workflows answers
  // with node_count and edge_count, and the canvas asks for the draft when it
  // needs the nodes themselves.
  nodes?: WfNode[] | null;
  edges?: WfEdge[] | null;
  trigger_kind?: WorkflowDraftResponseWorkflow["trigger_kind"];
  trigger_detail?: WorkflowDraftResponseWorkflow["trigger_detail"];
  node_count?: WorkflowDraftResponseWorkflow["node_count"];
  last_run?: WorkflowDraftResponseWorkflow["last_run"];
};

/**
 * The list row, exactly as the daemon sends it.
 *
 * The list is narrower than the draft: a row has a trigger KIND and a node
 * COUNT, not a graph. Both surfaces read the same wire, so both read this.
 */
export type WorkflowRow = WorkflowListResponseWorkflowsItem;

export interface WorkflowChainKind {
  label: string;
  /** One short sentence the badge itself cannot say. Rendered as a tooltip. */
  detail: string;
  tone: Tone;
}

export type WfTemplate = {
  name: WorkflowTemplatesResponseTemplatesItem["name"];
  title: WorkflowTemplatesResponseTemplatesItem["title"];
  description: WorkflowTemplatesResponseTemplatesItem["description"];
  category: WorkflowTemplatesResponseTemplatesItem["category"];
  example?: WorkflowTemplatesResponseTemplatesItem["example"];
  node_count?: WorkflowTemplatesResponseTemplatesItem["node_count"];
  workflow: Wf;
};

// WfRunNodeEvent is a run's node event as the view reads it.
export type WfRunNodeEvent = {
  node: WorkflowRunsResponseRunsItemNodeEventsItem["node"];
  ok?: WorkflowRunsResponseRunsItemNodeEventsItem["ok"];
  handled?: WorkflowRunsResponseRunsItemNodeEventsItem["handled"];
  port?: WorkflowRunsResponseRunsItemNodeEventsItem["port"];
  label?: WorkflowRunsResponseRunsItemNodeEventsItem["label"];
  error?: WorkflowRunsResponseRunsItemNodeEventsItem["error"];
  input?: WorkflowRunsResponseRunsItemNodeEventsItem["input"];
  output?: WorkflowRunsResponseRunsItemNodeEventsItem["output"];
  output_truncated?: WorkflowRunsResponseRunsItemNodeEventsItem["output_truncated"];
  attempts?: WorkflowRunsResponseRunsItemNodeEventsItem["attempts"];
};

export type WfRun = {
  correlation_id: WorkflowRunsResponseRunsItem["correlation_id"];
  status: WorkflowRunsResponseRunsItem["status"];
  started_ms?: WorkflowRunsResponseRunsItem["started_ms"];
  finished_ms?: WorkflowRunsResponseRunsItem["finished_ms"];
  node_events?: WfRunNodeEvent[] | null;
  error?: WorkflowRunsResponseRunsItem["error"];
  source?: WorkflowRunsResponseRunsItem["source"];
  runner?: WorkflowRunsResponseRunsItem["runner"];
  agent?: WorkflowRunsResponseRunsItem["agent"];
  schedule_id?: WorkflowRunsResponseRunsItem["schedule_id"];
  standing_id?: WorkflowRunsResponseRunsItem["standing_id"];
  trigger_subject?: WorkflowRunsResponseRunsItem["trigger_subject"];
  parent_correlation_id?: WorkflowRunsResponseRunsItem["parent_correlation_id"];
};

// --- the list's derivations ------------------------------------------------

/** How many workflow rows render at once; a load-more footer grows it. */
export const WORKFLOW_WINDOW = 40;

/**
 * The name rule.
 *
 * A workflow's name is its permanent handle — the CLI, the schedule targets
 * and the daemon's own routes all address it by name — so it is lowercase,
 * and it is fixed once the workflow exists.
 */
export const WORKFLOW_NAME_RULE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * workflowNameError says why a name is refused, or "" when it is legal.
 *
 * The rule travels with the create form, so both consoles refuse the same
 * names for the same reason.
 */
export function workflowNameError(name: string): string {
  const value = name.trim();
  if (!value) return "a name is required";
  if (!WORKFLOW_NAME_RULE.test(value)) {
    return "name must be lowercase letters/digits/dots/dashes";
  }
  return "";
}

/** How a workflow gets started — the buckets the list filters by. */
export type WorkflowChainId = "draft" | "scheduled" | "reactive" | "on-demand";

/**
 * workflowChainId names HOW a workflow gets started, in one word.
 *
 * This replaces four functions — workflowExecutionContract,
 * workflowRunContractSummary, workflowInvocationPassport and
 * workflowIdentityBoundary — which took the same input, branched the same way,
 * returned the same tones, and reached the same conclusion in four different
 * phrasings ("not an agent identity", "owns no soul, memory, inbox", "without
 * turning the workflow into an agent"). Each workflow row rendered all four,
 * two of them behind a disclosure. That is three paragraphs of fine print per
 * row restating what the row's own trigger column already showed, on a page
 * with no room left to say when the thing last ran.
 */
export function workflowChainId(w: Pick<Wf, "trigger_kind" | "enabled">): WorkflowChainId {
  if (w.enabled === false) return "draft";
  if (w.trigger_kind === "cron") return "scheduled";
  if (w.trigger_kind === "event" || w.trigger_kind === "webhook") return "reactive";
  return "on-demand";
}

/** The word, the sentence and the tone the chain kind reads as. */
export function workflowChainKind(w: Pick<Wf, "trigger_kind" | "enabled">): WorkflowChainKind {
  switch (workflowChainId(w)) {
    case "draft":
      return {
        label: "draft",
        detail:
          "Auto triggers are disarmed. You can still run it by hand, and past runs stay in the journal.",
        tone: "muted",
      };
    case "scheduled":
      return {
        label: "scheduled",
        detail: "A cron trigger starts this graph on its own.",
        tone: "warn",
      };
    case "reactive":
      return {
        label: "reactive",
        detail: "An incoming event or webhook wakes this graph.",
        tone: "good",
      };
    default:
      return {
        label: "on demand",
        detail: "Runs only when a user, an agent, or a schedule asks it to.",
        tone: "muted",
      };
  }
}

/** The filter buckets the list offers. */
export type WorkflowFilter = "all" | WorkflowChainId;

/**
 * The counts on the filter chips.
 *
 * The buckets are always the same four, so the chip row does not change under
 * the operator's cursor as workflows come and go; a bucket with no workflows
 * says "0".
 */
export function workflowCounts(
  rows: WorkflowRow[] | null | undefined,
): { id: WorkflowFilter; label: string; count: number }[] {
  const list = rows || [];
  const count = (id: WorkflowChainId) =>
    list.filter((w) => workflowChainId(w) === id).length;
  return [
    { id: "all", label: "All", count: list.length },
    { id: "draft", label: "draft", count: count("draft") },
    { id: "scheduled", label: "scheduled", count: count("scheduled") },
    { id: "reactive", label: "reactive", count: count("reactive") },
    { id: "on-demand", label: "on demand", count: count("on-demand") },
  ];
}

/** The rows of one bucket. */
export function filterWorkflows(
  rows: WorkflowRow[] | null | undefined,
  filter: WorkflowFilter,
): WorkflowRow[] {
  const list = rows || [];
  if (filter === "all") return list;
  return list.filter((w) => workflowChainId(w) === filter);
}
