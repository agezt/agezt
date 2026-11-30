import {
  Activity,
  Anchor,
  CalendarClock,
  GitBranch,
  LifeBuoy,
  MessagesSquare,
  Radio,
  ShieldCheck,
  Sparkles,
  Waves,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { AgentEvent } from "@/app/events";
import type { AutonomyFeedResponseItemsItem } from "@/app/api/types.generated";

// AutonomyItem is a self-directed event row as the feed reads it.
export type AutonomyItem = {
  seq: AutonomyFeedResponseItemsItem["seq"];
  ts_unix_ms?: AutonomyFeedResponseItemsItem["ts_unix_ms"];
  kind: AutonomyFeedResponseItemsItem["kind"];
  subject?: AutonomyFeedResponseItemsItem["subject"];
  category: AutonomyFeedResponseItemsItem["category"];
  title: AutonomyFeedResponseItemsItem["title"];
  correlation_id?: AutonomyFeedResponseItemsItem["correlation_id"];
  detail?: AutonomyFeedResponseItemsItem["detail"];
  agent?: AutonomyFeedResponseItemsItem["agent"];
  target_agent?: AutonomyFeedResponseItemsItem["target_agent"];
  delegate_to?: AutonomyFeedResponseItemsItem["delegate_to"];
  delegated_by?: AutonomyFeedResponseItemsItem["delegated_by"];
  root_agent?: AutonomyFeedResponseItemsItem["root_agent"];
  chain_depth?: AutonomyFeedResponseItemsItem["chain_depth"];
  incident_id?: AutonomyFeedResponseItemsItem["incident_id"];
  root_incident_id?: AutonomyFeedResponseItemsItem["root_incident_id"];
  parent_incident_id?: AutonomyFeedResponseItemsItem["parent_incident_id"];
  phase?: AutonomyFeedResponseItemsItem["phase"];
  mode?: AutonomyFeedResponseItemsItem["mode"];
  resolution?: AutonomyFeedResponseItemsItem["resolution"];
  routing_task_type?: AutonomyFeedResponseItemsItem["routing_task_type"];
  routing_task_model_chain?: AutonomyFeedResponseItemsItem["routing_task_model_chain"];
  routing_force_generation?: AutonomyFeedResponseItemsItem["routing_force_generation"];
};

const AUTONOMY_KINDS = new Set([
  "schedule.fired",
  "standing.fired",
  "standing.created",
  "standing.error",
  "assure.verdict",
  "skill.created",
  "skill.promoted",
  "skill.quarantined",
  "skill.reverted",
  "briefing.sent",
  "board.posted",
]);

const AUTONOMY_SUBJECTS = new Set([
  "doctor.auto_repair",
  "agent.repair",
  "agent.wake",
  "agent.resolve",
]);

export function autonomyEventMatches(ev: AgentEvent): boolean {
  if (AUTONOMY_SUBJECTS.has(String(ev.subject || ""))) return true;
  return AUTONOMY_KINDS.has(String(ev.kind || ""));
}

// One rendered timeline row: a single item, or a burst of consecutive
// same-shaped items folded together.
export interface AutonomyGroup {
  head: AutonomyItem;
  items: AutonomyItem[];
}

// groupConsecutive folds runs of adjacent items that share a category + title
// into one row. Bulk operations (16 built-in skills promoted at boot, a batch
// of standing orders created) otherwise render as a wall of identical lines
// that buries the interesting singleton events between them. Doctor items are
// never folded — each carries distinct incident lineage.
export function groupConsecutive(items: AutonomyItem[]): AutonomyGroup[] {
  const out: AutonomyGroup[] = [];
  for (const it of items) {
    const prev = out[out.length - 1];
    if (
      prev &&
      it.category !== "doctor" &&
      prev.head.category === it.category &&
      prev.head.title === it.title
    ) {
      prev.items.push(it);
      continue;
    }
    out.push({ head: it, items: [it] });
  }
  return out;
}

// groupDetail renders a folded row's combined detail: the distinct member
// details (e.g. the skill names), deduped, joined, and capped.
export function groupDetail(g: AutonomyGroup, max = 160): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const it of g.items) {
    const d = (it.detail || "").trim();
    if (!d || seen.has(d)) continue;
    seen.add(d);
    parts.push(d);
  }
  const joined = parts.join(", ");
  return joined.length > max ? `${joined.slice(0, max).trimEnd()}…` : joined;
}

