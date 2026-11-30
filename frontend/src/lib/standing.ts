// The Standing orders view's data model and derivations: the wire shapes the
// standing endpoints return, and the pure functions that turn them into what
// the console shows — counts, labels, attention reasons, the resume refusal,
// the frequency guard, filters, and the import normaliser.
//
// WHY IT LIVES IN `lib/` AND NOT IN `features/` (V2-3c-3)
//
// The V2 layer may not import a feature (src/boundaries.test.ts, R2): the
// strangler moves a surface onto `components/v2/**`, and a V2 surface that
// reached back into `features/` for its derivations would not have MOVED — it
// would only look like it had. So the shared derivations moved UP to `lib/`,
// where both the legacy view and the V2 surface can reach them, and there is
// exactly ONE copy of each derivation.
//
// The wire types are NARROWINGS of the generated daemon catalog, not copies of
// it, so a renamed daemon field is a compile error rather than a column that
// silently goes blank.

import type {
  AgentListResponseProfilesItem,
  StandingListResponseOrdersItem,
  StandingListResponseOrdersItemTriggersItem,
  StandingWhyResponseEventsItem,
} from "@/app/api/types.generated";

/**
 * A standing order, as the daemon's own list answers it.
 *
 * `Partial` because the console treats every field but the id as "may be
 * absent" — the daemon omits what it does not hold.
 */
export type StandingOrder = Partial<StandingListResponseOrdersItem> & { id: string };

/** One wake rule of an order: a cron schedule or a journal event subject. */
export type StandingTrigger = Partial<StandingListResponseOrdersItemTriggersItem>;

/** A roster agent, narrowed to what the standing surface reads. */
export type StandingAgent = Partial<AgentListResponseProfilesItem> & { slug: string };

/** One journal event of an order's life story. */
export type StandingWhyEvent = Partial<StandingWhyResponseEventsItem>;

/** The buckets the operator filters the orders by. */
export type StandingFilter = "all" | "attention";

/** The two kinds of wake rule. */
export type StandingTriggerType = "cron" | "event";

/**
 * How many standing-order rows render at once.
 *
 * `/api/standing` has no pagination (the list arrives whole), so the window
 * keeps a big roster from ballooning the DOM and grows client-side. The counts
 * and the filter chips keep the FULL counts; only the rendered rows are
 * windowed.
 */
export const STANDING_ORDER_WINDOW = 60;

/**
 * The smallest event cooldown the daemon considers safe.
 *
 * Below this, a journal event can wake the order so often that the order
 * becomes noise — the guard the frequency warning reports.
 */
export const STANDING_COOLDOWN_GUARD_SEC = 15 * 60;

/**
 * The initiative modes, as the operator reads them.
 *
 * The default is inform-only: no tools. The mode is spelled `inform` HERE —
 * Radix refuses an empty item value, and an empty string is not a mode
 * anybody can pick. `standingInitiativeWire` maps it back to what the daemon
 * stores.
 */
export const INITIATIVE_MODES: { value: string; label: string; title: string }[] = [
  { value: "inform", label: "inform", title: "default inform-only mode" },
  { value: "ask", label: "ask", title: "approval required for effectful work" },
  { value: "act_or_ask", label: "act/ask", title: "act inside trust ceiling, ask when unsure" },
];

/**
 * standingInitiativeMode is the mode the FORM holds.
 *
 * `inform_only` is the daemon's other spelling of the default, and the empty
 * mode is the default too — so an order never has three spellings of one
 * mode.
 */
export function standingInitiativeMode(mode?: string): string {
  if (!mode || mode === "inform_only") return "inform";
  return mode;
}

/**
 * standingInitiativeWire is the mode the DAEMON stores.
 *
 * The default is stored as the empty mode — the same shape the legacy create
 * posted, which omitted the key entirely for the default.
 */
export function standingInitiativeWire(mode: string): string {
  return mode === "inform" ? "" : mode;
}

