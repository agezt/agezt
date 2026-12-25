// The form for one step of a workflow: its name, its settings, and what it did the last
// time. Which fields a step has comes from `lib/workflowcanvas.ts`.
import * as React from "react";
import { Play, Trash2 } from "lucide-react";
import { cn } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Switch,
} from "@/components/ui/v2/controls";
import { Field } from "@/components/ui/v2/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/v2/select";
import {
  workflowFieldSpecs,
  workflowReliabilitySpecs,
  type WorkflowFieldSpec,
} from "@/lib/workflowcanvas";
import type { WfRunNodeEvent, WfSettings } from "@/lib/workflows";
import { workflowNodeMeta, WORKFLOW_TONE_COLOR } from "@/components/v2/automate/workflow-nodes";

/**
 * The node's data, as the panel reads it.
 *
 * It is a type alias and not an interface on purpose: React Flow's `Node`
 * constrains its data to `Record<string, unknown>`, and only a type alias
 * gets the implicit index signature that satisfies it.
 */
export type WorkflowNodeData = {
  /** The node TYPE — "trigger", "http", "approval"… */
  wfType: string;
  /** The operator's own name for the node. */
  label: string;
  /** The node's configuration. */
  config: Record<string, unknown>;
  /** The node's reliability settings. */
  settings?: WfSettings;
  /** The live status of the node in the running arc. */
  status?: string;
};

/** The node the panel edits. */
export interface WorkflowPanelNode {
  id: string;
  data: WorkflowNodeData;
}

const INPUT_CLASS =
  "w-full rounded-control border border-line-control bg-surface-raised px-row-gap py-field-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";

const MONO_INPUT_CLASS = `${INPUT_CLASS} font-mono text-xs`;

/**
 * The node configuration panel.
 *
 * It edits the selected node's label, its type-specific configuration and its
 * reliability settings, and it shows the node's LAST RUN data (input, output,
 * attempts) when a run touched it.
 */