export function filterDoctorAutonomy(
  items: AutonomyItem[] | null | undefined,
  limit = 8,
): AutonomyItem[] {
  return (items || [])
    .filter((item) => item.category === "doctor")
    .slice(0, limit);
}

export interface DoctorIncident {
  root: string;
  depth: number;
  latestTs?: number;
  items: AutonomyItem[];
}

export function doctorIncidentGroups(
  items: AutonomyItem[] | null | undefined,
  limit = 8,
): DoctorIncident[] {
  const groups = new Map<string, DoctorIncident>();
  for (const item of items || []) {
    if (item.category !== "doctor") continue;
    const root = String(item.root_agent || item.agent || "agent").trim();
    const depth = typeof item.chain_depth === "number" ? item.chain_depth : 0;
    const key = `${root}::${depth}`;
    const existing = groups.get(key) || { root, depth, latestTs: 0, items: [] };
    existing.items.push(item);
    existing.latestTs = Math.max(existing.latestTs || 0, item.ts_unix_ms || 0);
    groups.set(key, existing);
  }
  return Array.from(groups.values())
    .sort((a, b) => (b.latestTs || 0) - (a.latestTs || 0))
    .slice(0, limit);
}

export interface DoctorIncidentNode {
  id: string;
  parentId?: string;
  rootId: string;
  rootAgent: string;
  depth: number;
  latestTs?: number;
  items: AutonomyItem[];
  latest?: AutonomyItem;
  children: DoctorIncidentNode[];
}

export interface DoctorIncidentTree {
  id: string;
  rootAgent: string;
  latestTs?: number;
  roots: DoctorIncidentNode[];
}

export interface DoctorIncidentTreeOpsSummary {
  label: string;
  detail: string;
  tone: DoctorIncidentPhaseTone;
  hops: number;
  maxDepth: number;
  operatorEvents: number;
  failureEvents: number;
  latestPhase?: string;
}

export function doctorIncidentTrees(
  items: AutonomyItem[] | null | undefined,
  limit = 8,
): DoctorIncidentTree[] {
  const byTree = new Map<string, AutonomyItem[]>();
  for (const item of items || []) {
    if (item.category !== "doctor") continue;
    const treeId = doctorIncidentRootId(item);
    const rows = byTree.get(treeId) || [];
    rows.push(item);
    byTree.set(treeId, rows);
  }
  return Array.from(byTree.entries())
    .map(([id, rows]) => buildDoctorIncidentTree(id, rows))
    .sort((a, b) => (b.latestTs || 0) - (a.latestTs || 0))
    .slice(0, limit);
}

function buildDoctorIncidentTree(
  id: string,
  rows: AutonomyItem[],
): DoctorIncidentTree {
  const nodeMap = new Map<string, DoctorIncidentNode>();
  for (const row of rows) {
    const nodeId = doctorIncidentNodeId(row);
    const existing = nodeMap.get(nodeId) || {
      id: nodeId,
      parentId: doctorIncidentParentId(row),
      rootId: id,
      rootAgent: String(row.root_agent || row.agent || "agent").trim(),
      depth: typeof row.chain_depth === "number" ? row.chain_depth : 0,
      latestTs: 0,
      items: [],
      latest: undefined,
      children: [],
    };
    existing.items.push(row);
    if ((row.ts_unix_ms || 0) >= (existing.latestTs || 0)) {
      existing.latestTs = row.ts_unix_ms || 0;
      existing.latest = row;
      existing.parentId = doctorIncidentParentId(row);
      existing.rootAgent = String(row.root_agent || row.agent || "agent").trim();
      existing.depth = typeof row.chain_depth === "number" ? row.chain_depth : 0;
    }
    nodeMap.set(nodeId, existing);
  }
  for (const node of nodeMap.values()) {
    node.items.sort((a, b) => (b.ts_unix_ms || 0) - (a.ts_unix_ms || 0));
  }
  const roots: DoctorIncidentNode[] = [];
  for (const node of nodeMap.values()) {
    if (node.parentId && node.parentId !== node.id) {
      const parent = nodeMap.get(node.parentId);
      if (parent) {
        parent.children.push(node);
        continue;
      }
    }
    roots.push(node);
  }
  const sortNodes = (nodes: DoctorIncidentNode[]) => {
    nodes.sort((a, b) => (b.latestTs || 0) - (a.latestTs || 0));
    for (const node of nodes) sortNodes(node.children);
  };
  sortNodes(roots);
  return {
    id,
    rootAgent: roots[0]?.rootAgent || String(rows[0]?.root_agent || rows[0]?.agent || "agent").trim(),
    latestTs: Math.max(...rows.map((row) => row.ts_unix_ms || 0), 0),
    roots,
  };
}

