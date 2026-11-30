// V2 Standing orders — the wake rules, as a table you can scan.
//
// WHY THIS EXISTS
//
// The legacy Standing view was a stack of CARDS, one per standing order, and
// each card carried its own inline row of badges: the state, the initiative
// mode, the assure count, the cooldown, the frequency warning, one chip per
// wake rule, the bound agent, the agent's readiness, and then a plan, an
// attention banner, a life-story toggle and a raw-fields disclosure.
//
// A card that carries eight badges is not a row. It is a paragraph with a
// border around it, and the operator cannot compare two wake rules without
// reading both of them end to end. Which one is blocked? Which two fire every
// minute? Which ones run as an agent that no longer exists? Those are
// questions a COLUMN answers and a card does not.
//
// So this is a TABLE:
//
//   - one row per wake rule, with the columns an operator scans (whether it
//     is active, what it is called, what wakes it, how much autonomy it has,
//     who it runs as, and what wants their attention);
//   - the counts on the FILTER CHIPS, so "Attention 3" is visible before the
//     operator opens the bucket;
//   - the order's life story and its raw stored fields live under ONE row
//     expansion — the card's single escape hatch, now a single expansion.
//
// THE SHARED DERIVATIONS
//
// Every count, label, refusal and frequency warning in this file comes from
// `lib/standing.ts` — the SAME functions the legacy view used, moved up out
// of `features/` so that the V2 layer can reach them without importing a
// feature (src/boundaries.test.ts, R2). There is one copy of each derivation,
// and it is the copy the legacy view still uses, so the two surfaces cannot
// drift apart.
//
// THE FORM
//
// The create/edit form is `components/v2/automate/standing-form.tsx`, and the
// legacy console page opens THAT form too (V2-3c-3) — so there is one
// implementation of the create/edit rules, not two that could drift.
import * as React from "react";
import {
  AlertTriangle,
  Anchor,
  Clock,
  Download,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";
import { getJSON, postAction, postJSON, type WritePath, type NativeWritePath } from "@/app/api";
import { downloadText } from "@/app/export";
import { cn, fmtTime } from "@/app/utils";
import { useUI, type ConfirmOptions } from "@/components/ui/feedback";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Button, Badge, type BadgeTone } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { StandingFormDialog } from "@/components/v2/automate/standing-form";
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
  STANDING_ORDER_WINDOW,
  filterStandingOrders,
  formatCooldown,
  kindLabel,
  parseStandingJSON,
  standingAgentBadge,
  standingAttentionCount,
  standingAttentionReasons,
  standingCounts,
  standingInitiativeMode,
  standingOrderName,
  standingResumeIssue,
  standingTriggerKind,
  standingTriggerLabel,
  type StandingAgent,
  type StandingFilter,
  type StandingOrder,
  type StandingWhyEvent,
} from "@/lib/standing";

/** How many standing-order rows render at once. The daemon sends the whole list. */
const ROW_WINDOW = STANDING_ORDER_WINDOW;

