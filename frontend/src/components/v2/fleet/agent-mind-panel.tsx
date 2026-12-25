// Who the agent is (its soul, its rules, its tasks, how it ends) and what it carries (its
// memory, skills and files), under one strip of its own. A closed facet is not in the DOM.
import { useEffect, useState } from "react";
import { AlertTriangle, Archive, ArrowUpRight, CheckCheck, ChevronDown, Play, Trash2 } from "lucide-react";
import { postJSON, type NativeWritePath, type WritePath } from "@/app/api";
import { cn } from "@/app/utils";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/v2/controls";
import { Field, Form } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import { Section } from "@/components/ui/v2/page";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/v2/select";
import { ViewTabPanel, ViewTabs, type TabItem } from "@/components/ui/v2/tabs";
import { useUI } from "@/components/feedback";
import { agentScope, type AgentConfigOverrideSummary, type MemoryRecord, type SkillLite } from "@/lib/agentdetail";
import { agentRetryPolicyDetail } from "@/lib/agentdetaillifecycle";
import { editableAgentProfile } from "@/lib/agentdetailshared";
import { taskGroupSummary, taskStatusTone, type TaskTone } from "@/lib/agentdetailtasks";
import { type AgentProfile } from "@/lib/agentshared";
import { ActionsMenu, Facts, Verbatim } from "@/components/v2/fleet/parts";
import { count, plain } from "@/components/v2/fleet/words";
import { MindFiles } from "@/components/v2/fleet/agent-mind-files";
import { MindMemory } from "@/components/v2/fleet/agent-mind-memory";
import { MindSkills } from "@/components/v2/fleet/agent-mind-skills";

const TASK_BADGE_TONE: Record<TaskTone, BadgeTone> = {
  accent: "accent",
  good: "good",
  bad: "bad",
  neutral: "neutral",
};

/** Radix `Select` has no empty value, so "the tool decides" (stored as "") goes by this name. */
const EXEC_DEFAULTS = "__tool-defaults";

/** The one shape the two pickers share: a label, a detail, a value. */
type Choice<T extends string> = { value: T; label: string; detail: string };