/**
 * initiativeEnforcement describes what a firing's initiative mode now ENFORCES
 * (M999): the mode caps the trust ceiling, so it's no longer just a label.
 */
export function initiativeEnforcement(mode: string): string {
  switch (mode) {
    case "ask":
      return "Enforced: every effectful action needs approval (L1).";
    case "act_or_ask":
      return "Enforced: acts within its trust ceiling, asks when unsure.";
    default: // "" or inform_only
      return "Enforced: no tools — reasons and reports only (L0).";
  }
}

/**
 * parseStandingJSON normalises an exported standing-orders file into an array
 * of order objects ready to re-add.
 *
 * Accepts a bare array, a `{standing:[…]}` wrapper, or a `{orders:[…]}`
 * wrapper (the list shape). Keeps only entries with a name and at least one
 * trigger (what the daemon validates), stripping kernel-assigned fields
 * (id/timestamps) so a re-add mints fresh ones. Throws on bad JSON / nothing
 * valid.
 */
export function parseStandingJSON(text: string): Record<string, unknown>[] {
  const data = JSON.parse(text);
  const arr = Array.isArray(data)
    ? data
    : Array.isArray((data as { standing?: unknown[] })?.standing)
      ? (data as { standing: unknown[] }).standing
      : Array.isArray((data as { orders?: unknown[] })?.orders)
        ? (data as { orders: unknown[] }).orders
        : null;
  if (!arr) throw new Error("expected an array of orders (or a {standing:[…]} / {orders:[…]} wrapper)");
  const out: Record<string, unknown>[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const o = raw as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.trim() : "";
    const triggers = Array.isArray(o.triggers) ? o.triggers : [];
    if (!name || triggers.length === 0) continue;
    // Drop kernel-assigned identity/lifecycle fields; keep the declarative shape.
    const { id, enabled, created_ms, updated_ms, ...rest } = o;
    void id;
    void enabled;
    void created_ms;
    void updated_ms;
    out.push({ ...rest, name, triggers });
  }
  if (out.length === 0) throw new Error("no valid orders (each needs a name and at least one trigger) found");
  return out;
}

/**
 * standingAgentManaged reads a roster agent that cannot be armed directly.
 *
 * A managed sub-agent is owned by another agent: it has no soul of its own to
 * wake with, so a standing order bound to it can never fire.
 */
export function standingAgentManaged(agent: StandingAgent): boolean {
  return agent.kind === "subagent" || !!agent.managed || agent.direct_callable === false;
}

/**
 * standingResumeIssue is the reason an order may not be resumed.
 *
 * The backend's own error wins — it knows more than the browser does. Then
 * the blocked status, then what the roster says about the bound agent.
 */
export function standingResumeIssue(
  order: StandingOrder,
  agents: Map<string, StandingAgent> | null,
): string {
  const apiError = (order.target_error || "").trim();
  if (apiError || order.target_status === "blocked") {
    return apiError || "standing order target is blocked";
  }
  const slug = (order.agent || "").trim();
  if (!slug || !agents) return "";
  const agent = agents.get(slug);
  if (!agent) return `agent ${slug} is missing`;
  if (agent.retired) return `agent ${slug} is retired`;
  if (agent.enabled === false) return `agent ${slug} is paused`;
  if (standingAgentManaged(agent)) return `agent ${slug} is a managed sub-agent`;
  return "";
}

/**
 * standingAttentionReasons is everything that wants the operator's eyes.
 *
 * The resume refusal and the frequency guard are separate reasons, and both
 * can hold at once — so they are a list, not a single string.
 */
export function standingAttentionReasons(
  order: StandingOrder,
  agents: Map<string, StandingAgent> | null,
): string[] {
  return [standingResumeIssue(order, agents), standingFrequencyIssue(order)].filter(Boolean);
}

/** Does this order want the operator's eyes? */
export function standingNeedsAttention(
  order: StandingOrder,
  agents: Map<string, StandingAgent> | null,
): boolean {
  return standingAttentionReasons(order, agents).length > 0;
}

