// page.tsx — the legacy Standing page: its own list, and the V2 form.
//
// WHY THE FORM IS NOT HERE ANYMORE (V2-3c-3)
//
// This page used to carry two forms (`NewOrderForm` and `EditOrderForm`) and
// a hand-rolled `role="dialog"` modal around each — 1,030 lines in one file.
// The forms moved to `components/v2/automate/standing-form.tsx`, on the Radix
// primitives, and the derivations they share with the list moved up to
// `lib/standing.ts`.
//
// What stays here is the LIST: the legacy console still has its own Standing
// orders row, and the strangler retires a surface when every surface that
// uses it has migrated (V2-4). What this page opens for create and edit is
// the SAME form the V2 table opens — one implementation of the create/edit
// rules, so the two surfaces cannot drift.
//
// The hand-rolled modal is gone with the forms, so the `ds.v2` ledger entry
// for this file is paid in the same slice that removed the debt.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Anchor, Clock, Download, Pause, Pencil, Play, Plus, RefreshCw, Trash2, Upload, Users, Zap } from "lucide-react";
import { getJSON, postAction, postJSON, type WritePath, type NativeWritePath } from "@/app/api";
import { cn, fmtTime } from "@/app/utils";
import { downloadText } from "@/app/export";
import { Button } from "@/components/ui/button";
import { Page } from "@/components/ui/page";
import { useUI, type ConfirmOptions } from "@/components/ui/feedback";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import { ErrorText, KeyValue } from "@/components/JsonView";
import { Disclosure } from "@/components/ui/disclosure";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { Segmented } from "@/components/ui/segmented";
import { StandingFormDialog } from "@/components/v2/automate/standing-form";
import {
  STANDING_ORDER_WINDOW,
  filterStandingOrders,
  formatCooldown,
  kindLabel,
  parseStandingJSON,
  standingAgentBadge,
  standingAttentionCount,
  standingAttentionReasons,
  standingFrequencyIssue,
  standingNeedsAttention,
  standingOrderName,
  standingResumeIssue,
  type StandingAgent,
  type StandingFilter,
  type StandingOrder,
  type StandingWhyEvent,
} from "@/lib/standing";

