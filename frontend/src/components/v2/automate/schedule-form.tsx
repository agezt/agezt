// The form for a schedule, new or existing: what is done, who does it and when.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Field, Form } from "@/components/ui/v2/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/v2/select";
import { CHOICE } from "@/components/v2/automate/parts";
import { scheduleRhythm } from "@/components/v2/automate/rhythm";
import {
  FALLBACK_SYSTEM_TASK_INFO,
  FALLBACK_SYSTEM_TASKS,
  SYSTEM_TASK_QUICK_PRESETS,
  agentLabel,
  intervalParts,
  minutesToTime,
  scheduleAgentDisabled,
  scheduleAgentStateLabel,
  scheduleInitialMode,
  schedulePayloadContract,
  scheduleSelectedAgentIssue,
  scheduleSystemTaskLabel,
  scheduleSystemTaskPresetLabel,
  scheduleToolAgentIssue,
  scheduleWorkflowLabel,
  timeToMinutes,
  unixToLocalInput,
  type ScheduleAgent,
  type ScheduleMode,
  type ScheduleSystemTaskInfo,
  type ScheduleTarget,
  type ScheduleTool,
  type ScheduleWorkflow,
} from "@/lib/schedules";

/**
 * The "nothing is selected" value.
 *
 * Radix Select refuses an empty item value, so the empty choice is a
 * sentinel the form maps back to "" — an unbound agent, an unchosen
 * workflow, an unchosen tool.
 */
const NONE = "__none__";

/** The four things a schedule can run. */
const TARGETS: { value: ScheduleTarget; label: string; detail: string}[] = [
  { value: "agent", label: "Agent task", detail: "An agent does it" },
  { value: "workflow", label: "Workflow", detail: "Run its steps" },
  { value: "system_task", label: "Upkeep", detail: "Keeps the daemon tidy" },
  { value: "tool", label: "Tool", detail: "Use one tool directly" },
];

/** The cadence kinds, as the operator reads them. */
const MODES: { value: ScheduleMode; label: string }[] = [
  { value: "interval", label: "Every" },
  { value: "continuous", label: "Again after" },
  { value: "window", label: "Between hours" },
  { value: "daily", label: "Every day at" },
  { value: "once", label: "Once" },
];

export interface ScheduleFormProps {
  /** Called after the daemon accepted the schedule. */
  onCreated: () => void;
  /** Called with the message the operator needs to see. */
  onError: (msg: string) => void;
  /** When set, the form edits this schedule instead of creating a new one. */
  editId?: string;
  initialIntent?: string;
  initialModel?: string;
  initialAgent?: string;
  initialTarget?: ScheduleTarget;
  initialWorkflow?: string;
  initialPayload?: string;
  initialSystemTask?: string;
  initialTool?: string;
  initialMode?: string;
  initialIntervalSec?: number;
  initialAtMinutes?: number;
  initialEndMinutes?: number;
  initialDays?: number;
  initialTz?: string;
  initialOnceAtUnix?: number;
  agents?: ScheduleAgent[];
  workflows?: ScheduleWorkflow[];
  tools?: ScheduleTool[];
  systemTasks?: string[];
  systemTaskInfo?: ScheduleSystemTaskInfo[];
}

/**
 * A Radix Select that takes the Field's wiring.
 *
 * The `Field` contract hands its child an `id`, an `aria-describedby`, an
 * `aria-invalid` and an `aria-required` — but a Radix Select's CONTROL is
 * its trigger, not its root, and the root swallows unknown props. So the
 * field's child is this: it receives the wiring and puts it where the
 * browser and the screen reader will find it, on the trigger.
 */
