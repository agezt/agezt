// Standing orders: what an agent does by itself when something happens or a time comes.
import * as React from "react";
import { MoreHorizontal, Plus, RefreshCw } from "lucide-react";
import { getJSON, postAction, postJSON, type NativeWritePath, type WritePath } from "@/app/api";
import { downloadText } from "@/app/export";
import { cn } from "@/app/utils";
import { Face } from "@/components/Face";
import { useUI, type ConfirmOptions } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/v2/dropdown-menu";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { DetailRow } from "@/components/ui/v2/rows";
import { StandingFormDialog } from "@/components/v2/automate/standing-form";
import { useAgents, useNow, type Agents } from "@/components/v2/observe/people";
import { every, listed, moment, plural, sentence } from "@/components/v2/observe/words";
import {
  STANDING_ORDER_WINDOW,
  filterStandingOrders,
  kindLabel,
  parseStandingJSON,
  standingAttentionCount,
  standingAttentionReasons,
  standingInitiativeMode,
  standingOrderName,
  standingResumeIssue,
  type StandingAgent,
  type StandingFilter,
  type StandingOrder,
  type StandingWhyEvent,
} from "@/lib/standing";
import { RowMenu } from "./parts";
import { triggerWords } from "./rhythm";

const ROW_WINDOW = STANDING_ORDER_WINDOW;

/** What the order may do without asking. */
function mayDo(o: StandingOrder): string {
  const upTo = /^L(\d)$/.exec(o.initiative?.max_trust || "")?.[1];
  switch (standingInitiativeMode(o.initiative?.mode)) {
    case "inform":
      return "Only reports, changes nothing";
    case "ask":
      return "Asks before it changes anything";
    case "act_or_ask":
      return `Acts by itself, asks when unsure${upTo ? ` (trusted up to level ${upTo})` : ""}`;
    default:
      return `Mode: ${o.initiative?.mode}`;
  }
}