// Standing is the autonomy cockpit for durable wake rules. A standing order is
// not an agent identity; it binds cron or journal-event triggers to a governed
// plan and optional roster agent. Each order shows its triggers, autonomy mode
// and plan, with pause-resume / remove controls so the operator can govern what
// the daemon wakes unprompted.
export function Standing() {
  const ui = useUI();
  const [orders, setOrders] = useState<StandingOrder[] | null>(null);
  const [agents, setAgents] = useState<StandingAgent[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<StandingFilter>("all");
  const [win, setWin] = useState(STANDING_ORDER_WINDOW);

  // Reset the render window whenever the filter changes so the list starts
  // from the top of the newly-filtered set.
  useEffect(() => {
    setWin(STANDING_ORDER_WINDOW);
  }, [filter]);
  // Order life-story (M746): the order id whose journal history is shown + events.
  const [history, setHistory] = useState<{ id: string; events: StandingWhyEvent[] } | null>(null);

  async function toggleHistory(id: string) {
    if (history?.id === id) {
      setHistory(null);
      return;
    }
    try {
      const d = await getJSON("/api/standing/why", { id });
      setHistory({ id, events: d.events || [] });
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  async function reload() {
    setLoading(true);
    try {
      const [standingRes, agentRes] = await Promise.allSettled([
        getJSON("/api/standing"),
        getJSON("/api/agents"),
      ]);
      if (standingRes.status === "rejected") throw standingRes.reason;
      setOrders(standingRes.value.orders || []);
      setAgents(agentRes.status === "fulfilled" ? agentRes.value.profiles || [] : null);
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

  const enabledCount = orders?.filter((o) => o.enabled).length ?? 0;
  const agentBySlug = useMemo(() => {
    if (!agents) return null;
    return new Map(agents.map((a) => [a.slug, a]));
  }, [agents]);
  const attentionCount = orders ? standingAttentionCount(orders, agentBySlug) : 0;
  const enabledAttentionCount = orders ? orders.filter((o) => o.enabled && standingNeedsAttention(o, agentBySlug)).length : 0;
  const shownOrders = useMemo(
    () => (orders ? filterStandingOrders(orders, filter, agentBySlug) : []),
    [agentBySlug, filter, orders],
  );
  const editingOrder = useMemo(
    () => (editingId ? (orders || []).find((o) => o.id === editingId) || null : null),
    [editingId, orders],
  );
  const fileRef = useRef<HTMLInputElement>(null);

  function exportOrders() {
    downloadText("agezt-standing.json", JSON.stringify({ version: 1, standing: orders ?? [] }, null, 2), "application/json");
  }

  // Restore standing orders from a file: re-add each (the daemon mints fresh ids and
  // validates). Note it ADDS — importing onto a daemon that already has them creates
  // duplicates; that's why this lives behind an explicit Import action.
  async function importOrders(file: File) {
    try {
      const list = parseStandingJSON(await file.text());
      let added = 0;
      for (const order of list) {
        try {
          await postJSON("/api/standing/add", { order });
          added++;
        } catch {
          /* skip an order the daemon rejects; keep importing the rest */
        }
      }
      ui.toast(`Imported ${added}/${list.length} standing order${list.length === 1 ? "" : "s"}`, added ? "success" : "error");
      void reload();
    } catch (e) {
      ui.toast(`Import failed: ${(e as Error).message}`, "error");
    }
  }

  async function pauseAttentionStanding() {
    const targets = (orders || []).filter((o) => o.enabled && standingNeedsAttention(o, agentBySlug));
    if (targets.length === 0) {
      ui.toast("No enabled attention standing orders to pause", "success");
      return;
    }
    if (!(await ui.confirm({
      title: `Pause ${targets.length} attention standing order${targets.length === 1 ? "" : "s"}?`,
      message: "Wake rules with blocked agents or noisy cadence will stop firing until resumed.",
      confirmLabel: "Pause attention",
    }))) return;
    setBusy("attention");
    try {
      await Promise.all(targets.map((o) => postAction("/api/standing/enable", { id: o.id, enabled: "false" })));
      ui.toast(`Paused ${targets.length} attention standing order${targets.length === 1 ? "" : "s"}`, "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page
      icon={Anchor}
      title="Standing orders"
      width="wide"
      description={
        <>
          {orders ? `${orders.length} wake rule${orders.length === 1 ? "" : "s"}` : ""}
          {orders && orders.length > 0 && <span className="text-good"> · {enabledCount} active</span>}
          {orders && orders.length - enabledCount > 0 && ` · ${orders.length - enabledCount} paused`}
          {orders && attentionCount > 0 && (
            <span className="text-warn"> · {attentionCount} need attention</span>
          )}
          {!orders && "Persistent goals the daemon pursues on a trigger"}
        </>
      }
      actions={
        <>
            <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()} title="Import standing orders from a file">
              <Upload className="size-3.5" /> Import
            </Button>
            <Button variant="ghost" size="sm" onClick={exportOrders} disabled={!orders || orders.length === 0} title="Export standing orders to a file">
              <Download className="size-3.5" /> Export
            </Button>
            <Button size="sm" onClick={() => setShowForm(true)} title="Create a standing order">
              <Plus className="size-3.5" /> New order
            </Button>
            {attentionCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={pauseAttentionStanding}
                disabled={busy === "attention" || enabledAttentionCount === 0}
                title={enabledAttentionCount > 0 ? "Pause enabled standing orders that need attention" : "All attention standing orders are already paused"}
              >
                <Pause className="size-3.5" /> Pause attention
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={reload} disabled={loading} title="Reload">
              <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            </Button>
          </>
      }>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importOrders(f);
          e.target.value = "";
        }}
      />

      {err ? (
        <ErrorText>{err}</ErrorText>
      ) : !orders ? (
        <SkeletonList count={4} lines={2} />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={Anchor}
          title="No standing orders yet"
          hint={
            <>
              Standing orders are durable wake rules, not agent identities. Hit{" "}
              <span className="font-medium text-foreground/80">New order</span> above to create one — or use{" "}
              <code className="rounded bg-panel px-1 py-0.5">agt standing add</code>.
            </>
          }
        />
      ) : (
        <div>
          <Segmented
            ariaLabel="Filter standing orders"
            className="mb-3 flex-wrap"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all" as const, label: "All", count: orders.length },
              { value: "attention" as const, label: "Attention", count: attentionCount },
            ]}
          />
          <ul className="space-y-2">
            {shownOrders.slice(0, win).map((o) => {
              const resumeIssue = standingResumeIssue(o, agentBySlug);
              const frequencyIssue = standingFrequencyIssue(o);
              const attentionReasons = standingAttentionReasons(o, agentBySlug);
              return (
              <li key={o.id} className="glass rounded-xl p-3">
                <div className="flex items-center gap-2">
                  <Badge variant={o.enabled ? "good" : "default"}>{o.enabled ? "active" : "paused"}</Badge>
                  <span className="text-sm font-semibold">{standingOrderName(o)}</span>
                  {o.initiative?.mode && (
                    <span className="rounded bg-panel px-1.5 py-0.5 text-xs font-semibold uppercase tracking-normal text-muted">
                      {o.initiative.mode}
                    </span>
                  )}
                  {(o.assure ?? 0) > 0 && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-good/10 px-1.5 py-0.5 text-xs font-semibold text-good"
                      title={`do-it-for-sure: each firing verifies completion and retries up to ${o.assure}×`}
                    >
                      assured {o.assure}×
                    </span>
                  )}
                  {(o.cooldown_sec ?? 0) > 0 && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-panel px-1.5 py-0.5 text-xs font-semibold text-muted"
                      title="minimum gap between event-triggered firings"
                    >
                      <Clock className="size-3" />
                      cooldown {formatCooldown(o.cooldown_sec || 0)}
                    </span>
                  )}
                  {frequencyIssue && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-warn/10 px-1.5 py-0.5 text-xs font-semibold text-warn"
                      title={frequencyIssue}
                    >
                      <AlertTriangle className="size-3" />
                      frequent
                    </span>
                  )}
                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      onClick={() => act(o.id, "/api/standing/fire", undefined, { success: "Standing order fired — it's running now" })}
                      disabled={busy === o.id}
                      title="Run now (fire this order immediately, ignoring its triggers)"
                      className="text-muted transition-colors hover:text-accent disabled:opacity-50"
                    >
                      <Zap className="size-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        act(o.id, "/api/standing/enable", { enabled: o.enabled ? "false" : "true" }, {
                          success: o.enabled ? "Order paused" : "Order resumed",
                        })
                      }
                      disabled={busy === o.id || (!o.enabled && !!resumeIssue)}
                      title={o.enabled ? "Pause" : resumeIssue || "Resume"}
                      className="text-muted transition-colors hover:text-foreground disabled:opacity-50"
                    >
                      {o.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                    </button>
                    <button
                      onClick={() => setEditingId(o.id)}
                      disabled={busy === o.id}
                      title="Edit"
                      className={cn(
                        "transition-colors disabled:opacity-50",
                        editingId === o.id ? "text-accent" : "text-muted hover:text-accent",
                      )}
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        act(o.id, "/api/standing/remove", undefined, {
                          confirm: {
                            title: "Remove this standing order?",
                            message: o.name
                              ? `“${o.name}” will stop firing and be permanently deleted.`
                              : "This standing order will stop firing and be permanently deleted.",
                            confirmLabel: "Remove",
                            danger: true,
                          },
                          success: "Standing order removed",
                        })
                      }
                      disabled={busy === o.id}
                      title="Remove"
                      className="text-muted transition-colors hover:text-bad disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {(o.triggers || []).map((t, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-panel px-2 py-0.5 text-xs"
                      title={`trigger: ${t.type}`}
                    >
                      {t.type === "event" ? (
                        <Zap className="size-3 text-accent" />
                      ) : (
                        <Clock className="size-3 text-accent" />
                      )}
                      {t.type === "event" ? t.subject : t.schedule}
                    </span>
                  ))}
                </div>
                {o.agent && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-xs text-accent">
                      <Users className="size-3" />
                      runs as {o.agent}
                    </span>
                    <StandingAgentBadge agent={o.agent} agents={agentBySlug} />
                  </div>
                )}
                {attentionReasons.length > 0 && (
                  <div className="mt-1.5 flex items-start gap-1.5 rounded-md border border-warn/30 bg-warn/10 px-2 py-1.5 text-[11px] text-warn">
                    <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                    <span>{attentionReasons.join(" · ")}</span>
                  </div>
                )}
                {o.plan && <p className="mt-1.5 line-clamp-2 text-xs text-foreground/80">{o.plan}</p>}
                <div className="mt-1 flex items-center gap-3 text-xs">
                  <button onClick={() => toggleHistory(o.id)} className="text-accent/80 transition-colors hover:text-accent" title="Show this order's life story from the journal">
                    {history?.id === o.id ? "hide history" : "history"}
                  </button>
                </div>
                {history?.id === o.id && (
                  <ol className="mt-1.5 space-y-0.5 rounded-md border border-border/60 bg-panel/40 p-2 text-[11px]">
                    {history.events.length === 0 ? (
                      <li className="text-muted">no journal events for this order yet</li>
                    ) : (
                      history.events.map((ev, i) => (
                        <li key={ev.seq ?? i} className="flex items-center gap-2">
                          <span className="rounded bg-panel px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-normal text-accent">
                            {kindLabel(ev.kind)}
                          </span>
                          {typeof ev.payload?.action === "string" && (
                            <span className="text-foreground/80">{ev.payload.action as string}</span>
                          )}
                          <span className="ml-auto font-mono text-xs text-muted">{fmtTime(ev.ts_unix_ms)}</span>
                        </li>
                      ))
                    )}
                  </ol>
                )}
                {/* The card's single raw escape hatch — stored fields once, no narration. */}
                <Disclosure
                  className="mt-1"
                  summary={<span className="text-xs text-muted">details</span>}
                >
                  <div className="rounded-md border border-border/60 bg-panel/40 p-2 text-xs">
                    <KeyValue
                      pairs={(
                        [
                          ["id", <span key="id" className="font-mono">{o.id}</span>],
                          (o.triggers || []).length > 0
                            ? [
                                "triggers",
                                <span key="triggers" className="break-all font-mono">
                                  {JSON.stringify(o.triggers)}
                                </span>,
                              ]
                            : null,
                          o.initiative?.mode ? ["mode", o.initiative.mode] : null,
                          o.agent ? ["agent", o.agent] : null,
                          (o.assure ?? 0) > 0 ? ["assure", String(o.assure)] : null,
                          (o.cooldown_sec ?? 0) > 0 ? ["cooldown_sec", String(o.cooldown_sec)] : null,
                          o.plan ? ["plan", o.plan] : null,
                          o.target_status ? ["target status", o.target_status] : null,
                          o.target_error ? ["target error", o.target_error] : null,
                          o.frequency_warning ? ["frequency warning", o.frequency_warning] : null,
                        ] as ([string, ReactNode] | null)[]
                      ).filter((p): p is [string, ReactNode] => p !== null)}
                    />
                  </div>
                </Disclosure>
              </li>
              );
            })}
          </ul>
          {shownOrders.length > STANDING_ORDER_WINDOW && (
            <LoadMoreFooter
              hasMore={win < shownOrders.length}
              loadingMore={false}
              onLoadMore={() => setWin((w) => w + STANDING_ORDER_WINDOW)}
              pageSize={Math.min(STANDING_ORDER_WINDOW, Math.max(1, shownOrders.length - win))}
              label="standing orders"
            />
          )}
        </div>
      )}

      {/* The create/edit form: ONE implementation, shared with the V2 table
          (V2-3c-3). The hand-rolled modal this page used is gone with it. */}
      <StandingFormDialog
        open={showForm}
        onOpenChange={setShowForm}
        title="New standing order"
        description="A durable wake rule: a cron schedule or a journal event, a plan, and the roster identity it runs as."
        onCancel={() => setShowForm(false)}
        onSaved={(name) => {
          setShowForm(false);
          ui.toast(`Standing order “${name}” created`, "success");
          void reload();
        }}
        onError={(m) => ui.toast(m, "error")}
        agents={agents ?? []}
      />

      {editingOrder && (
        <StandingFormDialog
          open
          onOpenChange={(open) => !open && setEditingId(null)}
          title={`Edit ${standingOrderName(editingOrder)}`}
          description="What the rule does when it fires. Its wake rule is not editable here."
          onCancel={() => setEditingId(null)}
          onSaved={(name) => {
            setEditingId(null);
            ui.toast(`Standing order “${name}” updated`, "success");
            void reload();
          }}
          onError={(m) => ui.toast(m, "error")}
          editId={editingOrder.id}
          initialName={editingOrder.name}
          initialPlan={editingOrder.plan}
          initialMode={editingOrder.initiative?.mode}
          initialAgent={editingOrder.agent}
          initialAssure={editingOrder.assure}
          initialCooldownSec={editingOrder.cooldown_sec}
          readonlyTriggers={editingOrder.triggers ?? []}
          agents={agents ?? []}
        />
      )}
    </Page>
  );
}

function StandingAgentBadge({
  agent,
  agents,
}: {
  agent: string;
  agents: Map<string, StandingAgent> | null;
}) {
  const badge = standingAgentBadge(agent, agents);
  if (badge.ok) return <Badge variant="good">{badge.label}</Badge>;
  return <Badge variant="bad">{badge.label}</Badge>;
}
