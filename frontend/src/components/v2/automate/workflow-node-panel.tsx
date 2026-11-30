// V2 workflow node panel — the configuration form for one node.
//
// WHY THIS EXISTS
//
// The node panel was a column of hand-written `<label>` + `<input>` pairs with
// a hand-rolled `role="group"` + `aria-pressed` button row for the fields
// that have a fixed set of choices. The label was not wired to the control
// (there was no `id`, no `htmlFor`), a choice field was a row of pressed
// buttons rather than a real listbox or radiogroup, and the last-run card
// opened a hand-rolled disclosure.
//
// So the panel moves to the V2 primitives:
//
//   - every field is a `Field` — the label is a Radix Label wired to the
//     control's id, and the description and the error ride `aria-describedby`;
//   - a field with a fixed set of choices is a Radix Select (a real listbox,
//     with typeahead and the roving focus) or a Radix Switch (a boolean);
//   - the last-run card opens a Radix Accordion;
//   - the numbers are still parsed and refused the same way.
//
// WHAT DID NOT CHANGE
//
// The daemon's contract. Every key, every label, every placeholder and every
// refusal ("not a number", "invalid JSON") is the one the legacy panel had —
// the specs come from `lib/workflowcanvas.ts`, which is the same table the
// legacy panel read.
//
// ONE IMPLEMENTATION, TWO SURFACES
//
// The legacy console's canvas renders THIS panel, and the V2 canvas will too,
// so there is one implementation of the node form, not two that could drift.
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
  "w-full rounded-control border border-line-control bg-surface-sunken px-row-gap py-field-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";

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

  function apply() {
    const config: Record<string, unknown> = {};
    for (const f of specs) {
      const raw = (vals[f.key] || "").trim();
      if (raw === "") continue;
      if (f.kind === "number") {
        const n = Number(raw);
        if (!Number.isFinite(n)) {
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
    <div className="flex w-80 shrink-0 flex-col gap-field-gap overflow-y-auto border-l border-line-default bg-surface-raised p-block">
      <div className="flex items-center justify-between gap-row-gap">
        <span className="flex items-center gap-field-gap text-xs font-semibold text-ink-primary">
          <Icon className="size-3.5" style={{ color: WORKFLOW_TONE_COLOR[meta.tone] }} />
          {meta.label}
        </span>
        <span className="font-mono text-xs text-ink-muted">{node.id}</span>
      </div>

      <Field id={`wf-node-label-${node.id}`} label="Label">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          aria-label="Node label"
          className={INPUT_CLASS}
        />
      </Field>

      {specs.map((f) => (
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
          <div className="text-xs font-semibold text-ink-muted uppercase">Reliability</div>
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
            <Trash2 />
            Delete
          </Button>
        ) : (
          <span className="text-xs text-ink-muted">the trigger is permanent</span>
        )}
        <Button size="sm" variant="primary" onClick={apply} aria-label="Apply node config">
          Apply
        </Button>
      </div>

      {onTest && node.data.wfType !== "trigger" && (
        <>
          <div className="text-xs font-semibold text-ink-muted uppercase">Test this node</div>
          <Field
            id={`wf-node-test-${node.id}`}
            label="Upstream data (JSON, optional) — node ids → their outputs"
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
            variant="ghost"
            disabled={testing}
            aria-label="Test node"
            onClick={async () => {
              let data: Record<string, unknown> = {};
              const raw = testData.trim();
              if (raw !== "") {
                try {
                  data = JSON.parse(raw);
                } catch {
                  onError("test data: invalid JSON");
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
            <Play className={cn(testing && "animate-pulse")} />
            {testing ? "Testing…" : "Test node"}
          </Button>
        </>
      )}

      {runInfo && (
        <div
          className="mt-field-gap space-y-field-gap rounded-control border border-line-default bg-surface-sunken p-block"
          aria-label="Last run data"
        >
          <div className="flex items-center gap-field-gap">
            <span className="text-xs font-semibold text-ink-muted uppercase">Last run</span>
            <Badge tone={runInfo.ok !== false || runInfo.handled ? "good" : "bad"}>
              {runInfo.ok !== false ? "ok" : runInfo.handled ? "rescued" : "failed"}
            </Badge>
            {runInfo.port && <span className="font-mono text-xs text-ink-muted">port {runInfo.port}</span>}
            {(runInfo.attempts ?? 1) > 1 && (
              <span className="text-xs text-status-warn">{runInfo.attempts} attempts</span>
            )}
          </div>
          {(runInfo.input || runInfo.output) && (
            <Accordion type="single" collapsible>
              <AccordionItem value="run-io">
                <AccordionTrigger>
                  <span className="text-xs text-ink-muted">run input / output</span>
                </AccordionTrigger>
                <AccordionContent>
                  {runInfo.input && (
                    <div>
                      <div className="text-xs text-ink-muted">input</div>
                      <pre className="max-h-24 overflow-auto rounded-control bg-surface-raised p-field-gap text-xs whitespace-pre-wrap text-ink-primary">
                        {runInfo.input}
                      </pre>
                    </div>
                  )}
                  {runInfo.output && (
                    <div>
                      <div className="text-xs text-ink-muted">
                        output{runInfo.output_truncated ? " (truncated)" : ""}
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

/**
 * One field of the node's configuration.
 *
 * The SPEC decides the control: a choice is a listbox, a boolean is a switch,
 * a long value is a textarea, and everything else is an input. The spec does
 * not decide the VALUE — the daemon's contract does, and the panel refuses
 * exactly what the legacy panel refused.
 */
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
      <Field id={id} label={spec.label}>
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
      <Field id={id} label={spec.label}>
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
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    );
  }

  if (spec.kind === "textarea" || spec.kind === "json") {
    return (
      <Field id={id} label={spec.label}>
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
    <Field id={id} label={spec.label}>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={spec.placeholder}
        className={INPUT_CLASS}
      />
    </Field>
  );
}
