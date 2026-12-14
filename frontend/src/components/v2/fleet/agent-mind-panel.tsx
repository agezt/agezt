// V2-3e-7e — the Mind panel, moved up out of `agentdetail/MindTab.tsx`.
//
// WHY THIS TAB MOVES WHOLE
//
// The Mind tab is who the agent IS (soul, standing instructions, the durable
// tasklist) and what it CARRIES (the memory, skills and files it owns). The old
// file drew all four facets under one hand-rolled strip; here they are
// `ViewTabPanel`s of one Radix root, so the trigger and the panel are paired the
// way a `role="tablist"` painted by hand never paired them, and an inactive
// facet is not in the DOM at all.
//
// THE DEBT THIS PAYS
//
// V2-3e-7a filed two debts against this surface: the nested controls in the old
// Overview panel, and the native `<select>` at `MindTab.tsx:123`. The first was
// paid in V2-3e-7d. The second is paid here — the execution-isolation control is
// the shared V2 Radix `Select` — so `ds.v2.test.ts`'s count of native selects
// falls 6 → 5 and the rule records the new number instead of the old one.
//
// WHAT CAME UP WITH IT, AND WHY NOTHING WAS LEFT BEHIND
//
// Four widgets had exactly one caller — this panel — so they follow the caller
// up rather than moving to a shared home: `AgentTaskList` and `ToolPolicyBox`
// from `agentdetail/tasks.tsx`, `LifecycleConfigEditor` and `ConfigOverrideBox`
// from `agentdetail/shared.tsx`. `tasks.tsx` is DELETED with this slice, because
// the summary and the tone rules already live in `lib/agentdetailtasks.ts` and
// nothing else was in the file. The two `shared.tsx` widgets leave behind only
// what `DiagTab` still draws.
//
// The legacy files spoke the legacy colour vocabulary; everything here speaks the
// V2 tokens, and a task tone is the shared NAME from `lib/agentdetailtasks.ts`
// (V2-3e-7d made it a name precisely so two layers could draw it).
import { useEffect, useState } from "react";
import {
  Activity as ActivityIcon,
  Archive,
  AlertTriangle,
  ArrowUpRight,
  Brain,
  CheckCheck,
  FileCode,
  Heart,
  Play,
  Plus,
  Repeat,
  Skull,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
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
import { Field } from "@/components/ui/v2/field";
import { DetailRow } from "@/components/ui/v2/rows";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/v2/select";
import { ViewTabPanel, ViewTabs, type TabItem } from "@/components/ui/v2/tabs";
import { useUI } from "@/components/ui/feedback";
import { agentScope, type AgentConfigOverrideSummary, type MemoryRecord, type SkillLite } from "@/lib/agentdetail";
import { agentRetryPolicyDetail } from "@/lib/agentdetaillifecycle";
import { editableAgentProfile } from "@/lib/agentdetailshared";
import { taskGroupSummary, taskStatusTone, type TaskTone } from "@/lib/agentdetailtasks";
import { type AgentProfile } from "@/lib/agentshared";
import { MindFiles } from "@/components/v2/fleet/agent-mind-files";
import { MindMemory } from "@/components/v2/fleet/agent-mind-memory";
import { MindSkills } from "@/components/v2/fleet/agent-mind-skills";

/**
 * The V2 badge tone each task tone wears.
 *
 * The rule returns a NAME, so this map is the panel's own vocabulary — the same
 * division V2-3e-7d made when it moved the rule out of the legacy board.
 */
const TASK_BADGE_TONE: Record<TaskTone, BadgeTone> = {
  accent: "accent",
  good: "good",
  bad: "bad",
  neutral: "neutral",
};

/**
 * Radix `Select` cannot carry an empty string as a value, so "tool defaults" — the
 * daemon's own answer, stored as `""` — travels under a sentinel and is mapped
 * back on the way out. The profile keeps the empty value it always had.
 */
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

  // The count rides the strip only when the read has answered: `undefined` is
  // "not loaded yet", and a badge that says 0 before the read lands is a lie the
  // operator would act on.
  const counted = (value: unknown[] | null) =>
    value ? <Badge tone="neutral">{value.length}</Badge> : undefined;

  const items: TabItem[] = [
    { id: "soul", label: "Soul", icon: Heart },
    { id: "memory", label: "Memory", icon: Brain, badge: counted(memory) },
    { id: "skills", label: "Skills", icon: Sparkles, badge: counted(skills) },
    { id: "files", label: "Files", icon: FileCode },
  ];

  return (
    <ViewTabs value={sub} onValueChange={setSub} items={items} label="Mind facets">
      <ViewTabPanel value="soul">
        <div className="grid gap-row-gap">
          <div>
            <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">
              soul — identity core
            </div>
            {profile.soul ? (
              soulLines > 12 ? (
                <Accordion type="single" collapsible>
                  <AccordionItem value="soul">
                    <AccordionTrigger className="text-xs text-ink-muted">
                      {soulLines} lines — show full soul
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
              <div className="text-xs text-ink-muted">
                no soul set — this agent inherits the default daemon identity
              </div>
            )}
          </div>

          {(profile.instructions || []).length > 0 && (
            <div>
              <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">
                standing instructions
              </div>
              <ul className="space-y-1 rounded-control bg-surface-sunken p-inline text-xs text-ink-secondary">
                {(profile.instructions || []).map((ins, i) => (
                  <li key={`${i}-${ins}`}>{ins}</li>
                ))}
              </ul>
            </div>
          )}

          <MindTaskList
            tasks={profile.tasklist || []}
            busy={taskBusy}
            onAction={onMutateTask}
            onAdd={onAddTask}
          />

          <LifecycleContract slug={slug} profile={profile} busy={busy} onChanged={onChanged} />

          <div className="rounded-control border border-line-subtle bg-surface-sunken/50 p-inline">
            <DetailRow
              label="isolation"
              value={
                <Select
                  value={profile.execution_profile || EXEC_DEFAULTS}
                  onValueChange={(next) =>
                    onSaveExecProfile(next === EXEC_DEFAULTS ? "" : next)
                  }
                  disabled={busy}
                >
                  <SelectTrigger aria-label="Execution isolation profile" className="h-7 w-44 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={EXEC_DEFAULTS}>tool defaults</SelectItem>
                    <SelectItem value="local">local</SelectItem>
                    <SelectItem value="warden">warden</SelectItem>
                    <SelectItem value="container">container</SelectItem>
                  </SelectContent>
                </Select>
              }
            />
            <DetailRow
              label="memory scope"
              value={<span className="font-mono">{agentScope(slug, profile.memory_scope)}</span>}
            />
            <DetailRow
              label="workdir"
              value={profile.workdir ? <span className="font-mono">{profile.workdir}</span> : "—"}
            />
            <DetailRow label="retry" value={agentRetryPolicyDetail(profile)} />
            <DetailRow
              label="doctor"
              value={
                profile.health_policy?.doctor_agent ? (
                  <span className="font-mono">{profile.health_policy.doctor_agent}</span>
                ) : (
                  "—"
                )
              }
            />
            <DetailRow
              label="self-repair"
              value={
                profile.self_repair?.enabled
                  ? `enabled${profile.self_repair?.max_attempts ? ` · ${profile.self_repair.max_attempts} attempts` : ""}`
                  : "off"
              }
            />
          </div>

          {((profile.tool_allow || []).length > 0 || (profile.tool_deny || []).length > 0) && (
            <div className="grid gap-row-gap sm:grid-cols-2">
              <MindPolicy
                title="tool allowlist"
                items={profile.tool_allow || []}
                empty="all advertised tools"
              />
              <MindPolicy
                title="tool denylist"
                items={profile.tool_deny || []}
                empty="none blocked"
              />
            </div>
          )}

          {((profile.config_overrides && Object.keys(profile.config_overrides).length > 0) ||
            overrides.runtime.length > 0) && <MindOverrides summary={overrides} />}

          <div>
            <Button variant="ghost" size="sm" onClick={() => onManage("roster")}>
              Edit in Roster <ArrowUpRight className="size-3.5" aria-hidden />
            </Button>
          </div>
        </div>
      </ViewTabPanel>

      <ViewTabPanel value="memory">
        <MindMemory
          records={memory}
          scope={agentScope(slug, profile.memory_scope)}
          busy={busy}
          onAction={onAction}
          onManage={onManage}
        />
      </ViewTabPanel>

      <ViewTabPanel value="skills">
        <MindSkills skills={skills} busy={busy} onAction={onAction} onManage={onManage} />
      </ViewTabPanel>

      <ViewTabPanel value="files">
        <MindFiles workdir={profile.workdir} skills={skills} />
      </ViewTabPanel>
    </ViewTabs>
  );
}

/** The soul text itself — one block, scrollable, monospaced, never a paragraph. */
function SoulText({ text }: { text: string }) {
  return (
    <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-control bg-surface-sunken p-inline font-mono text-[11px] text-ink-secondary">
      {text}
    </pre>
  );
}

/**
 * One picker for every "choose one of these" in the tab.
 *
 * The legacy tab used a hand-rolled option grid; this is the Radix
 * `ToggleGroup`, so the roving focus and the `aria-pressed` state are the
 * library's, and both callers (a new task's scope, the lifecycle mode) get the
 * same keyboard behaviour.
 */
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
            "min-w-0 rounded-control border border-line-default bg-surface-raised px-inline py-field-gap text-left text-xs text-ink-secondary transition-colors",
            "hover:border-accent hover:text-ink-primary",
            "data-[state=on]:border-accent data-[state=on]:text-ink-primary",
            "focus-visible:ring-2 focus-visible:ring-focus-ring",
          )}
        >
          <span className="block font-semibold">{option.label}</span>
          <span className="block text-[11px] text-ink-muted">{option.detail}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/**
 * The durable tasklist, and the composer that adds to it.
 *
 * Two groups by scope, because the daemon retires them differently: an
 * every-cycle task comes back, a total task finishes once. The row carries the
 * five transitions the operator can take, and each one is a real button.
 */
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
    <div className="grid gap-field-gap">
      {onAdd && <TaskComposer busy={busy} onAdd={onAdd} />}
      <div className="grid gap-row-gap sm:grid-cols-2">
        <TaskGroup title="every-cycle tasks" tasks={cycle} busy={busy} onAction={onAction} />
        <TaskGroup title="total tasklist" tasks={total} busy={busy} onAction={onAction} />
      </div>
    </div>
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
    <div className="rounded-control border border-line-subtle bg-surface-sunken/50 p-inline">
      <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">
        add durable task
      </div>
      <div className="flex flex-wrap items-center gap-field-gap">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="New agent task"
          placeholder="Task title..."
          className="min-w-[14rem] flex-1 rounded-control border border-line-default bg-surface-raised px-inline py-1 text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
        />
        <div className="min-w-[14rem]">
          <MindChoice
            label="New task scope"
            value={scope}
            onChange={setScope}
            options={[
              { value: "cycle", label: "Every cycle", detail: "repeat task" },
              { value: "total", label: "Total", detail: "finish once" },
            ]}
          />
        </div>
        <Button
          type="button"
          size="sm"
          disabled={adding || !title.trim()}
          onClick={() => {
            const submitted = title.trim();
            onAdd(submitted, scope);
            setTitle("");
          }}
        >
          {adding ? (
            <Wrench className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Plus className="size-3.5" aria-hidden />
          )}{" "}
          Add task
        </Button>
      </div>
    </div>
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
    <div>
      <div className="mb-field-gap flex items-center gap-field-gap">
        <span className="text-xs uppercase tracking-normal text-ink-muted">{title}</span>
        {summary && (
          <span className="ml-auto truncate text-xs text-ink-muted" title={summary}>
            {summary}
          </span>
        )}
      </div>
      {tasks.length === 0 ? (
        <div className="rounded-control bg-surface-sunken p-inline text-xs text-ink-muted">
          empty
        </div>
      ) : (
        <ul className="space-y-1 rounded-control bg-surface-sunken p-inline text-xs text-ink-secondary">
          {tasks.map((t, i) => (
            <li key={t.id || `${t.title}-${i}`} className={cn("flex gap-row-gap", t.description && "items-start")}>
              <span className="shrink-0">
                <Badge tone={TASK_BADGE_TONE[taskStatusTone(t.status)]}>
                  {t.status || "todo"}
                </Badge>
              </span>
              <span className="min-w-0">
                <span>{t.title}</span>
                {t.description && (
                  <span className="mt-0.5 block text-[11px] text-ink-muted">{t.description}</span>
                )}
              </span>
              {onAction && t.id && (
                <span className="ml-auto flex shrink-0 items-center gap-field-gap">
                  <TaskAction
                    title="Mark doing"
                    busy={busy === `update:${t.id}:doing`}
                    onClick={() => onAction(t.id || "", "update", "doing")}
                  >
                    <Play className="size-3" aria-hidden />
                  </TaskAction>
                  <TaskAction
                    title="Mark done"
                    busy={busy === `update:${t.id}:done`}
                    onClick={() => onAction(t.id || "", "update", "done")}
                  >
                    <CheckCheck className="size-3" aria-hidden />
                  </TaskAction>
                  <TaskAction
                    title="Mark blocked"
                    busy={busy === `update:${t.id}:blocked`}
                    onClick={() => onAction(t.id || "", "update", "blocked")}
                  >
                    <AlertTriangle className="size-3" aria-hidden />
                  </TaskAction>
                  <TaskAction
                    title="Retire task"
                    busy={busy === `update:${t.id}:retired`}
                    onClick={() => onAction(t.id || "", "update", "retired")}
                  >
                    <Archive className="size-3" aria-hidden />
                  </TaskAction>
                  <TaskAction
                    title="Remove task"
                    busy={busy === `remove:${t.id}:`}
                    danger
                    onClick={() => onAction(t.id || "", "remove")}
                  >
                    <Trash2 className="size-3" aria-hidden />
                  </TaskAction>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TaskAction({
  title,
  busy,
  danger,
  onClick,
  children,
}: {
  title: string;
  busy?: boolean;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={busy}
      className={cn(
        "rounded-control border border-line-default bg-surface-raised p-1 text-ink-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-50",
        danger && "hover:border-status-bad hover:text-status-bad",
      )}
    >
      {busy ? <Wrench className="size-3 animate-spin" aria-hidden /> : children}
    </button>
  );
}

/**
 * The lifecycle contract — how this agent ends.
 *
 * A profile EDIT, not an intervention: it writes the lifecycle fields through
 * the same `/api/agents/edit` the header card writes the model through, and it
 * has neither a confirmation nor an impact refetch, which is what keeps it out
 * of the destructive class the Overview panel's intervention form belongs to.
 */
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
    <div className="rounded-control border border-line-subtle bg-surface-sunken/50 p-inline">
      <div className="mb-field-gap flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
        <Skull className="size-3" aria-hidden /> lifecycle contract
      </div>
      <div className="flex flex-wrap items-end gap-row-gap">
        <div className="min-w-[18rem] flex-1">
          <MindChoice
            label="Agent lifecycle mode"
            value={mode}
            onChange={(next) => {
              setMode(next);
              if (next === "retire_on_complete") setMaxCycles("");
            }}
            options={[
              { value: "persistent", label: "Persistent", detail: "stays alive" },
              { value: "cycle", label: "Cycle", detail: "repeat wakes" },
              { value: "retire_on_complete", label: "One-shot", detail: "retire on done" },
            ]}
          />
        </div>
        <Field id="mind-max-cycles" label="Max cycles" className="w-32">
          <input
            id="mind-max-cycles"
            value={maxCycles}
            onChange={(e) => setMaxCycles(e.target.value)}
            aria-label="Agent max cycles"
            inputMode="numeric"
            disabled={mode === "retire_on_complete"}
            placeholder="0 = unlimited"
            className="w-28 rounded-control border border-line-default bg-surface-raised px-inline py-1 text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-50"
          />
        </Field>
        <Button
          type="button"
          size="sm"
          disabled={busy || saving || !dirty || !validMax}
          onClick={saveLifecycle}
        >
          {saving ? (
            <Wrench className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Skull className="size-3.5" aria-hidden />
          )}{" "}
          Save lifecycle
        </Button>
        {!validMax && <span className="text-xs text-status-bad">invalid max cycles</span>}
        {dirty && validMax && <span className="text-xs text-status-warn">unsaved</span>}
      </div>
    </div>
  );
}

/** One tool policy list — the allow/deny pair the daemon reads as CSV. */
function MindPolicy({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div>
      <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">{title}</div>
      {items.length === 0 ? (
        <div className="rounded-control bg-surface-sunken p-inline text-xs text-ink-muted">{empty}</div>
      ) : (
        <div className="rounded-control bg-surface-sunken p-inline text-xs text-ink-secondary">
          {items.join(", ")}
        </div>
      )}
    </div>
  );
}

/**
 * The config overrides the daemon is actually applying.
 *
 * Two groups, because they answer different questions: the RUNTIME rows carry a
 * verdict (`valid` plus the effect it has, or the issue it raises), while the
 * generic overlay is just what the file said.
 */
function MindOverrides({ summary }: { summary: AgentConfigOverrideSummary }) {
  return (
    <div className="rounded-control border border-line-subtle bg-surface-sunken/50 p-inline">
      <div className="mb-field-gap text-xs uppercase tracking-normal text-ink-muted">
        agent config overrides
      </div>
      {summary.runtime.length > 0 && (
        <div className="grid gap-field-gap">
          <div className="text-xs uppercase tracking-normal text-ink-muted">runtime behavior</div>
          <ul className="space-y-1 text-[11px]">
            {summary.runtime.map((row) => (
              <li key={row.key} className="rounded-control border border-line-subtle bg-surface-raised/40 p-inline">
                <div className="flex flex-wrap items-center gap-field-gap">
                  <span className="font-mono text-ink-secondary">
                    {row.key}={row.value}
                  </span>
                  <Badge tone={row.valid ? "accent" : "bad"}>{row.valid ? row.label : "invalid"}</Badge>
                </div>
                <div className={cn("mt-1 text-ink-muted", !row.valid && "text-status-bad")}>
                  {row.valid ? row.effect : row.issue}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {summary.generic.length > 0 && (
        <div className={cn("grid gap-field-gap", summary.runtime.length > 0 && "mt-2")}>
          <div className="text-xs uppercase tracking-normal text-ink-muted">generic overlay</div>
          <ul className="space-y-1 font-mono text-[11px] text-ink-secondary">
            {summary.generic.map(({ key, value }) => (
              <li key={key} className="break-all">
                {key}={value}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
