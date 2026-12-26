// Schedules: what gets done by itself, and when. The soonest comes first.
import * as React from "react";
import { GitFork, Plus, RefreshCw, Settings2, Wrench } from "lucide-react";
import { getJSON, postAction, type NativeWritePath, type WritePath } from "@/app/api";
import { useScheduleFiresPager } from "@/app/cursor-pager";
import { cn } from "@/app/utils";
import { Face } from "@/components/Face";
import { useUI, type ConfirmOptions } from "@/components/feedback";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { DropdownMenuItem } from "@/components/ui/v2/dropdown-menu";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { DetailRow } from "@/components/ui/v2/rows";
import { ScheduleFormDialog } from "@/components/v2/automate/schedule-form";
import { useAgents, type Agents } from "@/components/v2/observe/people";
import { distance, moment, plural, sentence, took } from "@/components/v2/observe/words";
import {
  FALLBACK_SYSTEM_TASK_INFO,
  FALLBACK_SYSTEM_TASKS,
  SCHEDULE_ROW_WINDOW,
  filterScheduleItems,
  scheduleActionTitle,
  scheduleAttentionCount,
  scheduleAttentionReasons,
  scheduleFireMeta,
  scheduleNeedsAttention,
  scheduleResumeIssue,
  scheduleTargetCounts,
  scheduleTargetHealthPassport,
  systemTaskDisplayName,
  type Sched,
  type ScheduleAgent,
  type ScheduleFire,
  type ScheduleSystemTaskInfo,
  type ScheduleTargetFilter,
  type ScheduleTool,
  type ScheduleWorkflow,
} from "@/lib/schedules";
import { Machine, RowMenu } from "./parts";
import { scheduleRhythm } from "./rhythm";

type ScheduleRow = Pick<
  Sched,
  | "id"
  | "intent"
  | "model"
  | "agent"
  | "target"
  | "workflow"
  | "system_task"
  | "tool"
  | "payload"
  | "cadence"
  | "mode"
  | "source"
  | "enabled"
  | "interval_sec"
  | "at_minutes"
  | "end_minutes"
  | "days"
  | "tz"
  | "next_run_unix"
  | "last_status"
  | "last_error"
  | "fires"
  | "assure"
>;

const ROW_WINDOW = SCHEDULE_ROW_WINDOW;
const FIRE_PAGE_SIZE = 20;

/** How the last time went, when that is worth a word. */
function lastTime(status = ""): { word: string; tone: BadgeTone } | null {
  switch (status.toLowerCase()) {
    case "error":
    case "failed":
    case "failure":
      return { word: "Failed last time", tone: "bad" };
    case "running":
    case "started":
      return { word: "Running", tone: "accent" };
    default:
      return null;
  }
}

/** What does the work, where no agent does it. */
function taskOf(s: Pick<Sched, "target" | "workflow" | "system_task" | "tool">, info: ScheduleSystemTaskInfo[]): string {
  if (s.target === "workflow" && s.workflow) return `Run the workflow ${s.workflow}`;
  if (s.target === "system_task") return systemTaskDisplayName(s.system_task, info);
  if (s.target === "tool" && s.tool) return `Use the tool ${s.tool}`;
  return "";
}

/** The soonest first, then what waits for nothing, then what is paused. */
/** What the owner planned comes before what AGEZT brought, each by the next time. */
function byNext(a: ScheduleRow, b: ScheduleRow): number {
  const own = Number(a.source === "system") - Number(b.source === "system");
  if (own) return own;
  const at = (s: ScheduleRow) => (s.enabled === false ? Infinity : s.next_run_unix || Number.MAX_SAFE_INTEGER);
  const [x, y] = [at(a), at(b)];
  return x === y ? 0 : x - y;
}

