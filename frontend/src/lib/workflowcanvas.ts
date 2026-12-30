// lib/workflowcanvas.ts — the canvas's shared vocabulary (V2-3c-6a).
//
// WHY THIS EXISTS
//
// The Workflows canvas was one page file with three different things in it:
// the GRAPH (the React Flow host, the node view, the palette), the PANELS
// (the node configuration form, the copilot, the run history, the create
// form) and the DERIVATIONS that describe a node — which fields it has, what
// its one-line summary is, which settings are allowed to fail.
//
// The panels move to the V2 layer in this slice, and the V2 layer may not
// import a feature (src/boundaries.test.ts, R2). So the derivations the
// panels need move **up** here — the same move V2-3c-5 made for the list.
//
// THE GRAPH MOVED (V2-3c-6b)
//
// `toFlow` and `fromFlow` are the React Flow helpers — they speak React
// Flow's shapes, so they live with the GRAPH now, in
// `components/v2/automate/workflow-graph.tsx`.
//
// The one piece of the graph that is NOT React Flow's stayed here:
// `workflowNodePorts` — the ports a node declares ("out", "error", the
// condition's "true"/"false", a switch's own cases). It is pure data, it is
// shared by the node card and the node form, and both of them live in the
// V2 layer.
//
// THE RULES ARE NOT RE-INTERPRETED
//
// Every field, every label, every placeholder and every refusal below is the
// one the legacy canvas had. A node's configuration is a contract with the
// daemon, and a form that "improves" the wording of a key would silently
// change what the daemon stores.
import type { Wf, WfRun, WfTemplate } from "@/lib/workflows";

/** The kind of control a node field is edited with. */
type WorkflowFieldKind = "text" | "textarea" | "number" | "select" | "json" | "bool";

/**
 * One field of a node's configuration.
 *
 * The spec is data, not markup: the panel renders it, the daemon never sees
 * it, and the same spec drives the legacy panel and the V2 one.
 */
export interface WorkflowFieldSpec {
  /** The key the value is stored under in the node's config. */
  key: string;
  /** The label the operator reads. */
  label: string;
  /** The control the field is edited with. */
  kind: WorkflowFieldKind;
  /** The choices, for a `select` field. */
  options?: string[];
  /** The hint inside the empty control. */
  placeholder?: string;
  /** What the label alone does not say. */
  hint?: string;
  /** How a choice is called, where the stored word is not plain. */
  words?: Record<string, string>;
  /** Only for a workflow that starts in this way (the trigger's `kind`). */
  startsBy?: string;
}

const OPS: Record<string, string> = {
  equals: "Is",
  not_equals: "Is not",
  contains: "Contains",
  not_empty: "Is not empty",
  empty: "Is empty",
  gt: "Is more than",
  lt: "Is less than",
};
const TEMPLATED = "{{step.output}} puts in what an earlier step gave.";

/**
 * The per-node-type configuration fields.
 *
 * The order is the order the panel shows them in.
 */
