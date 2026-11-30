// page.tsx — schedules page + helpers + sub-components (extracted from Schedules.tsx). Day 23 god file split.
//
// Still ~1520 satır because the sub-components stay inline (the
// page uses them; future slices can peel off nodes/panels/flow once the
// cross-import graph is mapped out).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  RefreshCw,
  Play,
  Pause,
  Trash2,
  Bot,
  Heart,
  Infinity as InfinityIcon,
  ShieldCheck,
  Plus,
  Pencil,
  Download,
  Upload,
  GitFork,
  Wrench,
  AlertTriangle,
  Zap,
} from "lucide-react";
import { getJSON, postAction, postJSON, type WritePath, type NativeWritePath } from "@/app/api";
import { downloadText } from "@/app/export";
import { cn, fmtDateTime } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { useUI, type ConfirmOptions } from "@/components/ui/feedback";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { Badge, statusVariant } from "@/components/ui/badge";
import { ErrorText, KeyValue } from "@/components/JsonView";
import { Page } from "@/components/ui/page";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useScheduleFiresPager } from "@/app/cursor-pager";
import { SectionPanel } from "@/components/ui/section-panel";
import { Segmented } from "@/components/ui/segmented";
import {
    agentLabel,
  scheduleResumeIssue,

  DUE_SOON_MS,
  FALLBACK_SYSTEM_TASKS,
  FALLBACK_SYSTEM_TASK_INFO,
  SCHEDULE_ROW_WINDOW,
  filterScheduleItems,
  parseSchedulesJSON,
  scheduleActionTitle,
  scheduleAttentionCount,
  scheduleAttentionReasons,
  scheduleCounts,
  scheduleFireMeta,
  scheduleFrequencyIssue,
  scheduleNeedsAttention,
  scheduleTargetCounts,
  scheduleTargetHealthPassport,
  scheduleTargetLabel,
  sourceTone,
  systemTaskDisplayName,
  systemTaskExecutionLabel,
  untilLabel,
} from "@/lib/schedules";
import type {
  Sched,
  ScheduleAgent,
  ScheduleFire,
  ScheduleSystemTaskInfo,
  ScheduleTargetFilter,
  ScheduleTool,
  ScheduleWorkflow,
} from "@/lib/schedules";
import { ScheduleFormDialog } from "@/components/v2/automate/schedule-form";
export function Schedules() {
  const ui = useUI();
  const [items, setItems] = useState<Sched[] | null>(null);
  const [profiles, setProfiles] = useState<ScheduleAgent[]>([]);
  const [workflows, setWorkflows] = useState<ScheduleWorkflow[]>([]);
  const [tools, setTools] = useState<ScheduleTool[]>([]);
  const [systemTasks, setSystemTasks] = useState<string[]>(FALLBACK_SYSTEM_TASKS);
  const [systemTaskInfo, setSystemTaskInfo] = useState<ScheduleSystemTaskInfo[]>(FALLBACK_SYSTEM_TASK_INFO);
  // Recent firings are cursor-paginated via useScheduleFiresPager (the hook
  // owns its own polling + live-event reload). reload() below fetches only the
  // schedules, profiles, workflows, tools, and system-task catalog — the pager
  // drives the fires list independently.
  const {
    paged: fireRows,
    loadMore: loadMoreFires,
    loadingMore: loadingMoreFires,
    moreError: firesError,
    hasMore: hasMoreFires,
  } = useScheduleFiresPager(20);
  const fires = fireRows as unknown as ScheduleFire[];
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [targetFilter, setTargetFilter] = useState<ScheduleTargetFilter>("all");
  const [rowWin, setRowWin] = useState(SCHEDULE_ROW_WINDOW);

  // Reset the render window whenever the target filter changes so a new
  // filter always starts from the top of its result set.
  useEffect(() => {
    setRowWin(SCHEDULE_ROW_WINDOW);
  }, [targetFilter]);
  // Fire-time preview (M744): the schedule id whose next fires are shown + the times.
  const [forecast, setForecast] = useState<{ id: string; times: number[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // A coarse clock so the "fires in …" countdowns stay live without refetching (M917).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  function exportSchedules() {
    downloadText("agezt-schedules.json", JSON.stringify({ version: 1, schedules: items ?? [] }, null, 2), "application/json");
  }

  // Restore schedules from a file: re-add each via schedule_add (the daemon mints
  // fresh ids and validates). ADDS — importing onto a daemon that already has them
  // creates duplicates; hence the explicit Import action.
  async function importSchedules(file: File) {
    try {
      const list = parseSchedulesJSON(await file.text());
      let added = 0;
      for (const args of list) {
        try {
          await postJSON("/api/schedule/add", args);
          added++;
        } catch {
          /* skip one the daemon rejects; keep importing the rest */
        }
      }
      ui.toast(`Imported ${added}/${list.length} schedule${list.length === 1 ? "" : "s"}`, added ? "success" : "error");
      void reload();
    } catch (e) {
      ui.toast(`Import failed: ${(e as Error).message}`, "error");
    }
  }

  async function previewFires(id: string) {
    if (forecast?.id === id) {
      setForecast(null);
      return;
    }
    try {
      const d = await getJSON("/api/schedule/test", { id, count: "5" });
      setForecast({ id, times: (d.forecasts || []).map((f) => f.unix) });
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  async function reload() {
    setLoading(true);
    try {
      const [d, a, w, t, st] = await Promise.all([
        getJSON("/api/schedules"),
        getJSON("/api/agents").catch(() => ({ profiles: [] })),
        getJSON("/api/workflows").catch(() => ({ workflows: [] })),
        getJSON("/api/tools_catalog").catch(() => ({ tools: [] })),
        getJSON("/api/schedule/system_tasks").catch(() => ({
          system_tasks: FALLBACK_SYSTEM_TASKS,
          system_task_info: FALLBACK_SYSTEM_TASK_INFO,
        })),
      ]);
      setItems(d.schedules || []);
      setProfiles(a.profiles || []);
      setWorkflows(w.workflows || []);
      setTools(t.tools || []);
      const nextSystemTasks = (st.system_tasks || []).filter(Boolean);
      setSystemTasks(nextSystemTasks.length ? nextSystemTasks : FALLBACK_SYSTEM_TASKS);
      const nextSystemTaskInfo = (st.system_task_info || []).filter((task) => task?.name);
      setSystemTaskInfo(nextSystemTaskInfo.length ? nextSystemTaskInfo : FALLBACK_SYSTEM_TASK_INFO);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    reload();
    const id = setInterval(reload, 8000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  async function pauseAttentionSchedules() {
    const targets = (items || []).filter(
      (s) => s.enabled !== false && scheduleNeedsAttention(s, profiles, workflows, tools, systemTaskInfo),
    );
    if (targets.length === 0) {
      ui.toast("No enabled attention schedules to pause", "success");
      return;
    }
    if (!(await ui.confirm({
      title: `Pause ${targets.length} attention schedule${targets.length === 1 ? "" : "s"}?`,
      message: "Schedules with missing targets, blocked agent/tool policy, or noisy cadence will stop firing until resumed.",
      confirmLabel: "Pause attention",
    }))) return;
    setBusy("attention");
    try {
      await Promise.all(targets.map((s) => postAction("/api/schedule/enable", { id: s.id, enabled: "false" })));
      ui.toast(`Paused ${targets.length} attention schedule${targets.length === 1 ? "" : "s"}`, "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const attentionCount = items ? scheduleAttentionCount(items, profiles, workflows, tools, systemTaskInfo) : 0;
  const enabledAttentionCount = items
    ? items.filter((s) => s.enabled !== false && scheduleNeedsAttention(s, profiles, workflows, tools, systemTaskInfo)).length
    : 0;
  const shownItems = useMemo(
    () => (items ? filterScheduleItems(items, targetFilter, profiles, workflows, tools, systemTaskInfo) : []),
    [items, profiles, targetFilter, tools, workflows, systemTaskInfo],
  );
  const visibleItems = useMemo(() => shownItems.slice(0, rowWin), [shownItems, rowWin]);
  const editingSchedule = useMemo(
    () => (editingId ? (items || []).find((s) => s.id === editingId) || null : null),
    [editingId, items],
  );

  return (
    <Page
      icon={CalendarClock}
      title="Schedules"
      description={(() => {
        if (!items || items.length === 0) return undefined;
        const c = scheduleCounts(items, now);
        return `${c.total} schedule${c.total === 1 ? "" : "s"} · ${c.enabled} enabled · ${c.paused} paused`;
      })()}
      width="wide"
      actions={
        <>
            <Button size="sm" onClick={() => setShowForm(true)} title="Create a schedule">
              <Plus className="size-3.5" /> New schedule
            </Button>
            {attentionCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={pauseAttentionSchedules}
                disabled={busy === "attention" || enabledAttentionCount === 0}
                title={enabledAttentionCount > 0 ? "Pause enabled schedules that need attention" : "All attention schedules are already paused"}
              >
                <Pause className="size-3.5" /> Pause attention
              </Button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-hidden="true"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importSchedules(f);
                e.target.value = "";
              }}
            />
            <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()} title="Import schedules from a file">
              <Upload className="size-3.5" /> Import
            </Button>
            <Button variant="ghost" size="sm" onClick={exportSchedules} disabled={!items || items.length === 0} title="Export schedules to a file">
              <Download className="size-3.5" /> Export
            </Button>
            <Button variant="ghost" size="sm" onClick={reload} disabled={loading} title="Reload">
              <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            </Button>
          </>
        }
      >

      {err ? (
        <ErrorText>{err}</ErrorText>
      ) : !items ? (
        <SkeletonList count={4} lines={2} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No schedules yet"
          hint={
            <>
              Hit <span className="font-medium text-foreground/80">New schedule</span> above to add one — the agent can
              also schedule its own future work with the <code className="rounded bg-panel px-1 py-0.5">schedule</code> tool.
            </>
          }
        />
      ) : (
        <div>
          {(() => {
            const targets = scheduleTargetCounts(items);
            const attention = scheduleAttentionCount(items, profiles, workflows, tools, systemTaskInfo);
            const filters: { id: ScheduleTargetFilter; label: string; icon: typeof Bot; count: number }[] = [
              { id: "all", label: "All", icon: CalendarClock, count: items.length },
              { id: "attention", label: "Attention", icon: AlertTriangle, count: attention },
              { id: "agent", label: "Agent", icon: Bot, count: targets.agent },
              { id: "workflow", label: "Workflow", icon: GitFork, count: targets.workflow },
              { id: "system_task", label: "System task", icon: RefreshCw, count: targets.systemTask },
              { id: "tool", label: "Tool", icon: Wrench, count: targets.tool },
            ];
            return (
              <Segmented
                ariaLabel="Filter schedules by target"
                className="flex-wrap"
                value={targetFilter}
                onChange={setTargetFilter}
                options={filters.map((f) => ({ value: f.id, label: f.label, icon: f.icon, count: f.count }))}
              />
            );
          })()}
          {fires.length > 0 && (
            <SectionPanel
              icon={Zap}
              title="Recent firings"
              status={`${fires.length} event${fires.length === 1 ? "" : "s"}`}
            >
              <div className="grid gap-1.5 md:grid-cols-2">
                {fires.map((f, idx) => (
                  <div
                    key={f.correlation_id || `${f.schedule_id || "fire"}-${idx}`}
                    className="flex min-w-0 items-start gap-2 rounded-md bg-background/45 px-2 py-1.5 text-xs"
                  >
                    <Badge variant={statusVariant(f.status || "")}>{f.status || "fired"}</Badge>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-foreground/85">{f.action || f.intent || f.schedule_id || f.correlation_id || "Scheduled job"}</div>
                      <div className="truncate text-xs text-muted">
                        {f.fired_unix_ms ? fmtDateTime(f.fired_unix_ms) : "time unknown"}
                      </div>
                      <div className="truncate text-xs text-muted/85">
                        {scheduleFireMeta(f).join(" · ")}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <LoadMoreFooter
                hasMore={hasMoreFires}
                loadingMore={loadingMoreFires}
                moreError={firesError}
                onLoadMore={loadMoreFires}
                pageSize={20}
                label="firings"
              />
            </SectionPanel>
          )}
          {shownItems.length === 0 ? (
            <EmptyState icon={CalendarClock} title="No matching schedules" hint="Try a different target filter." />
          ) : (
          <ul className="space-y-2">
            {visibleItems.map((s) => {
              const resumeIssue = scheduleResumeIssue(s, profiles);
              const targetLabel = scheduleTargetLabel(s);
              const actionTitle = scheduleActionTitle(s);
              const frequencyIssue = scheduleFrequencyIssue(s, systemTaskInfo, profiles);
              const targetHealth = scheduleTargetHealthPassport(s, profiles, workflows, tools, systemTaskInfo);
              const attentionReasons = scheduleAttentionReasons(s, profiles, workflows, tools, systemTaskInfo);
              return (
              <li key={s.id} className="glass rounded-xl p-3">
                <div className="flex items-center gap-2">
                  <Badge>
                    {s.mode === "continuous" && <InfinityIcon className="mr-1 inline size-3 align-[-1px]" />}
                    {s.cadence || s.mode || "?"}
                  </Badge>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-normal",
                      sourceTone(s.source),
                    )}
                    title={`source: ${s.source || "?"}`}
                  >
                    {s.source === "agent" && <Bot className="size-3" />}
                    {s.source || "?"}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-panel px-1.5 py-0.5 text-xs font-semibold text-foreground/75" title={`job target: ${targetLabel}`}>
                    {targetLabel}
                  </span>
                  {s.mode === "continuous" && s.enabled !== false && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-bad/10 px-1.5 py-0.5 text-xs font-semibold text-bad"
                      title={`alive — ${s.fires ?? 0} cycle${s.fires === 1 ? "" : "s"} completed`}
                    >
                      <Heart className="size-3 animate-pulse fill-current" />
                      {s.fires ?? 0}
                    </span>
                  )}
                  {(s.assure ?? 0) > 0 && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-good/10 px-1.5 py-0.5 text-xs font-semibold text-good"
                      title={`do-it-for-sure: each firing verifies completion and retries up to ${s.assure}×`}
                    >
                      <ShieldCheck className="size-3" />
                      assured {s.assure}×
                    </span>
                  )}
                  {s.enabled === false && <span className="text-xs text-muted">(paused)</span>}
                  {s.agent && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-1.5 py-0.5 text-xs font-semibold text-accent" title={`runs as ${s.agent}`}>
                        <Bot className="size-3" />
                        {agentLabel(profiles, s.agent)}
                      </span>
                      <ScheduleAgentStateBadge issue={resumeIssue} />
                    </span>
                  )}
                  {s.target === "workflow" && s.workflow && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-good/10 px-1.5 py-0.5 text-xs font-semibold text-good" title={`runs workflow ${s.workflow}`}>
                      <GitFork className="size-3" />
                      {s.workflow}
                    </span>
                  )}
                  {s.target === "system_task" && s.system_task && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-panel px-1.5 py-0.5 text-xs font-semibold text-muted"
                      title={`runs system task ${s.system_task} · ${systemTaskExecutionLabel(systemTaskInfo.find((task) => task.name === s.system_task))}`}
                    >
                      <RefreshCw className="size-3" />
                      {systemTaskDisplayName(s.system_task, systemTaskInfo)}
                    </span>
                  )}
                  {s.target === "tool" && s.tool && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-warn/10 px-1.5 py-0.5 text-xs font-semibold text-warn" title={`runs tool ${s.tool}`}>
                      <Wrench className="size-3" />
                      {s.tool}
                    </span>
                  )}
                  {s.model && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-panel px-1.5 py-0.5 font-mono text-xs font-semibold text-muted" title={`model override: ${s.model}`}>
                      model {s.model}
                    </span>
                  )}
                  {s.last_status && <Badge variant={statusVariant(s.last_status)}>{s.last_status}</Badge>}
                  {frequencyIssue && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-warn/10 px-1.5 py-0.5 text-xs font-semibold text-warn"
                      title={frequencyIssue}
                    >
                      <AlertTriangle className="size-3" />
                      frequent
                    </span>
                  )}
                  {targetHealth.tone === "bad" && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-bad/10 px-1.5 py-0.5 text-xs font-semibold text-bad"
                      title={targetHealth.detail}
                    >
                      <AlertTriangle className="size-3" />
                      target
                    </span>
                  )}
                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      onClick={() => act(s.id, "/api/schedule/run", undefined, { success: "Schedule triggered" })}
                      disabled={busy === s.id}
                      title="Run now"
                      className="text-muted transition-colors hover:text-accent disabled:opacity-50"
                    >
                      <Play className="size-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        act(s.id, "/api/schedule/enable", { enabled: s.enabled === false ? "true" : "false" }, {
                          success: s.enabled === false ? "Schedule resumed" : "Schedule paused",
                        })
                      }
                      disabled={busy === s.id || (s.enabled === false && !!resumeIssue)}
                      title={s.enabled === false ? resumeIssue || "Resume" : "Pause"}
                      className="text-muted transition-colors hover:text-foreground disabled:opacity-50"
                    >
                      {s.enabled === false ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
                    </button>
                    <button
                      onClick={() => setEditingId(s.id)}
                      disabled={busy === s.id}
                      title="Edit"
                      className={cn(
                        "transition-colors disabled:opacity-50",
                        editingId === s.id ? "text-accent" : "text-muted hover:text-accent",
                      )}
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        act(s.id, "/api/schedule/remove", undefined, {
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
                      disabled={busy === s.id}
                      title="Remove"
                      className="text-muted transition-colors hover:text-bad disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
                <div className="mt-1.5 text-sm font-medium">{actionTitle}</div>
                {s.intent && actionTitle !== s.intent && (
                  <div className="mt-0.5 text-sm text-muted">label: {s.intent}</div>
                )}
                {attentionReasons.length > 0 && (
                  <div className="mt-1.5 flex items-start gap-1.5 rounded-md border border-warn/30 bg-warn/10 px-2 py-1.5 text-sm text-warn">
                    <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                    <span>{attentionReasons.join(" · ")}</span>
                  </div>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                  {s.enabled !== false && s.next_run_unix ? (
                    <span className="inline-flex items-center gap-1">
                      next {fmtDateTime(s.next_run_unix * 1000)}
                      <span
                        className={cn(
                          "rounded px-1 py-0.5 font-semibold tabular-nums",
                          s.next_run_unix * 1000 - now <= DUE_SOON_MS ? "bg-accent/15 text-accent" : "bg-panel",
                        )}
                      >
                        {untilLabel(s.next_run_unix * 1000, now)}
                      </span>
                    </span>
                  ) : null}
                  {s.mode !== "continuous" && (s.fires ?? 0) > 0 && (
                    <span>{s.fires} run{s.fires === 1 ? "" : "s"}</span>
                  )}
                  {s.mode !== "continuous" && (
                    <button onClick={() => previewFires(s.id)} className="text-accent/80 transition-colors hover:text-accent" title="Preview the next fire times">
                      {forecast?.id === s.id ? "hide fires" : "next fires"}
                    </button>
                  )}
                </div>
                {forecast?.id === s.id && (
                  <ol className="mt-1.5 space-y-0.5 rounded-md border border-border/60 bg-panel/40 p-2 text-sm">
                    {forecast.times.length === 0 ? (
                      <li className="text-muted">no upcoming fires (paused, past one-shot, or no matching times)</li>
                    ) : (
                      forecast.times.map((t, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <span className="w-4 text-right tabular-nums text-muted">{i + 1}.</span>
                          <span className="text-foreground/85">{fmtDateTime(t * 1000)}</span>
                        </li>
                      ))
                    )}
                  </ol>
                )}
                {/* The row's single raw escape hatch — stored fields once, no narration. */}
                <Disclosure
                  className="mt-1"
                  summary={<span className="text-xs text-muted">details</span>}
                >
                  <div className="rounded-md border border-border/60 bg-panel/40 p-2 text-xs">
                    <KeyValue
                      pairs={(
                        [
                          ["id", <span key="id" className="font-mono">{s.id}</span>],
                          ["cadence", s.cadence || s.mode || "—"],
                          ["source", s.source || "—"],
                          s.executor ? ["executor", s.executor] : null,
                          s.uses_llm !== undefined ? ["LLM", s.uses_llm ? "yes" : "no"] : null,
                          s.model ? ["model", <span key="model" className="font-mono">{s.model}</span>] : null,
                          s.payload !== undefined && s.payload !== null
                            ? [
                                "payload",
                                <span key="payload" className="break-all font-mono">
                                  {JSON.stringify(s.payload)}
                                </span>,
                              ]
                            : null,
                        ] as ([string, React.ReactNode] | null)[]
                      ).filter((p): p is [string, React.ReactNode] => p !== null)}
                    />
                  </div>
                </Disclosure>
              </li>
              );
            })}
          </ul>
          )}
          {shownItems.length > SCHEDULE_ROW_WINDOW && (
            <LoadMoreFooter
              hasMore={rowWin < shownItems.length}
              loadingMore={false}
              onLoadMore={() => setRowWin((w) => w + SCHEDULE_ROW_WINDOW)}
              pageSize={Math.min(SCHEDULE_ROW_WINDOW, Math.max(1, shownItems.length - rowWin))}
              label="schedules"
            />
          )}
        </div>
      )}

      {/* The create/edit form is the V2 form (V2-3c-2): one implementation,
          shared with the V2 Schedules table. The legacy page keeps its own
          list — it is a surface, not a form. */}
      <ScheduleFormDialog
        open={showForm}
        onOpenChange={setShowForm}
        title="New schedule"
        description="A cron-like job the daemon runs: an agent wake, a workflow, a system task, or a typed tool call."
        onCancel={() => setShowForm(false)}
        onCreated={() => {
          setShowForm(false);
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

      {editingSchedule && (
        <ScheduleFormDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditingId(null);
          }}
          title={`Edit ${editingSchedule.intent || editingSchedule.id}`}
          onCancel={() => setEditingId(null)}
          editId={editingSchedule.id}
          initialIntent={editingSchedule.intent}
          initialModel={editingSchedule.model || ""}
          initialAgent={editingSchedule.agent}
          initialTarget={
            editingSchedule.target === "workflow"
              ? "workflow"
              : editingSchedule.target === "system_task"
                ? "system_task"
                : editingSchedule.target === "tool"
                  ? "tool"
                  : "agent"
          }
          initialWorkflow={editingSchedule.workflow || ""}
          initialPayload={
            editingSchedule.payload === undefined ? "" : JSON.stringify(editingSchedule.payload, null, 2)
          }
          initialSystemTask={editingSchedule.system_task || "catalog_sync"}
          initialTool={editingSchedule.tool || ""}
          initialMode={editingSchedule.mode}
          initialIntervalSec={editingSchedule.interval_sec}
          initialAtMinutes={editingSchedule.at_minutes}
          initialEndMinutes={editingSchedule.end_minutes}
          initialDays={editingSchedule.days}
          initialTz={editingSchedule.tz}
          initialOnceAtUnix={editingSchedule.mode === "once" ? editingSchedule.next_run_unix : undefined}
          agents={profiles}
          workflows={workflows}
          tools={tools}
          systemTasks={systemTasks}
          systemTaskInfo={systemTaskInfo}
          onCreated={() => {
            setEditingId(null);
            ui.toast("Schedule updated", "success");
            void reload();
          }}
          onError={(m) => ui.toast(m, "error")}
        />
      )}
    </Page>
  );
}


function ScheduleAgentStateBadge({ issue }: { issue: string }) {
  if (!issue) return <Badge variant="good">agent ready</Badge>;
  return <Badge variant="bad">{issue.replace(/^agent\s+\S+\s+/, "")}</Badge>;
}