export function WorkflowNodePanel({
  node,
  runInfo,
  onApply,
  onTest,
  onDelete,
  onError,
}: {
  node: WorkflowPanelNode;
  runInfo?: WfRunNodeEvent;
  onApply: (label: string, config: Record<string, unknown>, settings: WfSettings) => void;
  /** Run JUST this node with mock upstream data; resolves when the probe returns. */
  onTest?: (data: Record<string, unknown>) => Promise<void>;
  onDelete: () => void;
  onError: (msg: string) => void;
}) {
  const [testData, setTestData] = React.useState("");
  const [testing, setTesting] = React.useState(false);
  const specs = workflowFieldSpecs(node.data.wfType);
  const relSpecs = workflowReliabilitySpecs(node.data.wfType);

  /** The form's current state: every spec's key, as the operator typed it. */
  const seed = React.useCallback(() => {
    const out: Record<string, string> = {};
    for (const f of specs) {
      const v = node.data.config[f.key];
      out[f.key] = f.kind === "json" ? (v ? JSON.stringify(v) : "") : v == null ? "" : String(v);
    }
    const s = node.data.settings || {};
    for (const f of relSpecs) {
      const v = s[f.key as keyof WfSettings];
      out[f.key] = v ? String(v) : "";
    }
    return out;
  }, [node.data.config, node.data.settings, relSpecs, specs]);

  const [label, setLabel] = React.useState(node.data.label);
  const [vals, setVals] = React.useState<Record<string, string>>(seed);

  // Re-seed when another node is selected.
  React.useEffect(() => {
    setLabel(node.data.label);
    setVals(seed());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id]);

  /** Whether the field belongs to the chosen way to start. */
  const asked = (f: WorkflowFieldSpec) => !f.startsBy || f.startsBy === vals.kind;

  function apply() {
    const config: Record<string, unknown> = {};
    for (const f of specs) {
      const raw = (vals[f.key] || "").trim();
      if (raw === "") continue;
      if (f.kind === "number") {
        const n = Number(raw);
        if (!Number.isFinite(n)) {
          // Nobody can correct a field that is not shown.
          if (!asked(f)) continue;
          onError(`${f.label}: not a number`);
          return;
        }
        config[f.key] = n;
      } else if (f.kind === "json") {
        try {
          config[f.key] = JSON.parse(raw);
        } catch {
          onError(`${f.label}: invalid JSON`);
          return;
        }
      } else if (f.kind === "bool") {
        if (raw === "true") config[f.key] = true; // false stays omitted (no zero-noise)
      } else {
        config[f.key] = raw;
      }
    }
    const settings: WfSettings = {};
    for (const f of relSpecs) {
      const raw = (vals[f.key] || "").trim();
      if (raw === "") continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        onError(`${f.label}: not a number`);
        return;
      }
      settings[f.key as keyof WfSettings] = n;
    }
    onApply(label.trim(), config, settings);
  }

  const meta = workflowNodeMeta(node.data.wfType);
  const Icon = meta.icon;

  return (
    <div className="flex max-h-[50vh] w-full shrink-0 flex-col gap-inline overflow-y-auto border-t border-line-default bg-surface-raised p-block md:max-h-none md:w-80 md:border-l md:border-t-0">
      <div className="flex items-center justify-between gap-row-gap">
        <span className="flex items-center gap-field-gap text-base font-semibold text-ink-primary">
          <Icon className="size-4" style={{ color: WORKFLOW_TONE_COLOR[meta.tone] }} />
          {meta.label}
        </span>
        <span className="font-mono text-xs text-ink-muted">{node.id}</span>
      </div>

      <Field id={`wf-node-label-${node.id}`} label="Name">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className={INPUT_CLASS}
        />
      </Field>

      {specs.filter(asked).map((f) => (
        <NodeField
          key={f.key}
          nodeId={node.id}
          spec={f}
          value={vals[f.key] || ""}
          onChange={(value) => setVals((s) => ({ ...s, [f.key]: value }))}
        />
      ))}

      {relSpecs.length > 0 && (
        <>
          <h3 className="pt-field-gap text-sm font-semibold text-ink-primary">When it fails</h3>
          {relSpecs.map((f) => (
            <NodeField
              key={f.key}
              nodeId={node.id}
              spec={f}
              value={vals[f.key] || ""}
              onChange={(value) => setVals((s) => ({ ...s, [f.key]: value }))}
            />
          ))}
        </>
      )}

      <div className="flex items-center justify-between gap-row-gap">
        {node.data.wfType !== "trigger" ? (
          <Button size="sm" variant="ghost" aria-label="Delete node" onClick={onDelete}>
            <Trash2 className="size-4" />
            Delete
          </Button>
        ) : (
          <span className="text-xs text-ink-muted">Every workflow has this step.</span>
        )}
        <Button size="sm" variant="primary" onClick={apply} aria-label="Apply node config">
          Apply
        </Button>
      </div>

      {onTest && node.data.wfType !== "trigger" && (
        <>
          <h3 className="border-t border-line-subtle pt-inline text-sm font-semibold text-ink-primary">Try this step alone</h3>
          <Field
            id={`wf-node-test-${node.id}`}
            label="What the steps before it gave (JSON, optional)"
            description="The ID of each step, with what it gave back."
          >
            <textarea
              value={testData}
              onChange={(e) => setTestData(e.target.value)}
              rows={3}
              placeholder={'{"trigger":{"payload":{"x":1}},"fetch":{"output":{"status":200}}}'}
              aria-label="Test data"
              className={cn(MONO_INPUT_CLASS, "resize-y")}
            />
          </Field>
          <Button
            size="sm"
            disabled={testing}
            aria-label="Test node"
            onClick={async () => {
              let data: Record<string, unknown> = {};
              const raw = testData.trim();
              if (raw !== "") {
                try {
                  data = JSON.parse(raw);
                } catch {
                  onError("The data for the test is not valid JSON");
                  return;
                }
              }
              setTesting(true);
              try {
                await onTest(data);
              } finally {
                setTesting(false);
              }
            }}
          >
            <Play className={cn("size-4", testing && "animate-pulse")} />
            {testing ? "Trying…" : "Try it"}
          </Button>
        </>
      )}

      {runInfo && (
        <div
          className="space-y-field-gap rounded-xl bg-surface-sunken p-inline"
          aria-label="Last run data"
        >
          <div className="flex items-center gap-field-gap">
            <span className="text-sm font-semibold text-ink-primary">Last run</span>
            <Badge tone={runInfo.ok !== false || runInfo.handled ? "good" : "bad"}>
              {runInfo.ok !== false ? "Worked" : runInfo.handled ? "Failed, and handled" : "Failed"}
            </Badge>
            {runInfo.port && <span className="text-xs text-ink-muted">Went on to “{runInfo.port}”</span>}
            {(runInfo.attempts ?? 1) > 1 && (
              <span className="text-xs text-status-warn">{runInfo.attempts} tries</span>
            )}
          </div>
          {(runInfo.input || runInfo.output) && (
            <Accordion type="single" collapsible>
              <AccordionItem value="run-io">
                <AccordionTrigger>
                  What went in and out
                </AccordionTrigger>
                <AccordionContent>
                  {runInfo.input && (
                    <div>
                      <div className="text-xs text-ink-muted">In</div>
                      <pre className="max-h-24 overflow-auto rounded-control bg-surface-raised p-field-gap text-xs whitespace-pre-wrap text-ink-primary">
                        {runInfo.input}
                      </pre>
                    </div>
                  )}
                  {runInfo.output && (
                    <div>
                      <div className="text-xs text-ink-muted">
                        Out{runInfo.output_truncated ? ", only the beginning" : ""}
                      </div>
                      <pre className="max-h-32 overflow-auto rounded-control bg-surface-raised p-field-gap text-xs whitespace-pre-wrap text-ink-primary">
                        {runInfo.output}
                      </pre>
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          )}
          {runInfo.error && <div className="text-xs text-status-bad">{runInfo.error}</div>}
        </div>
      )}
    </div>
  );
}

/** One setting. What kind of control it gets comes from its description; an unset choice
 *  shows the daemon's own default and is not saved. */
function NodeField({
  nodeId,
  spec,
  value,
  onChange,
}: {
  nodeId: string;
  spec: WorkflowFieldSpec;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `wf-node-${nodeId}-${spec.key}`;

  if (spec.kind === "bool") {
    return (
      <Field id={id} label={spec.label} description={spec.hint}>
        <Switch checked={value === "true"} onCheckedChange={(checked) => onChange(checked ? "true" : "false")} />
      </Field>
    );
  }

  if (spec.kind === "select" && spec.options?.length) {
    // An unset choice shows the FIRST option — the daemon's own default for
    // that key — and stays out of the saved config until the operator picks
    // another one.
    const selected = value || spec.options[0];
    return (
      <Field id={id} label={spec.label} description={spec.hint}>
        <Select value={selected} onValueChange={onChange}>
          {/* The id is on the TRIGGER, not on the Select root: Radix's root
              renders no element of its own, so an id given to it would go
              nowhere and the label would have nothing to point at. */}
          <SelectTrigger id={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {spec.options.map((option) => (
              <SelectItem key={option} value={option}>
                {spec.words?.[option] ?? option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    );
  }

  if (spec.kind === "textarea" || spec.kind === "json") {
    return (
      <Field id={id} label={spec.label} description={spec.hint}>
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={spec.kind === "textarea" ? 4 : 2}
          placeholder={spec.placeholder}
          className={cn(MONO_INPUT_CLASS, "resize-y")}
        />
      </Field>
    );
  }

  return (
    <Field id={id} label={spec.label} description={spec.hint}>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={spec.placeholder}
        className={INPUT_CLASS}
      />
    </Field>
  );
}