export function AgentMindPanel({
  slug,
  profile,
  overrides,
  memory,
  skills,
  busy,
  taskBusy,
  onSaveExecProfile,
  onMutateTask,
  onAddTask,
  onAction,
  onChanged,
  onManage,
}: {
  slug: string;
  profile: AgentProfile;
  overrides: AgentConfigOverrideSummary;
  memory: MemoryRecord[] | null;
  skills: SkillLite[] | null;
  busy: boolean;
  taskBusy: string | null;
  onSaveExecProfile: (value: string) => void;
  onMutateTask: (id: string, op: "update" | "remove", status?: string) => void;
  onAddTask: (title: string, scope: "cycle" | "total") => void;
  onAction: (
    path: WritePath | NativeWritePath,
    params: Record<string, string>,
    success: string,
  ) => Promise<void> | void;
  onChanged: () => void;
  onManage: (view: string) => void;
}) {
  const [sub, setSub] = useState("soul");
  const soulLines = (profile.soul || "").split("\n").length;

  // No number before the read answered: a 0 then would be a guess.
  const counted = (value: unknown[] | null) =>
    value ? <span className="text-xs tabular-nums text-ink-muted">{value.length}</span> : undefined;

  const items: TabItem[] = [
    { id: "soul", label: "Soul" },
    { id: "memory", label: "Memory", badge: counted(memory) },
    { id: "skills", label: "Skills", badge: counted(skills) },
    { id: "files", label: "Files" },
  ];

  return (
    <ViewTabs value={sub} onValueChange={setSub} items={items} label="Mind facets">
      <ViewTabPanel value="soul" className="pt-gutter">
        <div className="grid gap-section">
          <Section
            title="Who it is"
            aside={
              <Button variant="ghost" size="sm" onClick={() => onManage("roster")}>
                Edit in Roster <ArrowUpRight className="size-3.5" aria-hidden />
              </Button>
            }
          >
            {profile.soul ? (
              soulLines > 12 ? (
                <Accordion type="single" collapsible>
                  <AccordionItem value="soul">
                    <AccordionTrigger>
                      Read all {soulLines} lines
                      <ChevronDown className="size-4 shrink-0 text-ink-muted" aria-hidden />
                    </AccordionTrigger>
                    <AccordionContent>
                      <SoulText text={profile.soul} />
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              ) : (
                <SoulText text={profile.soul} />
              )
            ) : (
              <p className="text-sm text-ink-muted">Nothing written. It behaves like the main agent.</p>
            )}
          </Section>

          {(profile.instructions || []).length > 0 && (
            <Section title="Rules it always follows">
              <ul className="grid list-disc gap-1 pl-block text-sm text-ink-secondary">
                {(profile.instructions || []).map((ins, i) => (
                  <li key={`${i}-${ins}`}>{ins}</li>
                ))}
              </ul>
            </Section>
          )}

          <MindTaskList tasks={profile.tasklist || []} busy={taskBusy} onAction={onMutateTask} onAdd={onAddTask} />

          <LifecycleContract slug={slug} profile={profile} busy={busy} onChanged={onChanged} />

          <Section title="How it works">
            <Facts
              rows={[
                [
                  "Where it runs",
                  <Select
                    key="where"
                    value={profile.execution_profile || EXEC_DEFAULTS}
                    onValueChange={(next) => onSaveExecProfile(next === EXEC_DEFAULTS ? "" : next)}
                    disabled={busy}
                  >
                    <SelectTrigger aria-label="Execution isolation profile" className="w-56">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EXEC_DEFAULTS}>Each tool decides</SelectItem>
                      <SelectItem value="local">On this computer</SelectItem>
                      <SelectItem value="warden">Warden sandbox</SelectItem>
                      <SelectItem value="container">Container</SelectItem>
                    </SelectContent>
                  </Select>,
                ],
                ["Memory", <code key="m" className="font-mono text-xs">{agentScope(slug, profile.memory_scope)}</code>],
                ["Work folder", profile.workdir ? <code className="font-mono text-xs">{profile.workdir}</code> : "The shared workspace"],
                ["When a run fails", plain(agentRetryPolicyDetail(profile))],
                ["Doctor", profile.health_policy?.doctor_agent || "None"],
                [
                  "Repairs itself",
                  profile.self_repair?.enabled
                    ? `Yes${profile.self_repair?.max_attempts ? `, up to ${count(profile.self_repair.max_attempts, "time")}` : ""}`
                    : "No",
                ],
                ["May use", (profile.tool_allow || []).length > 0 ? (profile.tool_allow || []).join(", ") : "Every tool that is not forbidden"],
                ["May not use", (profile.tool_deny || []).join(", ")],
              ]}
            />
          </Section>

          {((profile.config_overrides && Object.keys(profile.config_overrides).length > 0) ||
            overrides.runtime.length > 0) && <MindOverrides summary={overrides} />}
        </div>
      </ViewTabPanel>

      <ViewTabPanel value="memory" className="pt-gutter">
        <MindMemory
          records={memory}
          scope={agentScope(slug, profile.memory_scope)}
          busy={busy}
          onAction={onAction}
          onManage={onManage}
        />
      </ViewTabPanel>

      <ViewTabPanel value="skills" className="pt-gutter">
        <MindSkills skills={skills} busy={busy} onAction={onAction} onManage={onManage} />
      </ViewTabPanel>

      <ViewTabPanel value="files" className="pt-gutter">
        <MindFiles workdir={profile.workdir} skills={skills} />
      </ViewTabPanel>
    </ViewTabs>
  );
}

function SoulText({ text }: { text: string }) {
  return <Verbatim className="max-h-[28rem]">{text}</Verbatim>;
}

/** Pick one of a few. */
function MindChoice<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: Choice<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <ToggleGroup
      type="single"
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={(next) => next && onChange(next as T)}
      className="flex flex-wrap gap-field-gap"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className={cn(
            "h-auto min-w-0 flex-col items-start gap-0 rounded-control border border-line-default bg-surface-raised px-inline py-field-gap text-left text-sm text-ink-secondary transition-colors",
            "hover:border-accent hover:text-ink-primary",
            "data-[state=on]:border-accent data-[state=on]:text-ink-primary",
            "focus-visible:ring-2 focus-visible:ring-focus-ring",
          )}
        >
          <span className="block font-medium">{option.label}</span>
          <span className="block text-xs text-ink-muted">{option.detail}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Its own to-do list. Two groups, because the daemon ends them differently: one comes back
 *  with every round, the other is done once. */