function FieldSelect({
  value,
  onValueChange,
  placeholder,
  children,
  id,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  "aria-required": required,
}: {
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  children: React.ReactNode;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}

/** The form in a dialog. The page that opens it owns whether it is open. */
export function ScheduleFormDialog({
  open,
  onOpenChange,
  title,
  description,
  onCancel,
  ...form
}: ScheduleFormProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  onCancel?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </div>
        </DialogHeader>
        <ScheduleForm {...form} onCancel={onCancel} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * The form itself.
 *
 * It owns every field, the cadence it will post, and the validation that
 * decides whether the schedule may be saved. The submit button lives in the
 * dialog's footer, so the form element wraps both the body and the footer.
 */
export function ScheduleForm({
  onCreated,
  onError,
  onCancel,
  editId,
  initialIntent,
  initialModel,
  initialAgent,
  initialTarget,
  initialWorkflow,
  initialPayload,
  initialSystemTask,
  initialTool,
  initialMode,
  initialIntervalSec,
  initialAtMinutes,
  initialEndMinutes,
  initialDays,
  initialTz,
  initialOnceAtUnix,
  agents = [],
  workflows = [],
  tools = [],
  systemTasks = FALLBACK_SYSTEM_TASKS,
  systemTaskInfo = FALLBACK_SYSTEM_TASK_INFO,
}: ScheduleFormProps & { onCancel?: () => void }) {
  const uid = React.useId();
  const editing = !!editId;
  const [intent, setIntent] = React.useState(initialIntent ?? "");
  const [modelRef, setModelRef] = React.useState(initialModel ?? "");
  const [target, setTarget] = React.useState<ScheduleTarget>(initialTarget ?? "agent");
  const [agentRef, setAgentRef] = React.useState(initialAgent ?? "");
  const [workflowRef, setWorkflowRef] = React.useState(initialWorkflow ?? "");
  const [payloadText, setPayloadText] = React.useState(initialPayload ?? "");
  const [systemTask, setSystemTask] = React.useState(initialSystemTask || systemTasks[0] || "catalog_sync");
  const [toolRef, setToolRef] = React.useState(initialTool ?? "");
  const initialInterval = intervalParts(initialIntervalSec);
  const [mode, setMode] = React.useState<ScheduleMode>(scheduleInitialMode(initialMode));
  const [everyN, setEveryN] = React.useState(initialInterval.amount);
  const [everyUnit, setEveryUnit] = React.useState<"minutes" | "hours">(initialInterval.unit);
  const [dailyAt, setDailyAt] = React.useState(minutesToTime(initialAtMinutes));
  const [windowStart, setWindowStart] = React.useState(minutesToTime(initialAtMinutes));
  const [windowEnd, setWindowEnd] = React.useState(minutesToTime(initialEndMinutes ?? 1020));
  const [windowDays] = React.useState(initialDays ?? 0);
  const [windowTz] = React.useState(initialTz ?? "");
  const [onceAt, setOnceAt] = React.useState(unixToLocalInput(initialOnceAtUnix));
  const [timingDirty, setTimingDirty] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const firstAgentSlug = agents.find((a) => !scheduleAgentDisabled(a))?.slug || "";
  const firstWorkflowName = workflows.find((w) => w.enabled !== false)?.name || "";
  const firstToolName = tools[0]?.name || "";
  const effectiveSystemTasks = systemTasks.length ? systemTasks : FALLBACK_SYSTEM_TASKS;
  const effectiveSystemTaskInfo = systemTaskInfo.length ? systemTaskInfo : FALLBACK_SYSTEM_TASK_INFO;
  const selectedSystemTaskInfo =
    effectiveSystemTaskInfo.find((task) => task.name === systemTask) ||
    FALLBACK_SYSTEM_TASK_INFO.find((task) => task.name === systemTask);

  // A new schedule pre-selects the first usable target, so the operator does
  // not have to pick one before the form means anything. An edit keeps what
  // the schedule already has.
  React.useEffect(() => {
    if (!editing && target === "agent" && !agentRef && firstAgentSlug) setAgentRef(firstAgentSlug);
  }, [agentRef, editing, firstAgentSlug, target]);
  React.useEffect(() => {
    if (!editing && target === "workflow" && !workflowRef && firstWorkflowName) setWorkflowRef(firstWorkflowName);
  }, [editing, firstWorkflowName, target, workflowRef]);
  React.useEffect(() => {
    if (!editing && target === "tool" && !toolRef && firstToolName) setToolRef(firstToolName);
  }, [editing, firstToolName, target, toolRef]);
  React.useEffect(() => {
    if (!editing && target === "system_task" && !effectiveSystemTasks.includes(systemTask)) {
      setSystemTask(effectiveSystemTasks[0] || "catalog_sync");
    }
  }, [editing, effectiveSystemTasks, systemTask, target]);
  // A system task knows its own recommended cadence; the form adopts it until
  // the operator touches the timing controls.
  React.useEffect(() => {
    if (editing || timingDirty || target !== "system_task" || mode !== "interval") return;
    const recommended = selectedSystemTaskInfo?.recommended_interval_sec || 0;
    if (recommended <= 0) return;
    const parts = intervalParts(recommended);
    setEveryN(parts.amount);
    setEveryUnit(parts.unit);
  }, [editing, mode, selectedSystemTaskInfo?.recommended_interval_sec, target, timingDirty]);

  const intervalSec = Math.max(1, Number(everyN) || 0) * (everyUnit === "hours" ? 3600 : 60);
  const windowStartMinutes = timeToMinutes(windowStart);
  const windowEndMinutes = timeToMinutes(windowEnd);
  const validTiming =
    (mode === "interval" && Number(everyN) > 0) ||
    (mode === "continuous" && Number(everyN) > 0) ||
    (mode === "window" &&
      Number(everyN) > 0 &&
      windowStartMinutes !== null &&
      windowEndMinutes !== null &&
      windowStartMinutes < windowEndMinutes) ||
    (mode === "daily" && /^\d{1,2}:\d{2}$/.test(dailyAt)) ||
    (mode === "once" && onceAt !== "");
  const valid =
    validTiming &&
    (target === "system_task" ||
      (target === "workflow" && workflowRef.trim() !== "") ||
      (target === "tool" && toolRef.trim() !== "") ||
      intent.trim() !== "");
  const showRunAsAgent = target === "workflow" || target === "tool";
  const taskLabel = target === "agent" ? "Agent task" : "Name";
  const taskHint = target === "agent" ? "The agent gets these words each time." : "Only a name for the list. It does not change what runs.";
  const selectedAgentIssue = scheduleSelectedAgentIssue(agentRef, agents);
  const selectedToolAgentIssue = target === "tool" ? scheduleToolAgentIssue(toolRef, agentRef, agents) : "";
  const payloadContract = schedulePayloadContract(target, payloadText);
  const payloadInvalid = payloadContract.includes("not valid");
  const formCadence = `It runs ${scheduleRhythm(
    {
      mode,
      interval_sec: intervalSec,
      at_minutes: (mode === "daily" ? timeToMinutes(dailyAt) : windowStartMinutes) ?? undefined,
      end_minutes: windowEndMinutes ?? undefined,
      days: mode === "window" ? windowDays : 0,
      tz: mode === "window" ? windowTz : "",
      next_run_unix: Math.floor(Date.parse(onceAt) / 1000) || undefined,
    },
    Date.now(),
  )}.`;

  /** The agents a schedule may be bound to, with the state they are in. */
  const agentOptions = agents.map((a) => ({
    value: a.slug,
    label: agentLabel(agents, a.slug),
    detail: scheduleAgentStateLabel(a).trim().replace(/[()]/g, "") || "ready for direct scheduling",
    disabled: scheduleAgentDisabled(a),
  }));

  async function create() {
    if (!valid) return;
    const agentIssue = scheduleSelectedAgentIssue(agentRef, agents);
    if ((target === "agent" || showRunAsAgent) && agentIssue) {
      onError(agentIssue);
      return;
    }
    const toolAgentIssue = target === "tool" ? scheduleToolAgentIssue(toolRef, agentRef, agents) : "";
    if (toolAgentIssue) {
      onError(toolAgentIssue);
      return;
    }
    setSubmitting(true);
    try {
      const args: Record<string, unknown> = {};
      if (intent.trim()) args.intent = intent.trim();
      if ((target === "agent" || target === "workflow") && modelRef.trim()) args.model = modelRef.trim();
      if (editing) args.id = editId;
      if (target === "system_task") {
        args.target = "system_task";
        args.system_task = systemTask;
        if (editing) args.agent = "";
        if (editing) args.model = "";
      } else if (target === "workflow") {
        args.target = "workflow";
        args.workflow = workflowRef.trim();
        if (agentRef.trim() || editing) args.agent = agentRef.trim();
        if (payloadText.trim()) {
          try {
            args.payload = JSON.parse(payloadText);
          } catch (e) {
            onError(`The input for the workflow is not valid JSON: ${(e as Error).message}`);
            return;
          }
        }
      } else if (target === "tool") {
        args.target = "tool";
        args.tool = toolRef.trim();
        if (agentRef.trim() || editing) args.agent = agentRef.trim();
        if (editing) args.model = "";
        if (payloadText.trim()) {
          try {
            args.payload = JSON.parse(payloadText);
          } catch (e) {
            onError(`The input for the tool is not valid JSON: ${(e as Error).message}`);
            return;
          }
        }
      } else if (agentRef.trim() || editing) {
        args.agent = agentRef.trim();
        if (editing) args.target = "";
      }
      // An edit only rewrites the cadence when the timing controls were
      // touched — saving a label must not silently reschedule the job.
      if (!editing || timingDirty) {
        if (mode === "interval") {
          args.interval_sec = intervalSec;
        } else if (mode === "continuous") {
          args.cooldown_sec = intervalSec;
        } else if (mode === "window") {
          if (windowStartMinutes === null || windowEndMinutes === null || windowStartMinutes >= windowEndMinutes) {
            onError("The time window must end after it starts");
            return;
          }
          args.interval_sec = intervalSec;
          args.window_start = windowStartMinutes;
          args.window_end = windowEndMinutes;
          args.days = windowDays;
          if (windowTz.trim()) args.tz = windowTz.trim();
        } else if (mode === "daily") {
          const [h, m] = dailyAt.split(":").map(Number);
          args.at_minutes = h * 60 + m;
          args.days = 0; // every day
        } else {
          const ms = Date.parse(onceAt);
          if (Number.isNaN(ms)) {
            onError("Choose a date and a time");
            return;
          }
          args.once_at_unix = Math.floor(ms / 1000);
        }
      }
      await postJSON(editing ? "/api/schedule/edit" : "/api/schedule/add", args);
      onCreated();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  function changeTarget(next: ScheduleTarget) {
    setTarget(next);
    if (next === "tool" || next === "system_task") setModelRef("");
    if (!editing && (next === "workflow" || next === "tool" || next === "system_task")) setAgentRef("");
    if (!editing && next === "agent" && !agentRef && firstAgentSlug) setAgentRef(firstAgentSlug);
    if (next === "workflow" && !workflowRef && firstWorkflowName) setWorkflowRef(firstWorkflowName);
    if (next === "tool" && !toolRef && firstToolName) setToolRef(firstToolName);
  }

  function applySystemTaskPreset(task: string, label: string) {
    const info =
      effectiveSystemTaskInfo.find((row) => row.name === task) ||
      FALLBACK_SYSTEM_TASK_INFO.find((row) => row.name === task);
    setTarget("system_task");
    setAgentRef("");
    setModelRef("");
    setSystemTask(task);
    setIntent(label);
    setMode("interval");
    const recommended = info?.recommended_interval_sec || 0;
    if (recommended > 0) {
      const parts = intervalParts(recommended);
      setEveryN(parts.amount);
      setEveryUnit(parts.unit);
    }
    setTimingDirty(true);
  }

  return (
    <Form
      onSubmit={() => void create()}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <DialogBody className="flex flex-col gap-block">
        {/* WHAT IT RUNS */}
        <div className="grid gap-field-gap">
          <span id={`${uid}-target-label`} className="text-xs font-medium text-ink-primary">
            What runs
          </span>
          <ToggleGroup
            type="single"
            value={target}
            onValueChange={(value) => value && changeTarget(value as ScheduleTarget)}
            aria-labelledby={`${uid}-target-label`}
          >
            {TARGETS.map((t) => (
              <ToggleGroupItem
                key={t.value}
                value={t.value}
                className="h-auto flex-1 basis-40 justify-start rounded-xl border-line-default px-inline py-row-gap data-[state=on]:border-ink-primary data-[state=on]:ring-1 data-[state=on]:ring-ink-primary"
              >
                <span className="grid gap-0.5 text-left">
                  <span className="font-medium text-ink-primary">{t.label}</span>
                  <span className="text-xs text-ink-muted">{t.detail}</span>
                </span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        {/* WHICH ONE */}
        {target === "agent" && (
          <Field
            id={`${uid}-agent`}
            label="Agent"
            description="Helpers that belong to another agent cannot be chosen."
            error={selectedAgentIssue || undefined}
          >
            <FieldSelect
              value={agentRef || NONE}
              onValueChange={(v) => setAgentRef(v === NONE ? "" : v)}
              placeholder="No agent in particular"
            >
              <SelectItem value={NONE}>No agent in particular</SelectItem>
              {agentOptions.map((a) => (
                <SelectItem key={a.value} value={a.value} disabled={a.disabled}>
                  {a.label}
                </SelectItem>
              ))}
              {initialAgent && !agents.some((a) => a.slug === initialAgent) && (
                <SelectItem value={initialAgent}>{initialAgent}</SelectItem>
              )}
            </FieldSelect>
          </Field>
        )}

        {target === "workflow" && (
          <Field
            id={`${uid}-workflow`}
            label="Workflow"
            description="Every step of it runs each time."
          >
            <FieldSelect
              value={workflowRef || NONE}
              onValueChange={(v) => setWorkflowRef(v === NONE ? "" : v)}
              placeholder="Choose a workflow"
            >
              <SelectItem value={NONE}>Choose a workflow</SelectItem>
              {workflows.map((w) => (
                <SelectItem key={w.name} value={w.name} disabled={w.enabled === false}>
                  {scheduleWorkflowLabel(workflows, w.name)}
                </SelectItem>
              ))}
              {initialWorkflow &&
                !workflows.some((w) => w.name === initialWorkflow || w.id === initialWorkflow) && (
                  <SelectItem value={initialWorkflow}>{initialWorkflow}</SelectItem>
                )}
            </FieldSelect>
          </Field>
        )}

        {target === "system_task" && (
          <div className="grid gap-field-gap">
            <Field
              id={`${uid}-system-task`}
              label="Upkeep task"
              description={selectedSystemTaskInfo?.description || "The daemon does this without an agent."}
            >
              <FieldSelect value={systemTask} onValueChange={setSystemTask} placeholder="Choose a task">
                {effectiveSystemTasks.map((task) => (
                  <SelectItem key={task} value={task}>
                    {scheduleSystemTaskLabel(effectiveSystemTaskInfo, task)}
                  </SelectItem>
                ))}
                {initialSystemTask && !effectiveSystemTasks.includes(initialSystemTask) && (
                  <SelectItem value={initialSystemTask}>{initialSystemTask}</SelectItem>
                )}
              </FieldSelect>
            </Field>
            <p className="text-xs leading-snug text-ink-muted">
              {selectedSystemTaskInfo?.uses_llm ? "It uses a model. " : "It uses no model, so it costs nothing. "}
              {selectedSystemTaskInfo?.effect}
            </p>
          </div>
        )}

        {target === "tool" && (
          <Field id={`${uid}-tool`} label="Tool" description="It is used directly, without an agent deciding.">
            <FieldSelect
              value={toolRef || NONE}
              onValueChange={(v) => setToolRef(v === NONE ? "" : v)}
              placeholder="Choose a tool"
            >
              <SelectItem value={NONE}>Choose a tool</SelectItem>
              {tools.map((t) => (
                <SelectItem key={t.name} value={t.name}>
                  {t.name}
                </SelectItem>
              ))}
              {initialTool && !tools.some((t) => t.name === initialTool) && (
                <SelectItem value={initialTool}>{initialTool}</SelectItem>
              )}
            </FieldSelect>
          </Field>
        )}

        {/* THE TASK (or the label) */}
        <Field id={`${uid}-intent`} label={taskLabel} description={taskHint}>
          <textarea
            value={intent}
            onChange={(e) => setIntent(e.target.value)}
            placeholder={
              target === "agent" ? "Read my mails and send me the three that matter" : "A name for it, if you want one"
            }
            rows={3}
            className="w-full resize-y rounded-control border border-line-control bg-surface-raised p-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
          />
        </Field>

        {!editing && target === "system_task" && (
          <div>
            <div className="mb-field-gap text-xs font-medium text-ink-primary">
              Ready-made upkeep
            </div>
            <div className="flex flex-wrap gap-field-gap">
              {SYSTEM_TASK_QUICK_PRESETS.filter((preset) => effectiveSystemTasks.includes(preset.task)).map(
                (preset) => (
                  <Button
                    key={preset.task}
                    size="sm"
                    
                    onClick={() => applySystemTaskPreset(preset.task, preset.label)}
                  >
                    {scheduleSystemTaskPresetLabel(preset.task, effectiveSystemTaskInfo).replace(" · ", ", ")}
                  </Button>
                ),
              )}
            </div>
          </div>
        )}

        {/* WHO IT RUNS AS */}
        {showRunAsAgent && (
          <div className={cn("grid gap-field-gap", target === "workflow" && "sm:grid-cols-2")}>
            <Field
              id={`${uid}-run-as`}
              label="In whose name"
              description="The rules and the budget of this agent apply. Without one, the daemon's own do."
              error={selectedAgentIssue || selectedToolAgentIssue || undefined}
            >
              <FieldSelect
                value={agentRef || NONE}
                onValueChange={(v) => setAgentRef(v === NONE ? "" : v)}
                placeholder="The daemon itself"
              >
                <SelectItem value={NONE}>The daemon itself</SelectItem>
                {agentOptions.map((a) => (
                  <SelectItem key={a.value} value={a.value} disabled={a.disabled}>
                    {a.label}
                  </SelectItem>
                ))}
              </FieldSelect>
            </Field>
            {target === "workflow" && (
              <Field id={`${uid}-model`} label="Model" description="Leave it empty to use the agent's own.">
                <input
                  value={modelRef}
                  onChange={(e) => setModelRef(e.target.value)}
                  placeholder="The agent's own"
                  className="h-control w-full rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
                />
              </Field>
            )}
          </div>
        )}

        {target === "agent" && (
          <Field id={`${uid}-model`} label="Model" description="Leave it empty to use the agent's own.">
            <input
              value={modelRef}
              onChange={(e) => setModelRef(e.target.value)}
              placeholder="The agent's own"
              className="h-control w-full rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>
        )}

        {/* THE TYPED PAYLOAD */}
        {(target === "workflow" || target === "tool") && (
          <Field
            id={`${uid}-payload`}
            label={target === "workflow" ? "Input for the workflow (JSON)" : "Input for the tool (JSON)"}
            description={payloadContract}
            error={payloadInvalid ? payloadContract : undefined}
          >
            <textarea
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              placeholder='{"force":true}'
              rows={3}
              className="w-full resize-y rounded-control border border-line-control bg-surface-raised p-row-gap font-mono text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>
        )}

        {/* WHEN */}
        <div className="grid gap-field-gap">
          <span id={`${uid}-mode-label`} className="text-xs font-medium text-ink-primary">
            When
          </span>
          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={(value) => {
              if (!value) return;
              setMode(value as ScheduleMode);
              setTimingDirty(true);
            }}
            aria-labelledby={`${uid}-mode-label`}
          >
            {MODES.map((m) => (
              <ToggleGroupItem key={m.value} value={m.value} className={CHOICE}>
                {m.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          {(mode === "interval" || mode === "continuous") && (
            <div className="flex flex-wrap items-end gap-field-gap">
              <Field
                id={`${uid}-amount`}
                label={mode === "continuous" ? "How long after" : "How often"}
              >
                <input
                  type="number"
                  min={1}
                  value={everyN}
                  onChange={(e) => {
                    setEveryN(e.target.value);
                    setTimingDirty(true);
                  }}
                  className="h-control w-24 rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                />
              </Field>
              <UnitPicker
                label="Unit"
                value={everyUnit}
                onChange={(unit) => {
                  setEveryUnit(unit);
                  setTimingDirty(true);
                }}
              />
              {mode === "continuous" && <span className="text-sm text-ink-muted">after it has finished</span>}
            </div>
          )}

          {mode === "window" && (
            <div className="flex flex-wrap items-end gap-field-gap">
              <Field id={`${uid}-window-amount`} label="How often">
                <input
                  type="number"
                  min={1}
                  value={everyN}
                  onChange={(e) => {
                    setEveryN(e.target.value);
                    setTimingDirty(true);
                  }}
                  className="h-control w-24 rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                />
              </Field>
              <UnitPicker
                label="Unit"
                value={everyUnit}
                onChange={(unit) => {
                  setEveryUnit(unit);
                  setTimingDirty(true);
                }}
              />
              <Field id={`${uid}-window-start`} label="From">
                <input
                  type="time"
                  value={windowStart}
                  onChange={(e) => {
                    setWindowStart(e.target.value);
                    setTimingDirty(true);
                  }}
                  className="h-control rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                />
              </Field>
              <Field id={`${uid}-window-end`} label="To">
                <input
                  type="time"
                  value={windowEnd}
                  onChange={(e) => {
                    setWindowEnd(e.target.value);
                    setTimingDirty(true);
                  }}
                  className="h-control rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                />
              </Field>
            </div>
          )}

          {mode === "daily" && (
            <Field id={`${uid}-daily`} label="Time">
              <input
                type="time"
                value={dailyAt}
                onChange={(e) => {
                  setDailyAt(e.target.value);
                  setTimingDirty(true);
                }}
                className="h-control rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </Field>
          )}

          {mode === "once" && (
            <Field id={`${uid}-once`} label="Date and time">
              <input
                type="datetime-local"
                value={onceAt}
                onChange={(e) => {
                  setOnceAt(e.target.value);
                  setTimingDirty(true);
                }}
                className="h-control rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </Field>
          )}
        </div>

        {/* What will be saved, in one line, once the fields say something. */}
        {validTiming && <p className="text-sm font-medium text-ink-primary">{formCadence}</p>}
        {editing && (
          <p className="text-xs text-ink-muted">
            When it runs changes only if you change it here.
          </p>
        )}
      </DialogBody>

      <DialogFooter>
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button variant="primary" size="sm" type="submit" disabled={!valid || submitting}>
          {submitting && <RefreshCw className="size-3.5 animate-spin" />}
          {editing ? "Save changes" : "Create schedule"}
        </Button>
      </DialogFooter>
    </Form>
  );
}

/**
 * The interval unit — minutes or hours.
 *
 * A radiogroup, because the operator picks ONE of two, and the two are
 * peers: it is not a list with a selection, and it is not a mode switch
 * with more than two positions.
 */
function UnitPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: "minutes" | "hours";
  onChange: (value: "minutes" | "hours") => void;
}) {
  const uid = React.useId();
  return (
    <div className="grid gap-field-gap">
      <span id={`${uid}-unit-label`} className="text-xs font-medium text-ink-primary">
        {label}
      </span>
      <ToggleGroup
        type="single"
        value={value}
        onValueChange={(v) => v && onChange(v as "minutes" | "hours")}
        aria-labelledby={`${uid}-unit-label`}
      >
        <ToggleGroupItem value="minutes" className={CHOICE}>minutes</ToggleGroupItem>
        <ToggleGroupItem value="hours" className={CHOICE}>hours</ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}