export function StandingV2() {
  const ui = useUI();
  const people = useAgents();
  const now = useNow();
  const [orders, setOrders] = React.useState<StandingOrder[] | null>(null);
  const [agents, setAgents] = React.useState<StandingAgent[]>([]);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<StandingFilter>("all");
  const [rowWin, setRowWin] = React.useState(ROW_WINDOW);
  const [creating, setCreating] = React.useState(false);
  const [editing, setEditing] = React.useState<StandingOrder | null>(null);
  // The order whose details are open, with its events from the journal.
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
  async function pauseAttentionStanding() {
    const targets = (orders || []).filter(
      (o) => o.enabled && standingAttentionReasons(o, agentBySlug).length > 0,
    );
    if (targets.length === 0) {
      ui.toast("They are all paused already", "success");
      return;
    }
    const ok = await ui.confirm({
      title: `Pause ${plural(targets.length, "standing order")}?`,
      message: "The ones that cannot run, or run too often, do nothing more until you resume them.",
      confirmLabel: "Pause them",
    });
    if (!ok) return;
    setBusy("attention");
    try {
      await Promise.all(
        targets.map((o) => postAction("/api/standing/enable", { id: o.id, enabled: "false" })),
      );
      ui.toast(`Paused ${plural(targets.length, "standing order")}`, "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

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

  /** Adds every order of a file. It never replaces one: a file that is imported twice
   *  leaves two of each. */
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
        `Imported ${added} of ${plural(list.length, "standing order")}`,
        added ? "success" : "error",
      );
      void reload();
    } catch (e) {
      ui.toast(`The file could not be imported: ${(e as Error).message}`, "error");
    }
  }

  const attention = React.useMemo(() => (orders ? standingAttentionCount(orders, agentBySlug) : 0), [orders, agentBySlug]);
  const shown = React.useMemo(
    () => {
      const of = (o: StandingOrder) => Number((o.agent || "").startsWith("guardian-"));
      // What the owner ordered comes before what AGEZT's guardians brought.
      return orders ? [...filterStandingOrders(orders, filter, agentBySlug)].sort((a, b) => of(a) - of(b)) : [];
    },
    [orders, filter, agentBySlug],
  );

  const newOrder = (
    <Button variant="primary" onClick={() => setCreating(true)}>
      <Plus className="size-4" /> New order
    </Button>
  );

  return (
    <Page
      title="Standing orders"
      description="What your agents do by themselves when something happens."
      actions={
        <>
          <Button size="icon" variant="ghost" onClick={() => void reload()} disabled={loading} title="Refresh" aria-label="Refresh">
            <RefreshCw className={cn(loading && "animate-spin")} />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" aria-label="Import or export" title="Import or export">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!orders} onSelect={() => fileRef.current?.click()}>
                Import from a file
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!orders?.length} onSelect={exportOrders}>
                Export to a file
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {orders && orders.length > 0 && newOrder}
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

      {err && orders && (
        <p role="alert" className="rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
          The standing orders could not be read again ({err}). This is the list from the last time.
        </p>
      )}
      {err && !orders ? (
        <ErrorState title="The standing orders could not be read" message={err} onRetry={() => void reload()} />
      ) : !orders ? (
        <LoadingState label="standing orders" />
      ) : orders.length === 0 ? (
        <EmptyState
          title="No standing orders yet"
          description="An order says: when this happens, do that. For example: when a run fails, find out why and tell me."
          action={newOrder}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-field-gap">
            <FilterChips
              items={[
                { id: "all" as StandingFilter, label: "All", count: orders.length },
                { id: "attention" as StandingFilter, label: "Needs attention", count: attention },
              ]}
              value={filter}
              onChange={setFilter}
              ariaLabel="Filter standing orders"
            />
            {attention > 0 && filter === "attention" && (
              <Button size="sm" onClick={() => void pauseAttentionStanding()} disabled={busy === "attention"}>
                Pause them all
              </Button>
            )}
          </div>

          {shown.length === 0 ? (
            <EmptyState title="Nothing needs attention" description="Every order can run, and none runs too often." />
          ) : (
            <ul aria-label="Standing orders" className="divide-y divide-line-subtle">
              {shown.slice(0, rowWin).map((o) => (
                <OrderItem
                  key={o.id}
                  order={o}
                  people={people}
                  now={now}
                  reasons={standingAttentionReasons(o, agentBySlug)}
                  resumeIssue={standingResumeIssue(o, agentBySlug)}
                  events={history?.id === o.id ? history.events : null}
                  busy={busy === o.id}
                  onRun={() => void act(o.id, "/api/standing/fire", undefined, { success: "It starts now" })}
                  onToggle={() =>
                    void act(
                      o.id,
                      "/api/standing/enable",
                      { enabled: o.enabled ? "false" : "true" },
                      { success: o.enabled ? "Order paused" : "Order resumed" },
                    )
                  }
                  onEdit={() => setEditing(o)}
                  onDetails={() => void toggleHistory(o.id)}
                  onRemove={() =>
                    void act(o.id, "/api/standing/remove", undefined, {
                      confirm: {
                        title: "Remove this standing order?",
                        message: o.name ? `“${o.name}” is deleted for good.` : "This standing order is deleted for good.",
                        confirmLabel: "Remove",
                        danger: true,
                      },
                      success: "Standing order removed",
                    })
                  }
                />
              ))}
            </ul>
          )}

          {shown.length > rowWin && (
            <Button className="self-start" onClick={() => setRowWin((w) => w + ROW_WINDOW)}>
              Load more standing orders
            </Button>
          )}
        </>
      )}

      <StandingFormDialog
        open={creating}
        onOpenChange={setCreating}
        title="New standing order"
        description="Say when it wakes up, what it does then and which agent does it."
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
          description="What it does. When it wakes up cannot be changed here."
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

function OrderItem({
  order: o,
  people,
  now,
  reasons,
  resumeIssue,
  events,
  busy,
  onRun,
  onToggle,
  onEdit,
  onDetails,
  onRemove,
}: {
  order: StandingOrder;
  people: Agents;
  now: number;
  reasons: string[];
  resumeIssue: string;
  /** Set while the details are open. */
  events: StandingWhyEvent[] | null;
  busy: boolean;
  onRun: () => void;
  onToggle: () => void;
  onEdit: () => void;
  onDetails: () => void;
  onRemove: () => void;
}) {
  const name = standingOrderName(o);
  const triggers = o.triggers || [];
  return (
    <li className="py-inline">
      <div className="flex items-start gap-inline">
        <Face slug={o.agent || "agezt"} mood={resumeIssue ? "trouble" : o.enabled ? "idle" : "asleep"} size={36} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-field-gap text-base font-medium text-ink-primary">
            <span className="min-w-0 break-words">{name}</span>
            {!o.enabled && <Badge>Paused</Badge>}
            {resumeIssue && <Badge tone="bad">Cannot run</Badge>}
          </p>
          {o.plan && <p className="line-clamp-2 max-w-prose break-words text-sm text-ink-secondary">{o.plan}</p>}
          <p className="mt-0.5 break-words text-sm text-ink-muted">
            {people.name(o.agent)}
            {triggers.map((t, i) => {
              const { words, raw } = triggerWords(t, people.name);
              return (
                <React.Fragment key={i}>
                  {i === 0 ? ", " : " or "}
                  {words}
                  {raw && (
                    <>
                      {" "}
                      <code className="break-words font-mono text-xs">{raw}</code>
                    </>
                  )}
                </React.Fragment>
              );
            })}
            . {mayDo(o)}.
          </p>
          {reasons.length > 0 && <p className="mt-0.5 break-words text-sm text-status-warn">{reasons.map((r) => `${sentence(r)}.`).join(" ")}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" className="hidden sm:inline-flex" disabled={busy} onClick={onRun} aria-label={`Run ${name} now`}>
            Run now
          </Button>
          <RowMenu label={`More for ${name}`} disabled={busy}>
            <DropdownMenuItem className="sm:hidden" onSelect={onRun}>
              Run now
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
            <DropdownMenuItem disabled={!o.enabled && !!resumeIssue} title={o.enabled ? undefined : resumeIssue || undefined} onSelect={onToggle}>
              {o.enabled ? "Pause" : "Resume"}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onDetails}>{events ? "Hide history and details" : "History and details"}</DropdownMenuItem>
            <DropdownMenuItem tone="danger" onSelect={onRemove}>
              Remove
            </DropdownMenuItem>
          </RowMenu>
        </div>
      </div>
      {events && <OrderDetails order={o} events={events} now={now} />}
    </li>
  );
}

function OrderDetails({ order: o, events, now }: { order: StandingOrder; events: StandingWhyEvent[]; now: number }) {
  const code = (v?: string) => v && <code className="break-all font-mono">{v}</code>;
  return (
    <div className="mt-row-gap grid gap-block rounded-xl bg-surface-sunken p-inline sm:ml-[3.375rem]">
      <div>
        <h3 className="text-sm font-medium text-ink-primary">History</h3>
        {events.length === 0 ? (
          <p className="mt-1 text-sm text-ink-muted">Nothing has happened with this order yet.</p>
        ) : (
          <ol className="mt-1 grid gap-1 text-sm">
            {events.map((ev, i) => (
              <li key={ev.seq ?? i} className="flex items-baseline gap-inline">
                <span className="w-36 shrink-0 text-xs text-ink-muted">{moment(ev.ts_unix_ms, now)}</span>
                <span className="text-ink-primary">
                  {sentence(kindLabel(ev.kind))}
                  {typeof ev.payload?.action === "string" && `, ${ev.payload.action}`}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="grid gap-field-gap">
        <DetailRow label="Plan" value={o.plan} />
        <DetailRow
          label="Wakes up"
          value={
            (o.triggers || []).length > 0 &&
            code((o.triggers || []).map((t) => (t.type === "event" ? `event ${t.subject}` : `cron ${t.schedule}`)).join("\n"))
          }
        />
        <DetailRow label="Not more often than" value={(o.cooldown_sec ?? 0) > 0 ? `${every(o.cooldown_sec ?? 0).replace(/^every (?=[a-z])/, "once a ").replace(/^every /, "once in ")}` : ""} />
        <DetailRow label="Checked" value={(o.assure ?? 0) > 0 ? `The result is checked, with up to ${plural(o.assure ?? 0, "more try", "more tries")}` : ""} />
        <DetailRow label="Agent" value={code(o.agent)} />
        <DetailRow label="Mode" value={code(listed([o.initiative?.mode, o.initiative?.max_trust].filter(Boolean) as string[]))} />
        <DetailRow label="Target" value={[o.target_status, o.target_error].filter(Boolean).join(": ")} />
        <DetailRow label="Warning" value={o.frequency_warning} />
        <DetailRow label="Order ID" value={code(o.id)} />
      </div>
    </div>
  );
}