function MindTaskList({
  tasks,
  busy,
  onAction,
  onAdd,
}: {
  tasks: NonNullable<AgentProfile["tasklist"]>;
  busy?: string | null;
  onAction?: (id: string, op: "update" | "remove", status?: string) => void;
  onAdd?: (title: string, scope: "cycle" | "total") => void;
}) {
  const cycle = tasks.filter((t) => (t.scope || "total") === "cycle" && t.status !== "retired");
  const total = tasks.filter((t) => (t.scope || "total") === "total" && t.status !== "retired");
  return (
    <Section title="Its tasks">
      {onAdd && <TaskComposer busy={busy} onAdd={onAdd} />}
      <div className="grid gap-section lg:grid-cols-2">
        <TaskGroup title="Every round" tasks={cycle} busy={busy} onAction={onAction} />
        <TaskGroup title="Once" tasks={total} busy={busy} onAction={onAction} />
      </div>
    </Section>
  );
}

function TaskComposer({
  busy,
  onAdd,
}: {
  busy?: string | null;
  onAdd: (title: string, scope: "cycle" | "total") => void;
}) {
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState<"cycle" | "total">("cycle");
  const adding = busy === `add:${scope}`;
  return (
    <Form
      className="flex flex-wrap items-center gap-field-gap"
      onSubmit={() => {
        if (!title.trim()) return;
        onAdd(title.trim(), scope);
        setTitle("");
      }}
    >
      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        aria-label="New agent task"
        placeholder="Give it a task"
        className="min-w-0 flex-1 basis-56"
      />
      <ToggleGroup type="single" aria-label="New task scope" value={scope} onValueChange={(v) => v && setScope(v as typeof scope)}>
        <ToggleGroupItem value="cycle">Every round</ToggleGroupItem>
        <ToggleGroupItem value="total">Once</ToggleGroupItem>
      </ToggleGroup>
      <Button type="submit" disabled={adding || !title.trim()}>
        Add task
      </Button>
    </Form>
  );
}