const WORKFLOW_FIELD_SPECS: Record<string, WorkflowFieldSpec[]> = {
  trigger: [
    {
      key: "kind",
      label: "What starts it",
      kind: "select",
      options: ["manual", "cron", "event", "webhook"],
      words: { manual: "Only when asked", cron: "The clock", event: "Something that happens", webhook: "A web call" },
    },
    { key: "interval_sec", label: "Every how many seconds", kind: "number", placeholder: "300", startsBy: "cron" },
    { key: "daily_at", label: "Or every day at", kind: "text", placeholder: "09:00", startsBy: "cron" },
    {
      key: "subject",
      label: "Which event",
      kind: "text",
      placeholder: "task.failed",
      hint: "The subject of the event. board.dm.* is any message, memory.> is everything about memory.",
      startsBy: "event",
    },
    {
      key: "secret",
      label: "Secret",
      kind: "text",
      placeholder: "At least 12 characters",
      hint: "The caller sends a POST to /hooks/<name> with this in the header X-Agezt-Secret.",
      startsBy: "webhook",
    },
    {
      key: "reply",
      label: "The caller waits for the result",
      kind: "bool",
      startsBy: "webhook",
    },
  ],
  tool: [
    {
      key: "tool",
      label: "Tool",
      kind: "text",
      placeholder: "shell",
    },
    {
      key: "args",
      label: "Input (JSON)",
      kind: "json",
      hint: TEMPLATED,
      placeholder: '{"command":"echo {{trigger.payload.x}}"}',
    },
  ],
  llm: [
    {
      key: "prompt",
      label: "What to ask",
      kind: "textarea",
      hint: TEMPLATED,
      placeholder: "Summarize: {{fetch.output}}",
    },
    { key: "system", label: "Standing instructions (optional)", kind: "textarea" },
    { key: "model", label: "Model", kind: "text", placeholder: "The usual one" },
  ],
  condition: [
    {
      key: "left",
      label: "This",
      kind: "text",
      hint: TEMPLATED,
      placeholder: "{{check.output.score}}",
    },
    {
      key: "op",
      label: "Compare",
      kind: "select",
      words: OPS,
      options: ["equals", "not_equals", "contains", "not_empty", "empty", "gt", "lt"],
    },
    { key: "right", label: "With this", kind: "text" },
  ],
  transform: [
    { key: "template", label: "Text", kind: "textarea", placeholder: "got: {{fetch.output}}", hint: TEMPLATED },
  ],
  delay: [{ key: "seconds", label: "Seconds, up to 600", kind: "number" }],
  http: [
    { key: "method", label: "Method", kind: "select", options: ["GET", "POST", "PUT", "PATCH", "DELETE"] },
    {
      key: "url",
      label: "Address",
      kind: "text",
      placeholder: "https://api.example.com/{{trigger.payload.path}}",
    },
    { key: "headers", label: "Headers (JSON)", kind: "json", placeholder: '{"Accept":"application/json"}' },
    { key: "body", label: "Body", kind: "textarea", hint: TEMPLATED },
  ],
  code: [
    { key: "language", label: "Language", kind: "select", options: ["python", "node", "deno"] },
    {
      key: "code",
      label: "Code",
      kind: "textarea",
      hint: "The input is in the file ./stdin.txt. What it prints is the result.",
    },
    {
      key: "input",
      label: "Input (JSON)",
      kind: "text",
      placeholder: '{"n": {{trigger.payload.n}}}',
    },
  ],
  map: [
    { key: "items", label: "List", kind: "text", placeholder: "{{fetch.output.items}}" },
    {
      key: "template",
      label: "Text for each",
      kind: "textarea",
      hint: "{{item}} is the entry, {{index}} its number.",
    },
  ],
  filter: [
    { key: "items", label: "List", kind: "text", placeholder: "{{fetch.output.items}}" },
    {
      key: "left",
      label: "This",
      kind: "text",
      hint: "{{item}} is the entry.",
      placeholder: "{{item.score}}",
    },
    {
      key: "op",
      label: "Compare",
      kind: "select",
      words: OPS,
      options: ["equals", "not_equals", "contains", "not_empty", "empty", "gt", "lt"],
    },
    { key: "right", label: "With this", kind: "text" },
  ],
  switch: [
    {
      key: "value",
      label: "Value",
      kind: "text",
      hint: TEMPLATED,
      placeholder: "{{trigger.payload.team}}",
    },
    {
      key: "cases",
      label: "Ways to go (JSON)",
      kind: "json",
      placeholder: '[{"equals":"x","port":"p"}]',
    },
  ],
  merge: [{ key: "mode", label: "Wait for", kind: "select", options: ["any", "all"], words: { any: "The first that arrives", all: "All of them" } }],
  approval: [
    {
      key: "description",
      label: "What you are asked",
      kind: "textarea",
      hint: TEMPLATED,
    },
    { key: "capability", label: "Capability (optional)", kind: "text" },
  ],
  subworkflow: [
    { key: "workflow", label: "Workflow", kind: "text" },
    {
      key: "payload",
      label: "Input (JSON)",
      kind: "text",
      hint: TEMPLATED,
      placeholder: '{"name":"{{trigger.payload.name}}"}',
    },
  ],
};

/** The fields a node type has. An unknown type has none. */
export function workflowFieldSpecs(type: string): WorkflowFieldSpec[] {
  return WORKFLOW_FIELD_SPECS[type] || [];
}

/**
 * The node types whose failure is transient by nature.
 *
 * They are the ones that get RETRIES: a tool call that timed out may succeed
 * next time, a request that was refused may be accepted later. Everything
 * else gets a timeout and nothing else — a retry on a bad graph is a retry on
 * a mistake.
 */
export const WORKFLOW_FAILABLE = new Set([
  "tool",
  "llm",
  "http",
  "code",
  "approval",
  "subworkflow",
]);

/**
 * The reliability settings the panel edits.
 *
 * A timeout for anything that does work, retries only where failure is
 * transient by nature.
 */
export function workflowReliabilitySpecs(type: string): WorkflowFieldSpec[] {
  if (type === "trigger") return [];
  const out: WorkflowFieldSpec[] = [
    {
      key: "timeout_sec",
      label: "Give up after (seconds)",
      kind: "number",
      hint: "For each try. 0 never gives up.",
      placeholder: "30",
    },
  ];
  if (WORKFLOW_FAILABLE.has(type)) {
    out.push(
      { key: "retries", label: "Extra tries", kind: "number", placeholder: "2", hint: "0 to 5." },
      {
        key: "retry_delay_sec",
        label: "Wait between tries (seconds)",
        kind: "number",
        hint: "0 to 60.",
        placeholder: "5",
      },
    );
  }
  return out;
}

/**
 * The one-line gist of a node's configuration.
 *
 * It is what the canvas card says under the label — "GET https://x", "cron
 * every 30s" — so the operator can read a graph without opening every node.
 */