export function doctorIncidentTreeOpsSummary(
  tree: DoctorIncidentTree,
): DoctorIncidentTreeOpsSummary {
  const nodes = flattenDoctorIncidentNodes(tree.roots);
  const items = nodes.flatMap((node) => node.items);
  const latest = items.reduce<AutonomyItem | undefined>(
    (best, item) =>
      !best || (item.ts_unix_ms || 0) >= (best.ts_unix_ms || 0) ? item : best,
    undefined,
  );
  const latestPhase = doctorIncidentPhase(latest);
  const failureEvents = items.filter(
    (item) => doctorIncidentPhase(item)?.tone === "bad",
  ).length;
  const operatorEvents = items.filter(
    (item) => doctorIncidentSource(item) === "operator",
  ).length;
  const maxDepth = nodes.reduce((max, node) => Math.max(max, node.depth), 0);
  const tone =
    failureEvents > 0 && latestPhase?.tone !== "good"
      ? "bad"
      : latestPhase?.tone || "muted";
  const label =
    tone === "bad"
      ? "needs owner"
      : tone === "good"
        ? "resolved"
        : operatorEvents > 0
          ? "operator touched"
          : "doctor active";
  const detail = [
    `${nodes.length} hop${nodes.length === 1 ? "" : "s"}`,
    `depth ${maxDepth}`,
    latestPhase ? `latest ${latestPhase.label}` : undefined,
    operatorEvents > 0 ? `${operatorEvents} operator` : undefined,
    failureEvents > 0 ? `${failureEvents} failure` : undefined,
  ]
    .filter(Boolean)
    .join(" / ");

  return {
    label,
    detail,
    tone,
    hops: nodes.length,
    maxDepth,
    operatorEvents,
    failureEvents,
    latestPhase: latestPhase?.label,
  };
}

function flattenDoctorIncidentNodes(
  nodes: DoctorIncidentNode[],
): DoctorIncidentNode[] {
  const out: DoctorIncidentNode[] = [];
  for (const node of nodes) {
    out.push(node);
    out.push(...flattenDoctorIncidentNodes(node.children));
  }
  return out;
}

function doctorIncidentNodeId(item: AutonomyItem): string {
  const root = String(item.root_agent || item.agent || "agent").trim();
  const depth = typeof item.chain_depth === "number" ? item.chain_depth : 0;
  return String(item.incident_id || `${doctorIncidentRootId(item)}::${root}::${depth}`);
}

function doctorIncidentRootId(item: AutonomyItem): string {
  const root = String(item.root_agent || item.agent || "agent").trim();
  return String(item.root_incident_id || item.incident_id || `${root}::root`);
}

function doctorIncidentParentId(item: AutonomyItem): string | undefined {
  const parent = String(item.parent_incident_id || "").trim();
  if (parent) return parent;
  const depth = typeof item.chain_depth === "number" ? item.chain_depth : 0;
  if (depth <= 0) return undefined;
  return String(item.root_incident_id || `${String(item.root_agent || item.agent || "agent").trim()}::root`);
}

export function doctorIncidentLabel(
  item: Pick<
    AutonomyItem,
    | "delegated_by"
    | "root_agent"
    | "chain_depth"
    | "delegate_to"
    | "incident_id"
    | "root_incident_id"
  >,
): string {
  const bits: string[] = [];
  if (item.delegated_by) bits.push(`delegated by ${item.delegated_by}`);
  if (item.root_agent) bits.push(`root ${item.root_agent}`);
  if (typeof item.chain_depth === "number" && item.chain_depth > 0)
    bits.push(`hop ${item.chain_depth}`);
  if (item.delegate_to) bits.push(`to ${item.delegate_to}`);
  return bits.join(" · ");
}

export function doctorIncidentNodeTitle(node: DoctorIncidentNode): string {
  const latest = node.latest;
  if (!latest) return node.rootAgent;
  return String(
    latest.delegate_to ||
      latest.target_agent ||
      (node.depth > 0 ? latest.delegated_by : latest.agent) ||
      node.rootAgent,
  ).trim();
}

