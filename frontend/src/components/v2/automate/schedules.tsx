// V2 Schedules — the trigger fleet, as a table you can scan.
//
// WHY THIS EXISTS
//
// The legacy Schedules view was a stack of CARDS, one per schedule, and each
// card carried its own inline row of badges: the cadence, the source, the
// target, the agent, the workflow, the tool, the model, the assure count, the
// last status, the frequency warning, the target health, the next-fire
// countdown, the fire preview, and the raw-fields disclosure.
//
// A card that carries twelve badges is not a row. It is a paragraph with a
// border around it, and the operator cannot compare two schedules without
// reading both of them end to end. Which one fires soonest? Which two are
// blocked? Which ones did the agent arm for itself? Those are questions a
// COLUMN answers and a card does not.
//
// So this is a TABLE:
//
//   - one row per schedule, with the columns an operator scans (whether it is
//     active, what it does, how often, what it runs, when it fires next, how
//     it last went);
//   - the counts on the FILTER CHIPS, so "Attention 3" is visible before the
//     operator opens the bucket;
//   - the schedule's own details are NOT a link to nowhere: this slice is the
//     list, and the create/edit form lands in V2-3c-2.
//
// THE SHARED DERIVATIONS
//
// Every count, label, health passport and attention reason in this file comes
// from `lib/schedules.ts` — the SAME functions the legacy view used, moved up
// out of `features/` so that the V2 layer can reach them without importing a
// feature (src/boundaries.test.ts, R2). There is one copy of each derivation,
// and it is the copy the legacy view still uses, so the two surfaces cannot
// drift apart.
//
// WHAT IS NOT HERE YET
//
// New schedule / Edit. The form is V2-3c-2: it is a 596-line legacy form with
// its own hand-rolled dialog, and a form is not a field on a list. The actions
// that do NOT need the form — run now, pause/resume, remove — are all here.
import * as React from "react";
import {
  AlertTriangle,
  CalendarClock,
  Infinity as InfinityIcon,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Zap,
} from "lucide-react";
import { getJSON, postAction, type WritePath, type NativeWritePath } from "@/app/api";
import { useScheduleFiresPager } from "@/app/cursor-pager";
import { cn, fmtDateTime } from "@/app/utils";
import { useUI, type ConfirmOptions } from "@/components/ui/feedback";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Button, Badge, type BadgeTone } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { ScheduleFormDialog } from "@/components/v2/automate/schedule-form";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import {
  DUE_SOON_MS,
  FALLBACK_SYSTEM_TASK_INFO,
  FALLBACK_SYSTEM_TASKS,
  SCHEDULE_ROW_WINDOW,
  agentLabel,
  filterScheduleItems,
  scheduleActionTitle,
  scheduleAttentionCount,
  scheduleAttentionReasons,
  scheduleCounts,
  scheduleFireMeta,
  scheduleNeedsAttention,
  scheduleResumeIssue,
  scheduleTargetCounts,
  scheduleTargetHealthPassport,
  scheduleTargetLabel,
  systemTaskDisplayName,
  untilLabel,
  type Sched,
  type ScheduleAgent,
  type ScheduleFire,
  type ScheduleSystemTaskInfo,
  type ScheduleTargetFilter,
  type ScheduleTool,
  type ScheduleWorkflow,
} from "@/lib/schedules";

/**
 * The schedule row, as this table prints it.
 *
 * A NARROWING of the daemon's own schedule row — the fields this table reads,
 * taken from `lib/schedules.ts` (which is itself a narrowing of the generated
 * catalog) — not a hand-written copy. A renamed daemon field is a compile
 * error here instead of a column that silently goes blank.
 */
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
  | "fires"
  | "assure"
>;

/** How many schedule rows render at once. The daemon sends the whole list. */
const ROW_WINDOW = SCHEDULE_ROW_WINDOW;

/** How many recent firings the pager holds. */
const FIRE_PAGE_SIZE = 20;

/** The status word, and the tone it reads as. */
function statusTone(status: string | undefined): BadgeTone {
  switch ((status || "").toLowerCase()) {
    case "ok":
    case "success":
    case "succeeded":
    case "completed":
      return "good";
    case "error":
    case "failed":
    case "failure":
      return "bad";
    case "running":
    case "started":
      return "accent";
    default:
      return "neutral";
  }
}

