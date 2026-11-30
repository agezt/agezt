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
}

/**
 * The per-node-type configuration fields.
 *
 * The order is the order the panel shows them in, and the labels carry the
 * sentence the operator needs (the webhook secret says where the caller
 * posts; the code node says where the input arrives).
 */
const WORKFLOW_FIELD_SPECS: Record<string, WorkflowFieldSpec[]> = {
  trigger: [
    { key: "kind", label: "Kind", kind: "select", options: ["manual", "cron", "event", "webhook"] },
    { key: "interval_sec", label: "Interval seconds (cron)", kind: "number", placeholder: "e.g. 300" },
    { key: "daily_at", label: "Daily at HH:MM (cron)", kind: "text", placeholder: "09:00" },
    {
      key: "subject",
      label: "Subject glob (event)",
      kind: "text",
      placeholder: "task.failed | board.dm.* | memory.>",
    },
    {
      key: "secret",
      label: "Secret (webhook, ≥12 chars) — callers POST /hooks/<name> with X-Agezt-Secret",
      kind: "text",
      placeholder: "long-random-string",
    },
    {
      key: "reply",
      label: "Reply mode (webhook) — the caller waits and receives the run's outputs",
      kind: "bool",
    },
  ],
  tool: [
    {
      key: "tool",
      label: "Tool name",
      kind: "text",
      placeholder: "shell, memory, forge_x, mcp_x_y…",
    },
    {
      key: "args",
      label: "Args (JSON, templated)",
      kind: "json",
      placeholder: '{"command":"echo {{trigger.payload.x}}"}',
    },
  ],
  llm: [
    {
      key: "prompt",
      label: "Prompt (templated)",
      kind: "textarea",
      placeholder: "Summarize: {{fetch.output}}",
    },
    { key: "system", label: "System (optional)", kind: "textarea" },
    { key: "model", label: "Model (blank = default)", kind: "text" },
  ],
  condition: [
    {
      key: "left",
      label: "Left (templated)",
      kind: "text",
      placeholder: "{{check.output.score}}",
    },
    {
      key: "op",
      label: "Op",
      kind: "select",
      options: ["equals", "not_equals", "contains", "not_empty", "empty", "gt", "lt"],
    },
    { key: "right", label: "Right (templated)", kind: "text" },
  ],
  transform: [
    { key: "template", label: "Template", kind: "textarea", placeholder: "got: {{fetch.output}}" },
  ],
  delay: [{ key: "seconds", label: "Seconds (≤600)", kind: "number" }],
  http: [
    { key: "method", label: "Method", kind: "select", options: ["GET", "POST"] },
    {
      key: "url",
      label: "URL (templated)",
      kind: "text",
      placeholder: "https://api.example.com/{{trigger.payload.path}}",
    },
    { key: "headers", label: "Headers (JSON)", kind: "json", placeholder: '{"Accept":"application/json"}' },
    { key: "body", label: "Body (templated)", kind: "textarea" },
  ],
  code: [
    { key: "language", label: "Language", kind: "select", options: ["python", "node", "deno"] },
    {
      key: "code",
      label: "Code (input arrives in ./stdin.txt; print the result)",
      kind: "textarea",
    },
    {
      key: "input",
      label: "Input (templated JSON)",
      kind: "text",
      placeholder: '{"n": {{trigger.payload.n}}}',
    },
  ],
  map: [
    { key: "items", label: "Items path", kind: "text", placeholder: "{{fetch.output.items}}" },
    {
      key: "template",
      label: "Per-item template ({{item}}, {{index}})",
      kind: "textarea",
    },
  ],
  filter: [
    { key: "items", label: "Items path", kind: "text", placeholder: "{{fetch.output.items}}" },
    {
      key: "left",
      label: "Left ({{item}} usable)",
      kind: "text",
      placeholder: "{{item.score}}",
    },
    {
      key: "op",
      label: "Op",
      kind: "select",
      options: ["equals", "not_equals", "contains", "not_empty", "empty", "gt", "lt"],
    },
    { key: "right", label: "Right (templated)", kind: "text" },
  ],
  switch: [
    {
      key: "value",
      label: "Value (templated)",
      kind: "text",
      placeholder: "{{trigger.payload.team}}",
    },
    {
      key: "cases",
      label: 'Cases (JSON: [{"equals":"x","port":"p"}])',
      kind: "json",
    },
  ],
  merge: [{ key: "mode", label: "Mode", kind: "select", options: ["any", "all"] }],
  approval: [
    {
      key: "description",
      label: "What the operator reads (templated)",
      kind: "textarea",
    },
    { key: "capability", label: "Capability label (optional)", kind: "text" },
  ],
  subworkflow: [
    { key: "workflow", label: "Workflow name", kind: "text" },
    {
      key: "payload",
      label: "Payload (templated)",
      kind: "text",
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
      label: "Timeout seconds per attempt (0 = none)",
      kind: "number",
      placeholder: "30",
    },
  ];
  if (WORKFLOW_FAILABLE.has(type)) {
    out.push(
      { key: "retries", label: "Retries on failure (0..5)", kind: "number", placeholder: "2" },
      {
        key: "retry_delay_sec",
        label: "Delay between attempts seconds (0..60)",
        kind: "number",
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
export function workflowDraft(name: string, template?: WfTemplate): Wf {
  if (template) {
    return { ...template.workflow, name, id: undefined, enabled: undefined };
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