export type DoctorIncidentSource = "doctor" | "operator";
export type DoctorIncidentPhaseTone =
  | "accent"
  | "warn"
  | "good"
  | "bad"
  | "muted";

export function doctorIncidentSource(
  item: Pick<AutonomyItem, "subject"> | null | undefined,
): DoctorIncidentSource {
  return String(item?.subject || "").trim().startsWith("agent.")
    ? "operator"
    : "doctor";
}

export function doctorIncidentSourceLabel(
  item: Pick<AutonomyItem, "subject" | "mode" | "phase"> | null | undefined,
): string {
  const source = doctorIncidentSource(item);
  if (source === "operator") return "operator";
  if (String(item?.mode || "").trim() === "degraded") return "doctor";
  if (String(item?.phase || "").trim().startsWith("delegation_")) return "doctor";
  return "doctor";
}

export function doctorIncidentPhase(
  item: Pick<AutonomyItem, "subject" | "mode" | "phase"> | null | undefined,
): { label: string; tone: DoctorIncidentPhaseTone } | null {
  const subject = String(item?.subject || "").trim();
  const mode = String(item?.mode || "").trim();
  const phase = String(item?.phase || "").trim();
  if (!phase) return null;
  if (subject === "agent.repair" || subject === "agent.wake" || subject === "agent.resolve") {
    switch (phase) {
      case "requested":
        return { label: "requested", tone: "accent" };
      case "completed":
        return { label: "completed", tone: "good" };
      case "failed":
        return { label: "failed", tone: "bad" };
      default:
        return { label: phase, tone: "muted" };
    }
  }
  switch (phase) {
    case "routing_forced_failed_detected":
      return { label: "forced failed", tone: "bad" };
    case "routing_force_exhausted_detected":
      return { label: "exhausted", tone: "bad" };
    case "routing_unstable_detected":
      return { label: "unstable", tone: "bad" };
    case "queued":
      return { label: mode === "routing" ? "routing" : "queued", tone: "warn" };
    case "routing_rollback_queued":
      return { label: "rollback", tone: "warn" };
    case "completed":
      return {
        label:
          mode === "degraded"
            ? "repaired"
            : mode === "routing"
              ? "rerouted"
              : "applied",
        tone: "good",
      };
    case "routing_rollback_completed":
      return { label: "rolled back", tone: "good" };
    case "failed":
      return { label: mode === "routing" ? "routing failed" : "failed", tone: "bad" };
    case "routing_rollback_failed":
      return { label: "rollback failed", tone: "bad" };
    case "escalation_woke":
      return { label: "owner woke", tone: "accent" };
    case "escalation_answered":
      return { label: "answered", tone: "good" };
    case "resolution_applied":
      return { label: "applied", tone: "good" };
    case "escalation_skipped":
      return { label: "skipped", tone: "muted" };
    case "escalation_failed":
      return { label: "owner failed", tone: "bad" };
    case "resolution_failed":
      return { label: "resolution failed", tone: "bad" };
    case "delegation_queued":
      return { label: "delegated", tone: "accent" };
    case "delegation_woke":
      return { label: "delegate woke", tone: "accent" };
    case "delegation_failed":
      return { label: "delegate failed", tone: "bad" };
    default:
      return { label: phase.replaceAll("_", " "), tone: "muted" };
  }
}

// --- the shared pulse vocabulary (V2-3c-4) ---------------------------------
//
// The proactive heartbeat was one component with everything in it: the dial,
// the cadence, the observer set, the three forms (a disk watch, a command
// probe, quiet hours) and a hand-rolled `role="dialog"` modal wrapped around
// each form.
//
// The forms are the part that had to move: they are the only place the legacy
// surface hand-rolled a dialog, and the `ds.v2` ledger carries that file's
// entry until the debt is paid. The V2 console now renders the pulse console
// as a V2 component, and the legacy console opens THAT console — so there is
// one implementation of the pulse rules, not two.
//
// These are the rules both consoles now share. They live here, in the shared
// layer, because a feature and a V2 surface must both reach them without
// importing each other (src/boundaries.test.ts, R2).

/** How much of the daemon's self-directed work reaches the operator. */
export const PULSE_DIALS = ["quiet", "balanced", "chatty"] as const;
export type PulseDial = (typeof PULSE_DIALS)[number];