function TaskGroup({
  title,
  tasks,
  busy,
  onAction,
}: {
  title: string;
  tasks: Array<{ id?: string; title: string; description?: string; status?: string }>;
  busy?: string | null;
  onAction?: (id: string, op: "update" | "remove", status?: string) => void;
}) {
  const summary = taskGroupSummary(tasks);
  return (
    <div className="min-w-0">
      <h3 className="flex items-baseline justify-between gap-inline text-sm font-medium text-ink-primary">
        {title}
        {summary && <span className="text-xs font-normal text-ink-muted">{plain(summary)}</span>}
      </h3>
      {tasks.length === 0 ? (
        <p className="mt-field-gap text-sm text-ink-muted">None.</p>
      ) : (
        <ul className="divide-y divide-line-subtle">
          {tasks.map((t, i) => {
            const id = t.id || "";
            const set = (status: string) => () => onAction?.(id, "update", status);
            return (
              <li key={t.id || `${t.title}-${i}`} className="flex items-start gap-inline py-field-gap text-sm">
                <span className="min-w-0 flex-1 pt-1.5">
                  <span className={cn("break-words text-ink-primary", t.status === "done" && "text-ink-muted line-through")}>{t.title}</span>
                  {t.description && <span className="block break-words text-ink-muted">{t.description}</span>}
                </span>
                {t.status && t.status !== "todo" && (
                  <Badge tone={TASK_BADGE_TONE[taskStatusTone(t.status)]} className="mt-1.5">
                    {plain(t.status)}
                  </Badge>
                )}
                {onAction && t.id && (
                  <ActionsMenu
                    of={`task ${t.title}`}
                    actions={[
                      { label: "Mark as doing", icon: Play, onSelect: set("doing"), disabled: busy === `update:${id}:doing` },
                      { label: "Mark as done", icon: CheckCheck, onSelect: set("done"), disabled: busy === `update:${id}:done` },
                      { label: "Mark as blocked", icon: AlertTriangle, onSelect: set("blocked"), disabled: busy === `update:${id}:blocked` },
                      { label: "Put away", icon: Archive, onSelect: set("retired"), disabled: busy === `update:${id}:retired` },
                      { label: "Remove", icon: Trash2, danger: true, onSelect: () => onAction(id, "remove"), disabled: busy === `remove:${id}:` },
                    ]}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** How this agent ends. It edits the profile; retiring and removing are on the Overview tab. */
function LifecycleContract({
  slug,
  profile,
  busy,
  onChanged,
}: {
  slug: string;
  profile: AgentProfile;
  busy?: boolean;
  onChanged: () => void;
}) {
  const ui = useUI();
  const currentMode =
    profile.lifecycle?.mode ||
    (profile.lifecycle?.retire_on_complete ? "retire_on_complete" : "persistent");
  const [mode, setMode] = useState<NonNullable<NonNullable<AgentProfile["lifecycle"]>["mode"]>>(
    currentMode,
  );
  const [maxCycles, setMaxCycles] = useState(
    profile.lifecycle?.max_cycles ? String(profile.lifecycle.max_cycles) : "",
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMode(currentMode);
    setMaxCycles(profile.lifecycle?.max_cycles ? String(profile.lifecycle.max_cycles) : "");
  }, [currentMode, profile.lifecycle?.max_cycles]);

  const parsedMax = Number.parseInt(maxCycles || "0", 10);
  const validMax = maxCycles.trim() === "" || (Number.isFinite(parsedMax) && parsedMax >= 0);
  const effectiveMode = mode === "persistent" && validMax && parsedMax > 0 ? "cycle" : mode;
  const dirty =
    effectiveMode !== currentMode ||
    (validMax ? Math.max(0, parsedMax || 0) : 0) !== (profile.lifecycle?.max_cycles || 0);

  async function saveLifecycle() {
    if (!validMax) {
      ui.toast("Max cycles must be a non-negative number", "error");
      return;
    }
    const max = Math.max(0, parsedMax || 0);
    setSaving(true);
    try {
      await postJSON("/api/agents/edit", {
        ref: slug,
        profile: editableAgentProfile(profile, {
          lifecycle: {
            mode: effectiveMode,
            retire_on_complete: effectiveMode === "retire_on_complete",
            max_cycles: effectiveMode === "retire_on_complete" ? 0 : max,
            completed_cycles: profile.lifecycle?.completed_cycles || 0,
          },
        }),
      });
      ui.toast(`${slug} lifecycle updated`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="How long it lives">
      <div className="flex flex-wrap items-end gap-block">
        <MindChoice
          label="Agent lifecycle mode"
          value={mode}
          onChange={(next) => {
            setMode(next);
            if (next === "retire_on_complete") setMaxCycles("");
          }}
          options={[
            { value: "persistent", label: "Persistent", detail: "Stays after its work" },
            { value: "cycle", label: "Cycle", detail: "Works in rounds" },
            { value: "retire_on_complete", label: "One-shot", detail: "Retires when it is done" },
          ]}
        />
        {mode !== "retire_on_complete" && (
          <Field id="mind-max-cycles" label="Highest number of rounds" className="w-48">
            <Input
              value={maxCycles}
              onChange={(e) => setMaxCycles(e.target.value)}
              aria-label="Agent max cycles"
              inputMode="numeric"
              placeholder="No limit"
            />
          </Field>
        )}
        {(dirty || !validMax) && (
          <Button disabled={busy || saving || !dirty || !validMax} onClick={saveLifecycle}>
            Save lifecycle
          </Button>
        )}
      </div>
      {!validMax && <p className="text-sm text-status-bad">The number of rounds must be 0 or more.</p>}
    </Section>
  );
}

/** The settings this agent has of its own. A runtime one says what it does, or what is wrong. */
function MindOverrides({ summary }: { summary: AgentConfigOverrideSummary }) {
  return (
    <Section title="Settings of its own">
      <ul className="divide-y divide-line-subtle">
        {summary.runtime.map((row) => (
          <li key={row.key} className="py-field-gap text-sm">
            <p className="flex flex-wrap items-center gap-field-gap">
              <code className="break-all font-mono text-xs text-ink-primary">
                {row.key}={row.value}
              </code>
              {!row.valid && <Badge tone="bad">Not valid</Badge>}
            </p>
            <p className={row.valid ? "text-ink-muted" : "text-status-bad"}>{plain(row.valid ? row.effect : row.issue)}</p>
          </li>
        ))}
        {summary.generic.map(({ key, value }) => (
          <li key={key} className="py-field-gap">
            <code className="break-all font-mono text-xs text-ink-primary">
              {key}={value}
            </code>
          </li>
        ))}
      </ul>
    </Section>
  );
}
