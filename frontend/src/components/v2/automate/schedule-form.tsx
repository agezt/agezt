// V2 schedule form — one form, written once, used by both surfaces.
//
// WHY THIS EXISTS
//
// The legacy Schedules view carried a 596-line form inside a 30-line
// hand-rolled modal: five custom "choice picker" groups (each one a div of
// buttons with its own `aria-pressed` bookkeeping), a hand-rolled unit
// picker, a hand-rolled "when" strip, and its own time conversions. It was
// a form that had to be MIGRATED, not a form that could be reused — and the
// V2 Schedules table (V2-3c-1) landed with no way to create or edit a
// schedule, because a form is not a field on a list.
//
// So the form moves here, onto the V2 primitives:
//
//   - the modal is a Radix Dialog (focus trap, Escape, scroll lock, focus
//     restore) instead of a div with `role="dialog"`;
//   - the pickers are a Radix Select (a real listbox, with typeahead) and a
//     Radix ToggleGroup (a real radiogroup) instead of styled button grids;
//   - every field is a `Field` (label + description + error wired with
//     `aria-describedby`, invalid marked with `aria-invalid`).
//
// ONE IMPLEMENTATION, TWO SURFACES
//
// The legacy console page and the V2 table both render THIS form. The
// legacy page is not deleted in this slice — the legacy console still has
// its own Schedules row — but its form section is this component, so the
// two surfaces cannot drift apart and there is no copy of the create/edit
// logic anywhere in the tree.
//
// The derivations the form needs (the intent hint, the payload contract,
// the cadence phrase, the time conversions) live in `lib/schedules.ts`, so
// a feature and a V2 surface can both reach them without importing each
// other (src/boundaries.test.ts, R2).
import * as React from "react";
import {
  Bot,
  CalendarClock,
  GitFork,
  Plus,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from "lucide-react";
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
import {
  FALLBACK_SYSTEM_TASK_INFO,
  FALLBACK_SYSTEM_TASKS,
  SYSTEM_TASK_QUICK_PRESETS,
  agentLabel,
  intervalParts,
  minutesToTime,
  scheduleAgentDisabled,
  scheduleAgentStateLabel,
  scheduleFormCadenceLabel,
  scheduleInitialMode,
  scheduleIntentFieldHint,
  schedulePayloadContract,
  scheduleSelectedAgentIssue,
  scheduleSystemTaskLabel,
  scheduleSystemTaskPresetLabel,
  scheduleToolAgentIssue,
  scheduleWorkflowLabel,
  systemTaskExecutionLabel,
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
const TARGETS: { value: ScheduleTarget; label: string; detail: string; icon: React.ReactNode }[] = [
  { value: "agent", label: "Agent task", detail: "Wake a roster identity", icon: <Bot className="size-3.5" /> },
  { value: "workflow", label: "Workflow", detail: "Trigger a saved graph", icon: <GitFork className="size-3.5" /> },
  { value: "system_task", label: "System task", detail: "Daemon cron job", icon: <ShieldCheck className="size-3.5" /> },
  { value: "tool", label: "Tool", detail: "Typed tool call", icon: <Wrench className="size-3.5" /> },
];

/** The cadence kinds, as the operator reads them. */
const MODES: { value: ScheduleMode; label: string }[] = [
  { value: "interval", label: "every…" },
  { value: "continuous", label: "cycle…" },
  { value: "window", label: "within window…" },
  { value: "daily", label: "daily at…" },
  { value: "once", label: "once at…" },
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

/**
 * The schedule form, as a dialog.
 *
 * The caller owns the open state, because the open state belongs to the
 * surface that owns the button that opens it: the V2 table's "New
 * schedule" action and the legacy page's own "New schedule" button.
 */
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
  const taskLabel = target === "agent" ? "Agent task" : "Schedule label";
  const taskHint = scheduleIntentFieldHint(target);
  const selectedAgentIssue = scheduleSelectedAgentIssue(agentRef, agents);
  const selectedToolAgentIssue = target === "tool" ? scheduleToolAgentIssue(toolRef, agentRef, agents) : "";
  const payloadContract = schedulePayloadContract(target, payloadText);
  const payloadInvalid = payloadContract.includes("invalid");
  const formCadence = scheduleFormCadenceLabel(mode, everyN, everyUnit, dailyAt, windowStart, windowEnd, onceAt);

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
            onError(`Invalid workflow payload JSON: ${(e as Error).message}`);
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
            onError(`Invalid tool payload JSON: ${(e as Error).message}`);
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
            onError("Invalid window time range");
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
            onError("Invalid date/time");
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
            Schedule target
          </span>
          <ToggleGroup
            type="single"
            value={target}
            onValueChange={(value) => value && changeTarget(value as ScheduleTarget)}
            aria-labelledby={`${uid}-target-label`}
          >
            {TARGETS.map((t) => (
              <ToggleGroupItem key={t.value} value={t.value}>
                {t.icon}
                <span className="grid gap-0.5 text-left">
                  <span className="font-medium text-ink-primary">{t.label}</span>
                  <span className="text-[11px] text-ink-muted">{t.detail}</span>
                </span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        {/* WHICH ONE */}
        {target === "agent" && (
          <Field
            id={`${uid}-agent`}
            label="Roster agent"
            description="The identity cron wakes. Managed sub-agents cannot be woken directly."
            error={selectedAgentIssue || undefined}
          >
            <FieldSelect
              value={agentRef || NONE}
              onValueChange={(v) => setAgentRef(v === NONE ? "" : v)}
              placeholder="No roster agent"
            >
              <SelectItem value={NONE}>No roster agent</SelectItem>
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
            description="The saved graph this schedule triggers."
          >
            <FieldSelect
              value={workflowRef || NONE}
              onValueChange={(v) => setWorkflowRef(v === NONE ? "" : v)}
              placeholder="Select workflow"
            >
              <SelectItem value={NONE}>Select workflow</SelectItem>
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
              label="System task"
              description={selectedSystemTaskInfo?.description || "A typed daemon cron job."}
            >
              <FieldSelect value={systemTask} onValueChange={setSystemTask} placeholder="Select system task">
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
              {systemTaskExecutionLabel(selectedSystemTaskInfo)}
              {selectedSystemTaskInfo?.effect ? ` - ${selectedSystemTaskInfo.effect}` : ""}
            </p>
          </div>
        )}

        {target === "tool" && (
          <Field id={`${uid}-tool`} label="Tool" description="The typed tool call this schedule makes.">
            <FieldSelect
              value={toolRef || NONE}
              onValueChange={(v) => setToolRef(v === NONE ? "" : v)}
              placeholder="Select tool"
            >
              <SelectItem value={NONE}>Select tool</SelectItem>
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
              target === "agent" ? "Task to hand to the selected agent when this fires..." : "Optional schedule label..."
            }
            rows={3}
            className="w-full resize-y rounded-control border border-line-default bg-surface-sunken p-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
          />
        </Field>

        {/* THE DAEMON'S OWN CRON PRESETS */}
        {!editing && (
          <div className="rounded-control border border-line-subtle bg-surface-sunken px-row-gap py-field-gap">
            <div className="mb-field-gap flex items-center gap-row-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
              <Wrench className="size-3" /> Daemon cron presets
            </div>
            <div className="flex flex-wrap gap-field-gap">
              {SYSTEM_TASK_QUICK_PRESETS.filter((preset) => effectiveSystemTasks.includes(preset.task)).map(
                (preset) => (
                  <Button
                    key={preset.task}
                    variant="ghost"
                    size="sm"
                    title={`Create typed system task schedule: ${scheduleSystemTaskPresetLabel(preset.task, effectiveSystemTaskInfo)}`}
                    onClick={() => applySystemTaskPreset(preset.task, preset.label)}
                  >
                    <RefreshCw className="size-3.5" /> {scheduleSystemTaskPresetLabel(preset.task, effectiveSystemTaskInfo)}
                  </Button>
                ),
              )}
            </div>
          </div>
        )}

        {/* ONE CADENCE CONFIRMATION LINE */}
        <div className="flex flex-wrap items-center gap-row-gap text-sm text-ink-muted">
          <span className="inline-flex items-center gap-row-gap">
            <CalendarClock className="size-3.5 text-accent" /> {formCadence}
          </span>
          {payloadInvalid && <span className="text-status-bad">{payloadContract}</span>}
        </div>

        {/* WHO IT RUNS AS */}
        {showRunAsAgent && (
          <div className={cn("grid gap-field-gap", target === "workflow" && "sm:grid-cols-2")}>
            <Field
              id={`${uid}-run-as`}
              label="Run as agent"
              description="Which identity the call runs under. The system identity is the daemon's own policy boundary."
              error={selectedAgentIssue || selectedToolAgentIssue || undefined}
            >
              <FieldSelect
                value={agentRef || NONE}
                onValueChange={(v) => setAgentRef(v === NONE ? "" : v)}
                placeholder="System identity"
              >
                <SelectItem value={NONE}>System identity</SelectItem>
                {agentOptions.map((a) => (
                  <SelectItem key={a.value} value={a.value} disabled={a.disabled}>
                    {a.label}
                  </SelectItem>
                ))}
              </FieldSelect>
            </Field>
            {target === "workflow" && (
              <Field id={`${uid}-model`} label="Model override" description="Leave empty to use the agent's own model.">
                <input
                  value={modelRef}
                  onChange={(e) => setModelRef(e.target.value)}
                  placeholder="agent/default model"
                  className="h-control w-full rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
                />
              </Field>
            )}
          </div>
        )}

        {target === "agent" && (
          <Field id={`${uid}-model`} label="Model override" description="Leave empty to use the agent's own model.">
            <input
              value={modelRef}
              onChange={(e) => setModelRef(e.target.value)}
              placeholder="agent/default model"
              className="h-control w-full rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
            />
          </Field>
        )}

        {/* THE TYPED PAYLOAD */}
        {(target === "workflow" || target === "tool") && (
          <Field
            id={`${uid}-payload`}
            label={target === "workflow" ? "Workflow payload JSON" : "Tool payload JSON"}
            description={payloadContract}
            error={payloadInvalid ? payloadContract : undefined}
          >
            <textarea
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              placeholder='{"force":true}'
              rows={3}
              className="w-full resize-y rounded-control border border-line-default bg-surface-sunken p-row-gap font-mono text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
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
              <ToggleGroupItem key={m.value} value={m.value}>
                {m.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          {(mode === "interval" || mode === "continuous") && (
            <div className="flex flex-wrap items-end gap-field-gap">
              <Field
                id={`${uid}-amount`}
                label={mode === "continuous" ? "Cycle cooldown amount" : "Interval amount"}
              >
                <input
                  type="number"
                  min={1}
                  value={everyN}
                  onChange={(e) => {
                    setEveryN(e.target.value);
                    setTimingDirty(true);
                  }}
                  className="h-control w-24 rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
                />
              </Field>
              <UnitPicker
                label={mode === "continuous" ? "Cycle cooldown unit" : "Interval unit"}
                value={everyUnit}
                onChange={(unit) => {
                  setEveryUnit(unit);
                  setTimingDirty(true);
                }}
              />
              {mode === "continuous" && <span className="text-sm text-ink-muted">after each completed run</span>}
            </div>
          )}

          {mode === "window" && (
            <div className="flex flex-wrap items-end gap-field-gap">
              <Field id={`${uid}-window-amount`} label="Window interval amount">
                <input
                  type="number"
                  min={1}
                  value={everyN}
                  onChange={(e) => {
                    setEveryN(e.target.value);
                    setTimingDirty(true);
                  }}
                  className="h-control w-24 rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
                />
              </Field>
              <UnitPicker
                label="Window interval unit"
                value={everyUnit}
                onChange={(unit) => {
                  setEveryUnit(unit);
                  setTimingDirty(true);
                }}
              />
              <Field id={`${uid}-window-start`} label="Window start time">
                <input
                  type="time"
                  value={windowStart}
                  onChange={(e) => {
                    setWindowStart(e.target.value);
                    setTimingDirty(true);
                  }}
                  className="h-control rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
                />
              </Field>
              <Field id={`${uid}-window-end`} label="Window end time">
                <input
                  type="time"
                  value={windowEnd}
                  onChange={(e) => {
                    setWindowEnd(e.target.value);
                    setTimingDirty(true);
                  }}
                  className="h-control rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
                />
              </Field>
            </div>
          )}

          {mode === "daily" && (
            <Field id={`${uid}-daily`} label="Daily time">
              <input
                type="time"
                value={dailyAt}
                onChange={(e) => {
                  setDailyAt(e.target.value);
                  setTimingDirty(true);
                }}
                className="h-control rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
              />
            </Field>
          )}

          {mode === "once" && (
            <Field id={`${uid}-once`} label="Once date and time">
              <input
                type="datetime-local"
                value={onceAt}
                onChange={(e) => {
                  setOnceAt(e.target.value);
                  setTimingDirty(true);
                }}
                className="h-control rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
              />
            </Field>
          )}
        </div>

        {editing && (
          <p className="text-xs text-ink-muted">
            Editing saves the selected job target and optional label. Cadence is only changed when you edit the timing controls.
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
          {submitting ? <RefreshCw className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}{" "}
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
        <ToggleGroupItem value="minutes">minutes</ToggleGroupItem>
        <ToggleGroupItem value="hours">hours</ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}

/**
 * The agent's name, with its slug.
 *
 * The same shape `lib/schedules.ts` prints in the table: "Researcher
 * (researcher)" — so the form and the list say the same thing about the
 * same agent.
 */