/**
 * The live cadence presets, in seconds.
 *
 * A cadence that is not one of these (the daemon may be configured with one)
 * is still shown — as the current value, read-only — but it is not offered as
 * a choice.
 */
export const PULSE_CADENCE_PRESETS = [10, 30, 60, 300, 900, 3600] as const;

/** The pulse's status, as the daemon reports it. */
export interface PulseStatus {
  enabled?: boolean;
  running?: boolean;
  paused?: boolean;
  beats?: number;
  observers?: string[];
  removable?: string[];
  cadence_ms?: number;
  last_tick_ms?: number;
  dial?: string;
  quiet?: { enabled?: boolean; start?: number; end?: number; spec?: string };
  digest_pending?: number;
}

/**
 * cadenceLabel formats a second count as a compact human interval (10s, 5m, 1h).
 */
export function cadenceLabel(sec: number): string {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  return `${Math.round(sec / 3600)}h`;
}

/**
 * The dial the console shows.
 *
 * The daemon omits the dial when it is the default, so an absent (or unknown)
 * dial reads as `balanced` — the daemon's own fallback, not the console's.
 */
export function pulseDial(status: PulseStatus | null | undefined): PulseDial {
  const dial = String(status?.dial || "");
  return (PULSE_DIALS as readonly string[]).includes(dial)
    ? (dial as PulseDial)
    : "balanced";
}

/** The live cadence, in seconds. */
export function pulseCadenceSeconds(status: PulseStatus | null | undefined): number {
  return status?.cadence_ms ? Math.round(status.cadence_ms / 1000) : 0;
}

/** Whether quiet hours are on. */
export function pulseQuietEnabled(status: PulseStatus | null | undefined): boolean {
  return !!status?.quiet?.enabled;
}

/**
 * The quiet window, as it reads on screen: `22:00–07:00`.
 *
 * The daemon stores the window as two hours of the day; the console shows it
 * the way the operator says it.
 */
export function pulseQuietWindow(
  status: PulseStatus | null | undefined,
): string {
  const quiet = status?.quiet;
  const start = String(quiet?.start ?? 0).padStart(2, "0");
  const end = String(quiet?.end ?? 0).padStart(2, "0");
  return `${start}:00–${end}:00`;
}

/** How many briefs the pulse is holding in its digest. */
export function pulseDigestPending(status: PulseStatus | null | undefined): number {
  return status?.digest_pending ?? 0;
}

/** Whether the observer may be removed at runtime (the built-in ones may not). */
export function pulseObserverRemovable(
  status: PulseStatus | null | undefined,
  name: string,
): boolean {
  return (status?.removable ?? []).includes(name);
}

// --- the shared feed vocabulary --------------------------------------------

/**
 * The tone of a category.
 *
 * A tone is a KEY, not a colour: the two consoles speak different colour
 * vocabularies (the legacy flat tokens and the V2 semantic scale), and a key
 * is what both of them can map.
 */
export type AutonomyTone = "accent" | "good" | "warn" | "muted";

/**
 * Each self-directed category's icon and tone.
 *
 * One copy, because a category that reads "good" in one console and "warn" in
 * the other is a bug the operator has to learn twice.
 */
const AUTONOMY_CATEGORY_META: Record<
  string,
  { icon: LucideIcon; tone: AutonomyTone }
> = {
  schedule: { icon: CalendarClock, tone: "accent" },
  standing: { icon: Anchor, tone: "accent" },
  assure: { icon: ShieldCheck, tone: "good" },
  skill: { icon: Sparkles, tone: "accent" },
  pulse: { icon: Radio, tone: "muted" },
  board: { icon: MessagesSquare, tone: "accent" },
  doctor: { icon: LifeBuoy, tone: "warn" },
  delegation: { icon: GitBranch, tone: "accent" },
};

/** The icon of a category, and the fallback for a category the daemon invents. */
export function autonomyCategoryMeta(category: string): {
  icon: LucideIcon;
  tone: AutonomyTone;
} {
  return AUTONOMY_CATEGORY_META[category] || { icon: Waves, tone: "muted" };
}

/**
 * The categories in the feed, with their counts.
 *
 * The order is by count, then by name, so the busiest bucket is first and two
 * buckets with the same count do not swap places between polls.
 */
export function autonomyCategoryCounts(
  items: AutonomyItem[] | null | undefined,
): { id: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of items || []) {
    counts.set(item.category, (counts.get(item.category) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([id, count]) => ({ id, label: id, count }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}