export function workflowNodeSummary(type: string, config?: Record<string, unknown>): string {
  const c = config || {};
  const s = (k: string) => String(c[k] ?? "");
  switch (type) {
    case "trigger": {
      const kind = s("kind") || "manual";
      if (kind === "cron") {
        return c.interval_sec ? `cron every ${c.interval_sec}s` : `cron daily ${s("daily_at")}`;
      }
      if (kind === "event") return `event on ${s("subject")}`;
      if (kind === "webhook") return "webhook (POST /hooks/…)";
      return "manual";
    }
    case "tool":
      return s("tool");
    case "llm":
      return s("prompt");
    case "condition":
      return `${s("left")} ${s("op")} ${s("right")}`;
    case "transform":
      return s("template");
    case "delay":
      return `${s("seconds")}s`;
    case "http":
      return `${s("method")} ${s("url")}`;
    case "code":
      return s("language");
    case "map":
    case "filter":
      return s("items");
    case "switch":
      return s("value");
    case "merge":
      return s("mode") || "any";
    case "approval":
      return s("description");
    case "subworkflow":
      return s("workflow");
    default:
      return "";
  }
}

/**
 * A node's SOURCE ports, in display order.
 *
 * "out" stands for the kernel's default "" port; a failable node adds an
 * "error" branch; a condition and a switch declare their own.
 */
export function workflowNodePorts(type: string, config?: Record<string, unknown>): string[] {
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

/** A workflow that is not saved yet, and what its template says about it. */
export type WfDraft = Wf & { example?: string; fromTemplate?: boolean };

/**
 * The graph a NEW workflow starts with.
 *
 * A template's graph under a new name, UNSAVED — the operator reviews it on
 * the canvas and Save persists it. Without a template a workflow starts at
 * its trigger: one node, no edges.
 *
 * Both consoles build the new workflow here, so the two surfaces cannot
 * disagree about what "a new workflow" means.
 */
export function workflowDraft(name: string, template?: WfTemplate): WfDraft {
  if (template) {
    return { ...structuredClone(template.workflow), name, id: undefined, enabled: undefined, example: template.example, fromTemplate: true };
  }
  return {
    name,
    nodes: [{ id: "start", type: "trigger", x: 0, y: 0 }],
    edges: [],
  };
}

/**
 * Who invoked a run — in one short label.
 *
 * A run can come from an agent, a schedule, a webhook, a standing order or a
 * human; the journal keeps all of them and the operator needs to know which
 * one fired without reading the payload.
 */export function workflowRunSourceLabel(
  run: Pick<
    WfRun,
    "runner" | "source" | "agent" | "schedule_id" | "standing_id" | "trigger_subject"
  >,
): string {
  const runner = run.runner || run.source || "manual";
  if (runner === "agent" && run.agent) return `agent ${run.agent}`;
  if (runner === "schedule") return run.schedule_id ? `schedule ${run.schedule_id}` : "schedule";
  if (runner === "webhook") return run.trigger_subject || "webhook";
  if (runner === "standing") return run.standing_id ? `standing ${run.standing_id}` : "standing";
  if (run.source === "schedule") return run.schedule_id ? `schedule ${run.schedule_id}` : "schedule";
  return runner;
}

/**
 * Folds a past run's node events into the canvas status map.
 *
 * The same ok/handled rule the live SSE replay uses: a node that failed but
 * was HANDLED (routed down its error branch) is done, not failed.
 */
export function workflowRunStatus(run: WfRun): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ev of run.node_events || []) {
    out[ev.node] = ev.ok !== false || ev.handled === true ? "done" : "failed";
  }
  return out;
}

/**
 * What to offer as the input of a trial run: null when no step reads one, "" when a step
 * takes the input as a whole, and otherwise JSON with the fields the steps ask for.
 */
export function workflowInputDraft(configs: unknown[]): string | null {
  // Inspect template strings before JSON encoding escapes their field names.
  const values: string[] = [];
  JSON.stringify(configs, (_, value) => {
    if (typeof value === "string") values.push(value);
    return value;
  });
  const text = values.join("\n");
  const paths = [...text.matchAll(/\{\{\s*trigger\.payload((?:\.[^{}.\s]+)*)\s*\}\}/g)].map((m) => m[1].split(".").slice(1));
  if (paths.length === 0) return null;
  const root: Record<string, unknown> = Object.create(null);
  for (const path of paths) {
    let at = root;
    path.forEach((key, i) => {
      if (i === path.length - 1) at[key] ??= "";
      else {
        if (typeof at[key] !== "object") at[key] = Object.create(null);
        at = at[key] as Record<string, unknown>;
      }
    });
  }
  return Object.keys(root).length === 0 ? "" : JSON.stringify(root, null, 2);
}

/** What a workflow can be started with. */
export type WorkflowInput = string | unknown[] | Record<string, unknown>;

/** Reads the input of a trial run: JSON where it looks like it, text otherwise. */
export function parseWorkflowInput(text: string): { payload: WorkflowInput; error?: string } {
  const t = text.trim();
  if (t === "") return { payload: {} };
  if (!/^[[{"]/.test(t)) return { payload: t };
  try {
    return { payload: JSON.parse(t) };
  } catch (e) {
    return { payload: {}, error: `This is not valid JSON: ${(e as Error).message}. To send it as text, put it in double quotes as JSON does.` };
  }
}