export function SchedulesV2() {
  const ui = useUI();
  const people = useAgents();
  const [items, setItems] = React.useState<ScheduleRow[] | null>(null);
  const [profiles, setProfiles] = React.useState<ScheduleAgent[]>([]);
  const [workflows, setWorkflows] = React.useState<ScheduleWorkflow[]>([]);
  const [tools, setTools] = React.useState<ScheduleTool[]>([]);
  const [systemTaskInfo, setSystemTaskInfo] = React.useState<ScheduleSystemTaskInfo[]>(
    FALLBACK_SYSTEM_TASK_INFO,
  );
  const [systemTasks, setSystemTasks] = React.useState<string[]>(FALLBACK_SYSTEM_TASKS);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [targetFilter, setTargetFilter] = React.useState<ScheduleTargetFilter>("all");
  const [rowWin, setRowWin] = React.useState(ROW_WINDOW);
  // Keeps "in 5 minutes" true between two reads.
  const [now, setNow] = React.useState(() => Date.now());
  const [creating, setCreating] = React.useState(false);
  const [editing, setEditing] = React.useState<ScheduleRow | null>(null);

  const {
    paged: fireRows,
    loadMore: loadMoreFires,
    loadingMore: loadingMoreFires,
    moreError: firesError,
    hasMore: hasMoreFires,
  } = useScheduleFiresPager(FIRE_PAGE_SIZE);
  const fires = fireRows as unknown as ScheduleFire[];

  async function reload() {
    setLoading(true);
    try {
      const [d, a, w, t, st] = await Promise.all([
        getJSON("/api/schedules"),
        getJSON("/api/agents").catch(() => ({ profiles: [] })),
        getJSON("/api/workflows").catch(() => ({ workflows: [] })),
        getJSON("/api/tools_catalog").catch(() => ({ tools: [] })),
        getJSON("/api/schedule/system_tasks").catch(() => ({
          system_tasks: [] as string[],
          system_task_info: [],
        })),
      ]);
      setItems(d.schedules || []);
      setProfiles(a.profiles || []);
      setWorkflows(w.workflows || []);
      setTools(t.tools || []);
      const nextTasks = (st.system_tasks || []).filter(Boolean);
      setSystemTasks(nextTasks.length ? nextTasks : FALLBACK_SYSTEM_TASKS);
      const nextInfo = (st.system_task_info || []).filter((task) => task?.name);
      setSystemTaskInfo(nextInfo.length ? nextInfo : FALLBACK_SYSTEM_TASK_INFO);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    reload();
    const id = setInterval(reload, 8000);
    const clock = setInterval(() => setNow(Date.now()), 5000);
    return () => {
      clearInterval(id);
      clearInterval(clock);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new filter starts from the top of its result set.
  React.useEffect(() => {
    setRowWin(ROW_WINDOW);
  }, [targetFilter]);

  async function act(
    id: string,
    path: WritePath | NativeWritePath,
    params?: Record<string, string>,
    opts?: { confirm?: ConfirmOptions; success?: string },
  ) {
    if (opts?.confirm && !(await ui.confirm(opts.confirm))) return;
    setBusy(id);
    try {
      await postAction(path, { id, ...params });
      if (opts?.success) ui.toast(opts.success, "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  /** Stops the ones that cannot do their work, until somebody has looked at them. */
  async function pauseAttentionSchedules() {
    const targets = (items || []).filter(
      (s) =>
        s.enabled !== false &&
        scheduleNeedsAttention(s, profiles, workflows, tools, systemTaskInfo),
    );
    if (targets.length === 0) {
      ui.toast("They are all paused already", "success");
      return;
    }
    const ok = await ui.confirm({
      title: `Pause ${plural(targets.length, "schedule")}?`,
      message:
        "The ones that cannot run, or run too often, do nothing more until you resume them.",
      confirmLabel: "Pause them",
    });
    if (!ok) return;
    setBusy("attention");
    try {
      await Promise.all(
        targets.map((s) => postAction("/api/schedule/enable", { id: s.id, enabled: "false" })),
      );
      ui.toast(`Paused ${plural(targets.length, "schedule")}`, "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const targets = React.useMemo(() => (items ? scheduleTargetCounts(items) : null), [items]);
  const attention = React.useMemo(
    () => (items ? scheduleAttentionCount(items, profiles, workflows, tools, systemTaskInfo) : 0),
    [items, profiles, workflows, tools, systemTaskInfo],
  );
  const shown = React.useMemo(
    () =>
      items
        ? [...filterScheduleItems(items, targetFilter, profiles, workflows, tools, systemTaskInfo)].sort(byNext)
        : [],
    [items, targetFilter, profiles, workflows, tools, systemTaskInfo],
  );

  const chips = [
    { id: "all" as ScheduleTargetFilter, label: "All", count: items?.length ?? 0 },
    { id: "attention" as ScheduleTargetFilter, label: "Needs attention", count: attention },
    { id: "agent" as ScheduleTargetFilter, label: "Agents", count: targets?.agent ?? 0 },
    { id: "workflow" as ScheduleTargetFilter, label: "Workflows", count: targets?.workflow ?? 0 },
    { id: "system_task" as ScheduleTargetFilter, label: "Upkeep", count: targets?.systemTask ?? 0 },
    { id: "tool" as ScheduleTargetFilter, label: "Tools", count: targets?.tool ?? 0 },
  ].filter((c) => c.id === "all" || c.count > 0 || c.id === targetFilter);

  const newSchedule = (
    <Button variant="primary" onClick={() => setCreating(true)}>
      <Plus className="size-4" /> New schedule
    </Button>
  );

  return (
    <Page
      title="Schedules"
      description="What gets done by itself, and when."
      className="gap-section"
      actions={
        <>
          <Button size="icon" variant="ghost" onClick={() => void reload()} disabled={loading} title="Refresh" aria-label="Refresh">
            <RefreshCw className={cn(loading && "animate-spin")} />
          </Button>
          {items && items.length > 0 && newSchedule}
        </>
      }
    >
      {err && items && (
        <p role="alert" className="rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
          The schedules could not be read again ({err}). This is the list from the last time.
        </p>
      )}
      {err && !items ? (
        <ErrorState title="The schedules could not be read" message={err} onRetry={() => void reload()} />
      ) : !items ? (
        <LoadingState label="schedules" />
      ) : items.length === 0 ? (
        <EmptyState
          title="Nothing is planned yet"
          description="Give an agent something to do every morning, every hour or once. It shows up here with the time it is due."
          action={newSchedule}
        />
      ) : (
        <div className="flex flex-col gap-row-gap">
          <div className="flex flex-wrap items-center justify-between gap-field-gap">
            <FilterChips items={chips} value={targetFilter} onChange={setTargetFilter} ariaLabel="Filter the schedules" />
            {attention > 0 && targetFilter === "attention" && (
              <Button size="sm" onClick={() => void pauseAttentionSchedules()} disabled={busy === "attention"}>
                Pause them all
              </Button>
            )}
          </div>
          {shown.length === 0 ? (
            <EmptyState title="Nothing of this kind" action={<Button onClick={() => setTargetFilter("all")}>Show all schedules</Button>} />
          ) : (
            <ul aria-label="Schedules" className="divide-y divide-line-subtle">
              {shown.slice(0, rowWin).map((s) => (
                <ScheduleItem
                  key={s.id}
                  row={s}
                  agents={people}
                  profiles={profiles}
                  workflows={workflows}
                  tools={tools}
                  systemTaskInfo={systemTaskInfo}
                  now={now}
                  busy={busy === s.id}
                  onRunNow={() => void act(s.id, "/api/schedule/run", undefined, { success: "It starts now" })}
                  onEdit={() => setEditing(s)}
                  onToggleEnabled={() =>
                    void act(
                      s.id,
                      "/api/schedule/enable",
                      { enabled: s.enabled === false ? "true" : "false" },
                      { success: s.enabled === false ? "Schedule resumed" : "Schedule paused" },
                    )
                  }
                  onRemove={() =>
                    void act(s.id, "/api/schedule/remove", undefined, {
                      confirm: {
                        title: "Remove this schedule?",
                        message: `“${s.intent || taskOf(s, systemTaskInfo) || s.id}” is deleted for good and does not run again.`,
                        confirmLabel: "Remove",
                        danger: true,
                      },
                      success: "Schedule removed",
                    })
                  }
                />
              ))}
            </ul>
          )}
          {shown.length > rowWin && (
            <Button className="self-start" onClick={() => setRowWin((w) => w + ROW_WINDOW)}>
              Load more schedules
            </Button>
          )}
        </div>
      )}

      {fires.length > 0 && (
        <Section title="Done lately">
          <ul aria-label="Done lately" className="divide-y divide-line-subtle">
            {fires.map((f, i) => (
              <Fire key={f.correlation_id || `${f.schedule_id || "fire"}-${i}`} fire={f} agents={people} now={now} info={systemTaskInfo} />
            ))}
          </ul>
          {hasMoreFires && (
            <Button className="self-start" disabled={loadingMoreFires} onClick={() => void loadMoreFires()}>
              {loadingMoreFires ? "Loading…" : "Show older"}
            </Button>
          )}
          {firesError && <p className="text-sm text-status-bad">{firesError}</p>}
          <Disclosure summary="How each was run">
            <ul className="grid gap-1 px-field-gap text-xs text-ink-muted">
              {fires.map((f, i) => (
                <li key={i} className="break-words">
                  {moment(f.fired_unix_ms, now)}: {scheduleFireMeta(f).join(", ").replaceAll(" · ", ", ")}
                </li>
              ))}
            </ul>
          </Disclosure>
        </Section>
      )}

      <ScheduleFormDialog
        open={creating}
        onOpenChange={setCreating}
        title="New schedule"
        description="Say what should be done, who does it and when."
        onCancel={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          ui.toast("Schedule created", "success");
          void reload();
        }}
        onError={(m) => ui.toast(m, "error")}
        agents={profiles}
        workflows={workflows}
        tools={tools}
        systemTasks={systemTasks}
        systemTaskInfo={systemTaskInfo}
      />

      {editing && (
        <ScheduleFormDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          title="Edit schedule"
          onCancel={() => setEditing(null)}
          editId={editing.id}
          initialIntent={editing.intent}
          initialModel={editing.model || ""}
          initialAgent={editing.agent}
          initialTarget={
            editing.target === "workflow"
              ? "workflow"
              : editing.target === "system_task"
                ? "system_task"
                : editing.target === "tool"
                  ? "tool"
                  : "agent"
          }
          initialWorkflow={editing.workflow || ""}
          initialPayload={editing.payload === undefined ? "" : JSON.stringify(editing.payload, null, 2)}
          initialSystemTask={editing.system_task || "catalog_sync"}
          initialTool={editing.tool || ""}
          initialMode={editing.mode}
          initialIntervalSec={editing.interval_sec}
          initialAtMinutes={editing.at_minutes}
          initialEndMinutes={editing.end_minutes}
          initialDays={editing.days}
          initialTz={editing.tz}
          initialOnceAtUnix={editing.mode === "once" ? editing.next_run_unix : undefined}
          agents={profiles}
          workflows={workflows}
          tools={tools}
          systemTasks={systemTasks}
          systemTaskInfo={systemTaskInfo}
          onCreated={() => {
            setEditing(null);
            ui.toast("Schedule updated", "success");
            void reload();
          }}
          onError={(m) => ui.toast(m, "error")}
        />
      )}
    </Page>
  );
}

const TARGET_ICON = { workflow: GitFork, system_task: Settings2, tool: Wrench } as const;

/** The face of the agent that does it, or a sign that no agent does. */
function Doer({ target, agent, asleep, trouble }: { target?: string; agent?: string; asleep?: boolean; trouble?: boolean }) {
  const icon = !agent && target ? TARGET_ICON[target as keyof typeof TARGET_ICON] : undefined;
  if (icon) return <Machine icon={icon} />;
  return <Face slug={agent || "agezt"} mood={trouble ? "trouble" : asleep ? "asleep" : "idle"} size={32} />;
}

function ScheduleItem({
  row,
  agents,
  profiles,
  workflows,
  tools,
  systemTaskInfo,
  now,
  busy,
  onRunNow,
  onEdit,
  onToggleEnabled,
  onRemove,
}: {
  row: ScheduleRow;
  agents: Agents;
  profiles: ScheduleAgent[];
  workflows: ScheduleWorkflow[];
  tools: ScheduleTool[];
  systemTaskInfo: ScheduleSystemTaskInfo[];
  now: number;
  busy: boolean;
  onRunNow: () => void;
  onEdit: () => void;
  onToggleEnabled: () => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const paused = row.enabled === false;
  const reasons = scheduleAttentionReasons(row, profiles, workflows, tools, systemTaskInfo);
  const blocked = scheduleTargetHealthPassport(row, profiles, workflows, tools, systemTaskInfo).tone === "bad";
  const resumeIssue = scheduleResumeIssue(row, profiles);
  const means = taskOf(row, systemTaskInfo);
  // The daemon names an upkeep task that nobody named by its code; the label says it better.
  const named = row.intent === `System task ${row.system_task}` ? "" : row.intent;
  const task = sentence(named || means || "A task without a description");
  const last = lastTime(row.last_status);
  const nextMs = !paused && row.next_run_unix ? row.next_run_unix * 1000 : 0;
  // A task that an agent, the house agent or nobody in particular does.
  const who = row.agent || !row.target || row.target === "agent" ? agents.name(row.agent) : "";
  const label = scheduleActionTitle(row);

  return (
    <li className="py-inline">
      <div className="flex items-start gap-inline">
        <Doer target={row.target} agent={row.agent} asleep={!last || last.tone !== "accent"} trouble={blocked} />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-3 break-words text-base font-medium text-ink-primary">{task}</p>
          {means && means !== task && <p className="break-words text-sm text-ink-secondary">{means}</p>}
          <p className="text-sm text-ink-muted">
            {who ? `${who}, ${scheduleRhythm(row, now)}` : sentence(scheduleRhythm(row, now))}
          </p>
          {reasons.length > 0 && <p className="mt-0.5 break-words text-sm text-status-warn">{reasons.map((r) => `${sentence(r)}.`).join(" ")}</p>}
          {last?.tone === "bad" && row.last_error && <p className="mt-0.5 break-words text-sm text-ink-muted">{sentence(row.last_error)}</p>}
          {(paused || blocked || last) && (
            <p className="mt-field-gap flex flex-wrap gap-field-gap">
              {paused && <Badge>Paused</Badge>}
              {blocked && <Badge tone="bad">Cannot run</Badge>}
              {last && <Badge tone={last.tone}>{last.word}</Badge>}
            </p>
          )}
          {nextMs > 0 && <p className="mt-0.5 text-sm text-ink-primary sm:hidden">Next {moment(nextMs, now)}</p>}
        </div>
        {nextMs > 0 && (
          <div className="hidden shrink-0 text-right sm:block">
            <p className="text-sm font-medium text-ink-primary">{nextMs < now - 60_000 ? "Late" : sentence(distance(nextMs, now))}</p>
            <p className="text-xs text-ink-muted">{moment(nextMs, now)}</p>
          </div>
        )}
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" className="hidden sm:inline-flex" disabled={busy} onClick={onRunNow} aria-label={`Run now: ${label}`}>
            Run now
          </Button>
          <RowMenu label={`More for: ${label}`} disabled={busy}>
            <DropdownMenuItem className="sm:hidden" onSelect={onRunNow}>
              Run now
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
            <DropdownMenuItem disabled={paused && !!resumeIssue} onSelect={onToggleEnabled} title={paused ? resumeIssue || undefined : undefined}>
              {paused ? "Resume" : "Pause"}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setOpen((v) => !v)}>{open ? "Hide details" : "Details"}</DropdownMenuItem>
            <DropdownMenuItem tone="danger" onSelect={onRemove}>
              Remove
            </DropdownMenuItem>
          </RowMenu>
        </div>
      </div>
      {open && (
        <div className="mt-row-gap grid gap-field-gap rounded-xl bg-surface-sunken p-inline sm:ml-[3.125rem]">
          <DetailRow label="Has run" value={row.fires ? plural(row.fires, "time") : "Not yet"} />
          <DetailRow label="Last time" value={row.last_status && sentence(row.last_status)} />
          <DetailRow label="Model" value={row.model && <code className="font-mono">{row.model}</code>} />
          <DetailRow label="Checked" value={(row.assure ?? 0) > 0 ? `The result is checked, with up to ${plural(row.assure ?? 0, "more try", "more tries")}` : ""} />
          <DetailRow label="Made by" value={row.source === "agent" ? "An agent made this for itself" : row.source} />
          <DetailRow label="Input" value={row.payload != null && <code className="break-all font-mono">{JSON.stringify(row.payload)}</code>} />
          <DetailRow label="Schedule ID" value={<code className="break-all font-mono">{row.id}</code>} />
        </div>
      )}
    </li>
  );
}

function Fire({ fire: f, agents, now, info }: { fire: ScheduleFire; agents: Agents; now: number; info: ScheduleSystemTaskInfo[] }) {
  const last = lastTime(f.status);
  const what = f.action || f.intent || taskOf(f, info) || "A task without a description";
  return (
    <li className="flex items-start gap-inline py-row-gap">
      <Doer target={f.target} agent={f.agent} trouble={last?.tone === "bad"} />
      <div className="min-w-0 flex-1">
        {f.correlation_id ? (
          <a href={`#runs/${encodeURIComponent(f.correlation_id)}`} title="Open the run" className="line-clamp-2 break-words text-sm font-medium text-ink-primary hover:underline">
            {what}
          </a>
        ) : (
          <p className="line-clamp-2 break-words text-sm font-medium text-ink-primary">{what}</p>
        )}
        {last?.tone === "bad" && (f.error || f.reason) && <p className="break-words text-sm text-ink-muted">{sentence(f.error || f.reason || "")}</p>}
        <p className="text-xs text-ink-muted">
          {[f.agent && agents.name(f.agent), f.fired_unix_ms ? moment(f.fired_unix_ms, now) : "time not known", f.duration_ms ? `took ${took(f.duration_ms)}` : ""]
            .filter(Boolean)
            .join(", ")}
        </p>
      </div>
      {last && <Badge tone={last.tone}>{last.tone === "bad" ? "Failed" : last.word}</Badge>}
    </li>
  );
}