/** How many of these orders want the operator's eyes? */
export function standingAttentionCount(
  orders: StandingOrder[],
  agents: Map<string, StandingAgent> | null,
): number {
  return orders.filter((o) => standingNeedsAttention(o, agents)).length;
}

/**
 * standingFrequencyIssue is the reason an order may wake too often.
 *
 * The backend's own warning wins. Otherwise an event trigger with a cooldown
 * under the guard, or a cron that fires every minute.
 */
export function standingFrequencyIssue(
  order: Pick<StandingOrder, "triggers" | "cooldown_sec" | "frequency_warning">,
): string {
  if (order.frequency_warning) return order.frequency_warning;
  const triggers = order.triggers || [];
  const explicitCooldown = order.cooldown_sec || 0;
  if (
    triggers.some((t) => t.type === "event") &&
    explicitCooldown > 0 &&
    explicitCooldown < STANDING_COOLDOWN_GUARD_SEC
  ) {
    return `event cooldown ${formatCooldown(explicitCooldown)} is below the default 15m guard`;
  }
  const cron = triggers.find((t) => t.type === "cron" && (t.schedule || "").trim());
  const first = (cron?.schedule || "").trim().split(/\s+/)[0] || "";
  if (first === "*" || first === "*/1" || first === "0/1") {
    return "cron trigger may wake this standing order every minute";
  }
  return "";
}

/**
 * standingCounts is the header line: how many rules, how many live.
 *
 * The attention count is NOT here — it needs the roster, and the roster
 * arrives separately.
 */
export function standingCounts(orders: StandingOrder[]): {
  total: number;
  enabled: number;
  paused: number;
} {
  const enabled = orders.filter((o) => o.enabled).length;
  return { total: orders.length, enabled, paused: orders.length - enabled };
}

/**
 * filterStandingOrders is the bucket the operator picked.
 *
 * "Attention" keeps the orders that want their eyes; "All" keeps everything.
 */
export function filterStandingOrders(
  orders: StandingOrder[],
  filter: StandingFilter,
  agents: Map<string, StandingAgent> | null,
): StandingOrder[] {
  if (filter === "attention") return orders.filter((o) => standingNeedsAttention(o, agents));
  return orders;
}

/** The order's name, or its id when it carries no name. */
export function standingOrderName(order: StandingOrder): string {
  return order.name || order.id;
}

/**
 * standingTriggerLabel is the wake rule as the operator reads it.
 *
 * A cron rule reads as its schedule, an event rule as its subject.
 */
export function standingTriggerLabel(trigger: StandingTrigger): string {
  if (trigger.type === "event") return trigger.subject || "";
  return trigger.schedule || "";
}

/** The kind of a wake rule, as the operator reads it. */
export function standingTriggerKind(trigger: StandingTrigger): StandingTriggerType {
  return trigger.type === "event" ? "event" : "cron";
}

/**
 * kindLabel turns a standing.* event kind into a short human label for the
 * life story.
 */
export function kindLabel(kind?: string): string {
  const k = (kind || "").replace(/^standing\./, "");
  return k || "event";
}

/**
 * formatCooldown is the cooldown as the operator reads it.
 *
 * Zero means "the daemon's default", which is a different thing from "no
 * cooldown" — so it says so.
 */
export function formatCooldown(sec: number): string {
  if (sec <= 0) return "default";
  if (sec % 3600 === 0) return `${sec / 3600}h`;
  if (sec % 60 === 0) return `${sec / 60}m`;
  return `${sec}s`;
}

/**
 * standingAgentBadge is the roster's verdict on the bound agent.
 *
 * It is the same refusal the resume button reads, without the agent's name —
 * the name is already on the row.
 */
export function standingAgentBadge(
  agent: string,
  agents: Map<string, StandingAgent> | null,
): { ok: boolean; label: string } {
  const issue = standingResumeIssue({ id: "", agent }, agents);
  if (!issue) return { ok: true, label: "agent ready" };
  return { ok: false, label: issue.replace(/^agent\s+\S+\s+/, "") };
}