export function SchedulesV2() {
  const ui = useUI();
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
  // A coarse clock, so the "fires in …" countdown stays live without a refetch.
  const [now, setNow] = React.useState(() => Date.now());
  // The create/edit form (V2-3c-2): ONE form, shared with the legacy console.
  const [creating, setCreating] = React.useState(false);
  const [editing, setEditing] = React.useState<ScheduleRow | null>(null);

  // The recent firings are cursor-paginated by their own pager — the schedule
  // list and the fire history are two different things, and one fetch of
  // `/api/schedules` says nothing about what fired.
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

  /**
   * One action on one schedule.
   *
   * The actions that end or change real work (remove) are confirmed; the ones
   * that merely fire a job (run now) are not, because the operator asked for
   * exactly that.
   */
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

  /**
   * Pause every ENABLED schedule that needs attention.
   *
   * A schedule that needs attention is one whose target is missing or blocked,
   * or whose cadence is noisy. Left alone they keep firing into a wall; the
   * operator's one-click answer is to stop them until the wall is fixed.
   */
  async function pauseAttentionSchedules() {
    const targets = (items || []).filter(
      (s) =>
        s.enabled !== false &&
        scheduleNeedsAttention(s, profiles, workflows, tools, systemTaskInfo),
    );
    if (targets.length === 0) {
      ui.toast("No enabled attention schedules to pause", "success");
      return;
    }
    const ok = await ui.confirm({
      title: `Pause ${targets.length} attention schedule${targets.length === 1 ? "" : "s"}?`,
      message:
        "Schedules with missing targets, blocked agent/tool policy, or noisy cadence will stop firing until resumed.",
      confirmLabel: "Pause them",
    });
    if (!ok) return;
    setBusy("attention");
    try {
      await Promise.all(
        targets.map((s) => postAction("/api/schedule/enable", { id: s.id, enabled: "false" })),
      );
      ui.toast(
        `Paused ${targets.length} attention schedule${targets.length === 1 ? "" : "s"}`,
        "success",
      );
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const counts = React.useMemo(
    () => (items ? scheduleCounts(items, now) : null),
    [items, now],
  );
  const targets = React.useMemo(() => (items ? scheduleTargetCounts(items) : null), [items]);
  const attention = React.useMemo(
    () =>
      items ? scheduleAttentionCount(items, profiles, workflows, tools, systemTaskInfo) : 0,
    [items, profiles, workflows, tools, systemTaskInfo],
  );
  const shown = React.useMemo(
    () =>
      items
        ? filterScheduleItems(items, targetFilter, profiles, workflows, tools, systemTaskInfo)
        : [],
    [items, targetFilter, profiles, workflows, tools, systemTaskInfo],
  );
  const visible = React.useMemo(() => shown.slice(0, rowWin), [shown, rowWin]);

  const chips: { id: ScheduleTargetFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: items?.length ?? 0 },
    { id: "attention", label: "Attention", count: attention },
    { id: "agent", label: "Agent", count: targets?.agent ?? 0 },
    { id: "workflow", label: "Workflow", count: targets?.workflow ?? 0 },
    { id: "system_task", label: "System task", count: targets?.systemTask ?? 0 },
    { id: "tool", label: "Tool", count: targets?.tool ?? 0 },
  ];

  return (
    <Page
      icon={CalendarClock}
      title="Schedules"
      description={
        counts
          ? `${counts.total} schedule${counts.total === 1 ? "" : "s"} · ${counts.enabled} enabled · ${counts.paused} paused`
          : undefined
      }
      width="wide"
      actions={
        <>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCreating(true)}
            title="Create a schedule"
          >
            <Plus className="size-3.5" /> New schedule
          </Button>
          {attention > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void pauseAttentionSchedules()}
              disabled={busy === "attention"}
              title="Pause the enabled schedules that need attention"
            >
              <Pause className="size-3.5" /> Pause attention
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={reload}
            disabled={loading}
            title="Reload"
            aria-label="Reload the schedule list"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </>
      }
    >
      {err ? (
        <ErrorState
          title="The schedule list could not be read"
          message={err}
          onRetry={() => void reload()}
        />
      ) : !items ? (
        <LoadingState label="Schedules" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No schedules yet"
          description="Every cron-like job the daemon holds shows up here — the ones it arms for itself included."
        />
      ) : (
        <>
          <FilterChips
            items={chips}
            value={targetFilter}
            onChange={setTargetFilter}
            ariaLabel="Filter schedules by target"
          />

          {fires.length > 0 && (
            <section className="flex flex-col gap-field-gap">
              <h2 className="text-sm font-semibold text-ink-primary">Recent firings</h2>
              <div className="overflow-hidden rounded-control border border-line-subtle bg-surface-raised">
                <Table caption="The schedule firings the daemon has recorded, most recent first.">
                  <TableHead>
                    <TableHeaderRow>
                      <TableHeaderCell className="w-24">Status</TableHeaderCell>
                      <TableHeaderCell>Action</TableHeaderCell>
                      <TableHeaderCell className="w-40">When</TableHeaderCell>
                      <TableHeaderCell>Details</TableHeaderCell>
                    </TableHeaderRow>
                  </TableHead>
                  <TableBody>
                    {fires.map((f, idx) => (
                      <TableRow key={f.correlation_id || `${f.schedule_id || "fire"}-${idx}`}>
                        <TableCell>
                          <Badge tone={statusTone(f.status)}>{f.status || "fired"}</Badge>
                        </TableCell>
                        <TableCell>
                          {f.action || f.intent || f.schedule_id || f.correlation_id || "Scheduled job"}
                        </TableCell>
                        <TableCell mono className="text-ink-muted">
                          {f.fired_unix_ms ? fmtDateTime(f.fired_unix_ms) : "time unknown"}
                        </TableCell>
                        <TableCell className="text-xs text-ink-muted">
                          {scheduleFireMeta(f).join(" · ")}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {hasMoreFires && (
                <div className="flex items-center gap-field-gap">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={loadingMoreFires}
                    onClick={() => void loadMoreFires()}
                  >
                    {loadingMoreFires ? "Loading…" : "Load more firings"}
                  </Button>
                  {firesError && <span className="text-xs text-status-bad">{firesError}</span>}
                </div>
              )}
            </section>
          )}

          {shown.length === 0 ? (
            <EmptyState
              icon={AlertTriangle}
              title="No matching schedules"
              description="Try a different filter — the counts on the chips say where the schedules are."
            />
          ) : (
            <div className="overflow-hidden rounded-control border border-line-subtle bg-surface-raised">
              <Table caption="The schedules the daemon holds. Each row is one job.">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell className="w-28">Status</TableHeaderCell>
                    <TableHeaderCell>Schedule</TableHeaderCell>
                    <TableHeaderCell className="w-32">Cadence</TableHeaderCell>
                    <TableHeaderCell className="w-44">Target</TableHeaderCell>
                    <TableHeaderCell className="w-36">Next fire</TableHeaderCell>
                    <TableHeaderCell className="w-28">Last</TableHeaderCell>
                    <TableHeaderCell align="right" className="w-28">
                      <span className="sr-only">Actions</span>
                    </TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {visible.map((s) => (
                    <ScheduleRowView
                      key={s.id}
                      row={s}
                      profiles={profiles}
                      workflows={workflows}
                      tools={tools}
                      systemTaskInfo={systemTaskInfo}
                      now={now}
                      busy={busy === s.id}
                      onRunNow={() =>
                        void act(s.id, "/api/schedule/run", undefined, { success: "Schedule triggered" })
                      }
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
                            message: s.intent
                              ? `“${s.intent}” will stop firing and be permanently deleted.`
                              : "This schedule will stop firing and be permanently deleted.",
                            confirmLabel: "Remove",
                            danger: true,
                          },
                          success: "Schedule removed",
                        })
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {shown.length > rowWin && (
            <div className="flex items-center justify-center gap-field-gap">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRowWin((w) => w + ROW_WINDOW)}
              >
                Load more schedules
              </Button>
            </div>
          )}
        </>
      )}

      {/* The create/edit form: ONE implementation, shared with the legacy
          console page (V2-3c-2). */}
      <ScheduleFormDialog
        open={creating}
        onOpenChange={setCreating}
        title="New schedule"
        description="A cron-like job the daemon runs: an agent wake, a workflow, a system task, or a typed tool call."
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
          title={`Edit ${editing.intent || editing.id}`}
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

/**
 * One schedule, as a row.
 *
 * The row carries what the operator compares — is it active, what does it do,
 * how often, what does it run, when does it fire, how did it last go — and the
 * three actions that need no form.
 */
function ScheduleRowView({
  row,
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
  const paused = row.enabled === false;
  const attentionReasons = scheduleAttentionReasons(
    row,
    profiles,
    workflows,
    tools,
    systemTaskInfo,
  );
  const health = scheduleTargetHealthPassport(row, profiles, workflows, tools, systemTaskInfo);
  const resumeIssue = scheduleResumeIssue(row, profiles);
  const title = scheduleActionTitle(row);
  const nextMs = row.next_run_unix ? row.next_run_unix * 1000 : 0;
  const dueSoon = !!nextMs && nextMs - now <= DUE_SOON_MS;

  // The target, named. A schedule that runs a workflow says which workflow; a
  // schedule that wakes an agent says which agent.
  const target =
    row.target === "workflow"
      ? row.workflow || "workflow"
      : row.target === "system_task"
        ? systemTaskDisplayName(row.system_task, systemTaskInfo)
        : row.target === "tool"
          ? row.tool || "tool"
          : row.agent
            ? agentLabel(profiles, row.agent)
            : scheduleTargetLabel(row);

  return (
    <TableRow>
      <TableCell>
        <div className="flex flex-wrap items-center gap-row-gap">
          <Badge tone={paused ? "neutral" : "good"}>{paused ? "paused" : "active"}</Badge>
          {attentionReasons.length > 0 && <Badge tone="warn">attention</Badge>}
          {health.tone === "bad" && <Badge tone="bad">blocked</Badge>}
        </div>
        {attentionReasons.length > 0 && (
          <p className="mt-1 max-w-[30rem] text-[11px] leading-tight text-status-warn">
            {attentionReasons.join(" · ")}
          </p>
        )}
      </TableCell>

      <TableCell>
        <div className="font-medium text-ink-primary">{title}</div>
        {row.intent && title !== row.intent && (
          <div className="truncate text-xs text-ink-muted">{row.intent}</div>
        )}
        {row.source === "agent" && (
          <div className="mt-0.5 text-[11px] text-accent">armed by the agent</div>
        )}
      </TableCell>

      <TableCell>
        <div className="flex flex-wrap items-center gap-row-gap">
          <Badge>{row.cadence || row.mode || "?"}</Badge>
          {row.mode === "continuous" && (
            <InfinityIcon className="size-3 text-accent" aria-label="continuous" />
          )}
          {(row.assure ?? 0) > 0 && <Badge tone="info">assured {row.assure}×</Badge>}
        </div>
      </TableCell>

      <TableCell>
        <div className="truncate text-ink-primary" title={health.detail}>
          {target}
        </div>
        {row.model && (
          <div className="truncate font-mono text-[11px] text-ink-muted">model {row.model}</div>
        )}
      </TableCell>

      <TableCell>
        {paused || !nextMs ? (
          <span className="text-ink-muted">—</span>
        ) : (
          <>
            <div className="mono text-xs">{fmtDateTime(nextMs)}</div>
            <div className={cn("text-[11px]", dueSoon ? "text-accent" : "text-ink-muted")}>
              {untilLabel(nextMs, now)}
            </div>
          </>
        )}
      </TableCell>

      <TableCell>
        {row.last_status ? (
          <Badge tone={statusTone(row.last_status)}>{row.last_status}</Badge>
        ) : (
          <span className="text-ink-muted">—</span>
        )}
        {(row.fires ?? 0) > 0 && (
          <div className="text-[11px] text-ink-muted">
            {row.fires} run{row.fires === 1 ? "" : "s"}
          </div>
        )}
      </TableCell>

      <TableCell align="right">
        <div className="flex items-center justify-end gap-row-gap">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onRunNow}
            title="Run now"
            aria-label={`Run this schedule now: ${title}`}
          >
            <Play className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || (paused && !!resumeIssue)}
            onClick={onToggleEnabled}
            title={paused ? resumeIssue || "Resume" : "Pause"}
            aria-label={paused ? `Resume this schedule: ${title}` : `Pause this schedule: ${title}`}
          >
            {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onEdit}
            title="Edit"
            aria-label={`Edit this schedule: ${title}`}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={busy}
            onClick={onRemove}
            title="Remove"
            aria-label={`Remove this schedule: ${title}`}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