export function StandingV2() {
  const ui = useUI();
  const [orders, setOrders] = React.useState<StandingOrder[] | null>(null);
  const [agents, setAgents] = React.useState<StandingAgent[]>([]);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<StandingFilter>("all");
  const [rowWin, setRowWin] = React.useState(ROW_WINDOW);
  const [creating, setCreating] = React.useState(false);
  const [editing, setEditing] = React.useState<StandingOrder | null>(null);
  // The order whose life story is open, and the events the journal returned.
  const [history, setHistory] = React.useState<{ id: string; events: StandingWhyEvent[] } | null>(
    null,
  );
  const fileRef = React.useRef<HTMLInputElement>(null);

  async function reload() {
    setLoading(true);
    try {
      const [standingRes, agentRes] = await Promise.allSettled([
        getJSON("/api/standing"),
        getJSON("/api/agents"),
      ]);
      if (standingRes.status === "rejected") throw standingRes.reason;
      setOrders(standingRes.value.orders || []);
      setAgents(agentRes.status === "fulfilled" ? agentRes.value.profiles || [] : []);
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
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new filter starts from the top of its result set.
  React.useEffect(() => {
    setRowWin(ROW_WINDOW);
  }, [filter]);

  const agentBySlug = React.useMemo(
    () => new Map(agents.map((a) => [a.slug, a])),
    [agents],
  );

  /**
   * One action on one order.
   *
   * The action that ends real work (remove) is confirmed; the one that merely
   * fires a rule (run now) is not, because the operator asked for exactly that.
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
   * Pause every ENABLED order that needs attention.
   *
   * A rule that needs attention is one whose agent is missing, blocked or a
   * managed sub-agent, or whose cadence is noisy. Left alone they keep firing
   * into a wall; the operator's one-click answer is to stop them until the
   * wall is fixed.
   */
  async function pauseAttentionStanding() {
    const targets = (orders || []).filter(
      (o) => o.enabled && standingAttentionReasons(o, agentBySlug).length > 0,
    );
    if (targets.length === 0) {
      ui.toast("No enabled attention standing orders to pause", "success");
      return;
    }
    const ok = await ui.confirm({
      title: `Pause ${targets.length} attention standing order${targets.length === 1 ? "" : "s"}?`,
      message:
        "Wake rules with blocked agents or noisy cadence will stop firing until resumed.",
      confirmLabel: "Pause attention",
    });
    if (!ok) return;
    setBusy("attention");
    try {
      await Promise.all(
        targets.map((o) => postAction("/api/standing/enable", { id: o.id, enabled: "false" })),
      );
      ui.toast(
        `Paused ${targets.length} attention standing order${targets.length === 1 ? "" : "s"}`,
        "success",
      );
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  /** The order's life story, from the journal. */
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

  function exportOrders() {
    downloadText(
      "agezt-standing.json",
      JSON.stringify({ version: 1, standing: orders ?? [] }, null, 2),
      "application/json",
    );
  }

  /**
   * Restore standing orders from a file: re-add each (the daemon mints fresh
   * ids and validates). Note it ADDS — importing onto a daemon that already
   * has them creates duplicates; that is why this lives behind an explicit
   * Import action.
   */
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
      ui.toast(
        `Imported ${added}/${list.length} standing order${list.length === 1 ? "" : "s"}`,
        added ? "success" : "error",
      );
      void reload();
    } catch (e) {
      ui.toast(`Import failed: ${(e as Error).message}`, "error");
    }
  }

  const counts = React.useMemo(() => (orders ? standingCounts(orders) : null), [orders]);
  const attention = React.useMemo(
    () => (orders ? standingAttentionCount(orders, agentBySlug) : 0),
    [orders, agentBySlug],
  );
  const shown = React.useMemo(
    () => (orders ? filterStandingOrders(orders, filter, agentBySlug) : []),
    [orders, filter, agentBySlug],
  );
  const visible = React.useMemo(() => shown.slice(0, rowWin), [shown, rowWin]);

  const chips: { id: StandingFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: orders?.length ?? 0 },
    { id: "attention", label: "Attention", count: attention },
  ];

  return (
    <Page
      icon={Anchor}
      title="Standing orders"
      width="wide"
      description={
        counts
          ? `${counts.total} wake rule${counts.total === 1 ? "" : "s"} · ${counts.enabled} active · ${counts.paused} paused${
              attention > 0 ? ` · ${attention} need attention` : ""
            }`
          : undefined
      }
      actions={
        <>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCreating(true)}
            title="Create a standing order"
          >
            <Plus className="size-3.5" /> New order
          </Button>
          {attention > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void pauseAttentionStanding()}
              disabled={busy === "attention"}
              title="Pause the enabled standing orders that need attention"
            >
              <Pause className="size-3.5" /> Pause attention
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fileRef.current?.click()}
            disabled={!orders}
            title="Import standing orders from a file"
          >
            <Upload className="size-3.5" /> Import
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={exportOrders}
            disabled={!orders || orders.length === 0}
            title="Export standing orders to a file"
          >
            <Download className="size-3.5" /> Export
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={reload}
            disabled={loading}
            title="Reload"
            aria-label="Reload the standing orders"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </>
      }
    >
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
        <ErrorState
          title="The standing orders could not be read"
          message={err}
          onRetry={() => void reload()}
        />
      ) : !orders ? (
        <LoadingState label="Standing orders" />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={Anchor}
          title="No standing orders yet"
          description="Standing orders are durable wake rules, not agent identities. Create one to give the daemon something to pursue on a trigger."
        />
      ) : (
        <>
          <FilterChips
            items={chips}
            value={filter}
            onChange={setFilter}
            ariaLabel="Filter standing orders"
          />

          {shown.length === 0 ? (
            <EmptyState
              icon={AlertTriangle}
              title="No matching standing orders"
              description="Try a different filter — the counts on the chips say where the orders are."
            />
          ) : (
            <div className="overflow-hidden rounded-control border border-line-subtle bg-surface-raised">
              <Table caption="The standing orders the daemon holds. Each row is one wake rule.">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell className="w-24">Status</TableHeaderCell>
                    <TableHeaderCell>Order</TableHeaderCell>
                    <TableHeaderCell className="w-44">Wake rule</TableHeaderCell>
                    <TableHeaderCell className="w-32">Autonomy</TableHeaderCell>
                    <TableHeaderCell className="w-40">Runs as</TableHeaderCell>
                    <TableHeaderCell>Attention</TableHeaderCell>
                    <TableHeaderCell align="right" className="w-32">
                      <span className="sr-only">Actions</span>
                    </TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {visible.map((o) => {
                    const resumeIssue = standingResumeIssue(o, agentBySlug);
                    const reasons = standingAttentionReasons(o, agentBySlug);
                    const badge = o.agent ? standingAgentBadge(o.agent, agentBySlug) : null;
                    const open = history?.id === o.id;
                    return (
                      <React.Fragment key={o.id}>
                        <TableRow>
                          <TableCell>
                            <Badge tone={o.enabled ? "good" : "neutral"}>
                              {o.enabled ? "active" : "paused"}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <span className="font-medium text-ink-primary">
                              {standingOrderName(o)}
                            </span>
                            {o.plan && (
                              <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">{o.plan}</p>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-field-gap">
                              {(o.triggers || []).map((t, i) => {
                                const kind = standingTriggerKind(t);
                                return (
                                  <span
                                    key={i}
                                    className="inline-flex items-center gap-row-gap rounded-full border border-line-subtle bg-surface-raised px-field-gap py-0.5 text-xs text-ink-secondary"
                                  >
                                    {kind === "event" ? (
                                      <Zap className="size-3 text-accent" />
                                    ) : (
                                      <Clock className="size-3 text-accent" />
                                    )}
                                    {standingTriggerLabel(t)}
                                  </span>
                                );
                              })}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-field-gap">
                              {o.initiative?.mode && (
                                <Badge tone="accent">
                                  {standingInitiativeMode(o.initiative.mode)}
                                </Badge>
                              )}
                              {(o.assure ?? 0) > 0 && (
                                <Badge tone="good" title="each firing verifies completion and retries up to this many times">
                                  assured {o.assure}×
                                </Badge>
                              )}
                              {(o.cooldown_sec ?? 0) > 0 && (
                                <Badge tone="neutral" title="minimum gap between event-triggered firings">
                                  cooldown {formatCooldown(o.cooldown_sec || 0)}
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            {o.agent ? (
                              <div className="flex flex-col items-start gap-0.5">
                                <span className="text-xs text-ink-secondary">runs as {o.agent}</span>
                                {badge && (
                                  <Badge tone={badge.ok ? "good" : "bad"}>{badge.label}</Badge>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-ink-muted">no agent</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {reasons.length > 0 ? (
                              <div className="flex flex-col items-start gap-0.5">
                                {reasons.map((r) => (
                                  <span
                                    key={r}
                                    className="inline-flex items-start gap-row-gap text-xs text-status-warn"
                                  >
                                    <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                                    {r}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-ink-muted">—</span>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            <div className="flex items-center justify-end gap-row-gap">
                              <button
                                type="button"
                                onClick={() =>
                                  void act(o.id, "/api/standing/fire", undefined, {
                                    success: "Standing order fired — it's running now",
                                  })
                                }
                                disabled={busy === o.id}
                                title="Run now (fire this order immediately, ignoring its triggers)"
                                aria-label={`Run ${standingOrderName(o)} now`}
                                className="text-ink-muted transition-colors hover:text-accent disabled:opacity-50"
                              >
                                <Zap className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void act(
                                    o.id,
                                    "/api/standing/enable",
                                    { enabled: o.enabled ? "false" : "true" },
                                    { success: o.enabled ? "Order paused" : "Order resumed" },
                                  )
                                }
                                disabled={busy === o.id || (!o.enabled && !!resumeIssue)}
                                title={o.enabled ? "Pause" : resumeIssue || "Resume"}
                                aria-label={`${o.enabled ? "Pause" : "Resume"} ${standingOrderName(o)}`}
                                className="text-ink-muted transition-colors hover:text-ink-primary disabled:opacity-50"
                              >
                                {o.enabled ? (
                                  <Pause className="size-3.5" />
                                ) : (
                                  <Play className="size-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditing(o)}
                                disabled={busy === o.id}
                                title="Edit"
                                aria-label={`Edit ${standingOrderName(o)}`}
                                className="text-ink-muted transition-colors hover:text-accent disabled:opacity-50"
                              >
                                <Pencil className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void act(o.id, "/api/standing/remove", undefined, {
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
                                aria-label={`Remove ${standingOrderName(o)}`}
                                className="text-ink-muted transition-colors hover:text-status-bad disabled:opacity-50"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void toggleHistory(o.id)}
                                title="Show this order's life story from the journal"
                                className="text-xs text-accent/80 transition-colors hover:text-accent"
                              >
                                {open ? "hide history" : "history"}
                              </button>
                            </div>
                          </TableCell>
                        </TableRow>
                        {open && (
                          <TableRow>
                            <TableCell colSpan={7} className="bg-surface-sunken">
                              <StandingDetail order={o} events={history?.events ?? []} />
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    );
                  })}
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
                Load more standing orders
              </Button>
            </div>
          )}
        </>
      )}

      {/* The create/edit form: ONE implementation, shared with the legacy
          console page (V2-3c-3). */}
      <StandingFormDialog
        open={creating}
        onOpenChange={setCreating}
        title="New standing order"
        description="A durable wake rule: a cron schedule or a journal event, a plan, and the roster identity it runs as."
        onCancel={() => setCreating(false)}
        onSaved={(name) => {
          setCreating(false);
          ui.toast(`Standing order “${name}” created`, "success");
          void reload();
        }}
        onError={(m) => ui.toast(m, "error")}
        agents={agents}
      />

      {editing && (
        <StandingFormDialog
          open
          onOpenChange={(open) => !open && setEditing(null)}
          title={`Edit ${standingOrderName(editing)}`}
          description="What the rule does when it fires. Its wake rule is not editable here."
          onCancel={() => setEditing(null)}
          onSaved={(name) => {
            setEditing(null);
            ui.toast(`Standing order “${name}” updated`, "success");
            void reload();
          }}
          onError={(m) => ui.toast(m, "error")}
          editId={editing.id}
          initialName={editing.name}
          initialPlan={editing.plan}
          initialMode={editing.initiative?.mode}
          initialAgent={editing.agent}
          initialAssure={editing.assure}
          initialCooldownSec={editing.cooldown_sec}
          readonlyTriggers={editing.triggers ?? []}
          agents={agents}
        />
      )}
    </Page>
  );
}

/**
 * The row's expansion: the order's LIFE STORY and its raw stored fields.
 *
 * The legacy card had two folds — the history and the "details" — and the
 * details fold held the stored fields once, with no narration. Here both live
 * under one expansion, because a table row has one place to open.
 */
function StandingDetail({
  order,
  events,
}: {
  order: StandingOrder;
  events: StandingWhyEvent[];
}) {
  const stored: [string, string][] = [
    ["id", order.id],
    ...((order.triggers || []).length > 0
      ? ([["triggers", JSON.stringify(order.triggers)]] as [string, string][])
      : []),
    ...(order.initiative?.mode ? ([["mode", order.initiative.mode]] as [string, string][]) : []),
    ...(order.agent ? ([["agent", order.agent]] as [string, string][]) : []),
    ...((order.assure ?? 0) > 0 ? ([["assure", String(order.assure)]] as [string, string][]) : []),
    ...((order.cooldown_sec ?? 0) > 0
      ? ([["cooldown_sec", String(order.cooldown_sec)]] as [string, string][])
      : []),
    ...(order.plan ? ([["plan", order.plan]] as [string, string][]) : []),
    ...(order.target_status ? ([["target status", order.target_status]] as [string, string][]) : []),
    ...(order.target_error ? ([["target error", order.target_error]] as [string, string][]) : []),
    ...(order.frequency_warning
      ? ([["frequency warning", order.frequency_warning]] as [string, string][])
      : []),
  ];

  return (
    <div className="flex flex-col gap-block">
      <section className="flex flex-col gap-field-gap">
        <h3 className="text-xs font-medium text-ink-primary">Life story</h3>
        {events.length === 0 ? (
          <p className="text-xs text-ink-muted">no journal events for this order yet</p>
        ) : (
          <ol className="flex flex-col gap-0.5 text-xs">
            {events.map((ev, i) => (
              <li key={ev.seq ?? i} className="flex items-center gap-row-gap">
                <span className="rounded-control bg-surface-raised px-field-gap py-0.5 text-[10px] font-semibold uppercase text-accent">
                  {kindLabel(ev.kind)}
                </span>
                {typeof ev.payload?.action === "string" && (
                  <span className="text-ink-secondary">{ev.payload.action}</span>
                )}
                <span className="ml-auto font-mono text-ink-muted">{fmtTime(ev.ts_unix_ms)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="flex flex-col gap-field-gap">
        <h3 className="text-xs font-medium text-ink-primary">Stored fields</h3>
        <dl className="grid gap-row-gap text-xs sm:grid-cols-2">
          {stored.map(([key, value]) => (
            <div key={key} className="flex gap-row-gap">
              <dt className="shrink-0 text-ink-muted">{key}</dt>
              <dd className="min-w-0 break-all font-mono text-ink-secondary">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
