// The world model's rules: how people, things and their connections are counted, found,
// read from a file and asked about before they are forgotten.
import { postAction, postJSON } from "@/app/api";
import type {
  WorldAddRequest,
  WorldListResponseEdgesItem,
  WorldListResponseEntitiesItem,
  WorldLogResponseOpsItem,
} from "@/app/api/types.generated";

/** One entity node of the world knowledge graph, as `/api/world` answers it. */
export interface WorldEntity {
  id?: WorldListResponseEntitiesItem["id"];
  name: WorldListResponseEntitiesItem["name"];
  kind?: WorldListResponseEntitiesItem["kind"];
  aliases?: WorldListResponseEntitiesItem["aliases"];
  attrs?: WorldListResponseEntitiesItem["attrs"];
  weight?: WorldListResponseEntitiesItem["weight"];
}

/** One relation edge, as `/api/world` answers it. */
export interface WorldEdge {
  id: WorldListResponseEdgesItem["id"];
  from: WorldListResponseEdgesItem["from"];
  to: WorldListResponseEdgesItem["to"];
  verb: WorldListResponseEdgesItem["verb"];
  weight?: WorldListResponseEdgesItem["weight"];
}

/** One world-model operation, as `/api/world_log` answers it. */
export interface WorldLogOp {
  seq?: WorldLogResponseOpsItem["seq"];
  op?: WorldLogResponseOpsItem["op"];
  what?: WorldLogResponseOpsItem["what"];
  label?: WorldLogResponseOpsItem["label"];
  ts_unix_ms?: WorldLogResponseOpsItem["ts_unix_ms"];
}

/**
 * How many entity rows and relation rows each surface renders at once.
 *
 * `/api/world` has no cursor, so the whole graph arrives in one fetch. The
 * windows keep a big world model from ballooning the DOM; the counts, the
 * chips and the graph keep the full data, and the lists grow client-side.
 */
export const WORLD_ROW_WINDOW = 60;

/** How many entities the picture draws; more than this cannot be read in it. */
export const WORLD_GRAPH_MAX = 40;

/** The entity kinds the world model recognises — offered when teaching it one. */
export const WORLD_KINDS = [
  "person",
  "project",
  "repo",
  "org",
  "account",
  "device",
  "channel",
  "topic",
  "task",
];

/** The relation verbs the world model recognises. */
export const WORLD_VERBS = [
  "relates_to",
  "owns",
  "depends_on",
  "member_of",
  "prefers",
  "assigned_to",
  "derived_from",
];

// kindBreakdown counts entities by kind for the breakdown bar + filter chips,
// sorted by count then name. Pure + unit-tested.
export function kindBreakdown(ents: WorldEntity[]): { label: string; count: number }[] {
  const c: Record<string, number> = {};
  for (const e of ents) c[e.kind || "entity"] = (c[e.kind || "entity"] || 0) + 1;
  return Object.entries(c)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.label.localeCompare(b.label)));
}

// entityMatches tests an entity against a lowercased query over its name, kind, and
// aliases — so you can find a node in a large graph by any of the ways you might know it.
export function entityMatches(e: WorldEntity, q: string): boolean {
  if (!q) return true;
  const hay = [e.name, e.kind, ...(Array.isArray(e.aliases) ? e.aliases : [])]
    .filter((s) => typeof s === "string")
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

// filterEntities narrows the entity list by a free-text query (name/kind/alias,
// via entityMatches) and an optional exact kind (M918). Pure + unit-tested.
export function filterEntities(ents: WorldEntity[], query: string, kind: string): WorldEntity[] {
  const q = query.trim().toLowerCase();
  return ents.filter((e) => {
    if (kind && (e.kind || "entity") !== kind) return false;
    return entityMatches(e, q);
  });
}

// parseWorldJSON normalises an exported world file into re-addable entity
// (`world_add`) and relation (`world_relate`) arg lists. Accepts a {world:{entities,
// edges}} wrapper or the bare list shape ({entities, edges}). Entities keep
// name(+kind/aliases/attrs), dropping kernel id/weight/timestamps/lineage. Relations
// in the export reference entities by ID, so they're resolved back to names via the
// file's own entity list (falling back to the raw value, so a hand-written file using
// names also works). Throws on bad JSON / no valid entities.
export function parseWorldJSON(text: string): {
  entities: WorldAddRequest[];
  relations: Record<string, unknown>[];
} {
  const data = JSON.parse(text);
  const obj = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  const world =
    obj && obj.world && typeof obj.world === "object" && !Array.isArray(obj.world)
      ? (obj.world as Record<string, unknown>)
      : obj;
  const rawEnts = Array.isArray(world?.entities) ? (world!.entities as unknown[]) : null;
  if (!rawEnts) throw new Error("expected a world with an entities array ({entities:[…], edges:[…]})");

  const idToName = new Map<string, string>();
  const entities: WorldAddRequest[] = [];
  for (const raw of rawEnts) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const e = raw as Record<string, unknown>;
    const name = typeof e.name === "string" ? e.name.trim() : "";
    if (!name) continue;
    if (typeof e.id === "string" && e.id) idToName.set(e.id, name);
    const ent: WorldAddRequest = { name };
    if (typeof e.kind === "string" && e.kind.trim()) ent.kind = e.kind.trim();
    if (Array.isArray(e.aliases)) {
      const al = (e.aliases as unknown[]).filter((a): a is string => typeof a === "string" && a.trim() !== "");
      if (al.length) ent.aliases = al;
    }
    if (e.attrs && typeof e.attrs === "object" && !Array.isArray(e.attrs)) {
      const attrs: Record<string, string> = {};
      for (const [k, v] of Object.entries(e.attrs as Record<string, unknown>)) if (typeof v === "string") attrs[k] = v;
      if (Object.keys(attrs).length) ent.attrs = attrs;
    }
    entities.push(ent);
  }
  if (entities.length === 0) throw new Error("no valid entities (each needs a name) found");

  const rawEdges = Array.isArray(world?.edges)
    ? (world!.edges as unknown[])
    : Array.isArray(world?.relations)
      ? (world!.relations as unknown[])
      : [];
  const relations: Record<string, unknown>[] = [];
  for (const raw of rawEdges) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const r = raw as Record<string, unknown>;
    const fromRaw = typeof r.from === "string" ? r.from : "";
    const toRaw = typeof r.to === "string" ? r.to : "";
    const verb = typeof r.verb === "string" ? r.verb.trim() : "";
    const from = idToName.get(fromRaw) ?? fromRaw; // export stores ids → resolve to names
    const to = idToName.get(toRaw) ?? toRaw;
    if (!from || !to || !verb) continue;
    relations.push({ from, verb, to });
  }
  return { entities, relations };
}

/**
 * The world file an export writes, in the shape `parseWorldJSON` reads back.
 *
 * A file written here has to come back in through the Import button.
 */
export function worldExportJSON(ents: WorldEntity[], edges: WorldEdge[]): string {
  return JSON.stringify({ version: 1, world: { entities: ents, edges } }, null, 2);
}

/**
 * Relation endpoints store the entity id; the surfaces show the name.
 */
export function worldEntityNames(ents: WorldEntity[]): Record<string, string> {
  const names: Record<string, string> = {};
  for (const e of ents) if (e.id) names[e.id] = e.name;
  return names;
}

/** The name behind an id. An id with no name left is a long hash, which tells nobody anything. */
export function worldName(id: string, names: Record<string, string>): string {
  return names[id] || (/^[0-9a-f]{64}$/.test(id) ? "something forgotten" : id);
}

/**
 * How many relations the world model holds.
 *
 * The list answers `relation_count`; a daemon that sends only the edge rows
 * still yields the right number from them.
 */
export function worldRelationCount(data: {
  relation_count?: number | null;
  edges?: unknown[] | null;
}): number {
  if (typeof data.relation_count === "number") return data.relation_count;
  return data.edges?.length ?? 0;
}

/** The sentence an empty filtered list shows. */
export function worldEmptyMatch(query: string, kind: string): string {
  const q = query.trim();
  return `Nothing matches${q ? ` “${q}”` : ""}${kind ? ` among “${kind}”` : ""}.`;
}

/** The alias list an edit form's comma-separated text becomes — split, trimmed, blanks dropped. */
export function worldAliases(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The attrs map an edit form's key/value rows become — trimmed, blank rows dropped. */
export function worldAttrs(pairs: { k: string; v: string }[]): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const { k, v } of pairs) {
    const kk = k.trim();
    const vv = v.trim();
    if (kk && vv) attrs[kk] = vv;
  }
  return attrs;
}

/** Whether a relation can be sent — two endpoints and they are not the same entity. */
export function worldRelateValid(from: string, to: string): boolean {
  return from !== "" && to !== "" && from !== to;
}

/** The daemon's spelling of a verb as words: "depends_on" is "depends on". */
export function worldVerb(verb: string): string {
  return verb.replace(/_/g, " ");
}

/** A connection as a sentence. */
export function worldRelateLabel(from: string, verb: string, to: string): string {
  return `${from} ${worldVerb(verb)} ${to}`;
}

/** Forgetting something forgets every connection to it, so the question says that. */
export function worldForgetEntityConfirm(name?: string): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: `Forget ${name ? `“${name}”` : "this"}?`,
    message: "Your agents stop knowing about it, and its connections go with it. You cannot take this back here.",
    confirmLabel: "Forget",
    danger: true,
  };
}

/** The sentence spells the connection out, so the person can see it is the right one. */
export function worldForgetRelationConfirm(from: string, verb: string, to: string): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: "Forget this connection?",
    message: `“${worldRelateLabel(from, verb, to)}” goes away. Both sides stay.`,
    confirmLabel: "Forget",
    danger: true,
  };
}

/** What one import did: how many rows were offered and how many the daemon took. */
export interface WorldImportResult {
  entities: number;
  importedEntities: number;
  relations: number;
  importedRelations: number;
}

/**
 * Re-adds a world file: entities first (`world_add`), then relations
 * (`world_relate`). Both writes are content-addressed (an entity by kind+name,
 * a relation by from/verb/to), so re-importing a world the agent already knows
 * dedupes — import is idempotent.
 *
 * One row the daemon rejects does not abort the rest: the import counts what
 * was taken and keeps going, so one bad entity cannot strand the whole file.
 */
export async function importWorldText(text: string): Promise<WorldImportResult> {
  const { entities, relations } = parseWorldJSON(text);
  let importedEntities = 0;
  for (const e of entities) {
    try {
      await postJSON("/api/world/add", e);
      importedEntities++;
    } catch {
      /* skip one the daemon rejects; keep going */
    }
  }
  let importedRelations = 0;
  for (const r of relations) {
    try {
      await postAction("/api/world/relate", r as Record<string, string>);
      importedRelations++;
    } catch {
      /* a relation whose endpoints didn't resolve is skipped */
    }
  }
  return {
    entities: entities.length,
    importedEntities,
    relations: relations.length,
    importedRelations,
  };
}

/** What an import brought, for the toast. */
export function worldImportSummary(r: WorldImportResult): string {
  const part = (took: number, of: number, one: string, many: string) =>
    `${took === of ? took : `${took} of ${of}`} ${of === 1 ? one : many}`;
  const rel = r.relations ? ` and ${part(r.importedRelations, r.relations, "connection", "connections")}` : "";
  return `Imported ${part(r.importedEntities, r.entities, "entry", "entries")}${rel}`;
}

/** Whether an import took at least one row — the toast's tone. */
export function worldImportTone(r: WorldImportResult): "success" | "error" {
  return r.importedEntities || r.importedRelations ? "success" : "error";
}

/** One `/api/world_log` row; a field that is missing or of another type is absent. */
export function worldLogOp(row: Record<string, unknown>): WorldLogOp {
  const s = (k: string) => (typeof row[k] === "string" ? (row[k] as string) : undefined);
  const n = (k: string) => (typeof row[k] === "number" ? (row[k] as number) : undefined);
  return {
    seq: n("seq"),
    op: s("op"),
    what: s("what"),
    label: s("label"),
    ts_unix_ms: n("ts_unix_ms"),
  };
}

const LOG_WORDS: Record<string, string> = {
  create: "Learned",
  reinforce: "Heard again",
  revive: "Remembered again",
  update: "Changed",
  edit: "Changed",
  forget: "Forgot",
  decay: "Faded",
};

/** One operation as a sentence: "Learned: Ada (person)", "Learned: Ada owns AGEZT". */
export function worldLogWords(op: WorldLogOp, names: Record<string, string>): string {
  const did = LOG_WORDS[op.op ?? ""] ?? (op.op ? op.op.charAt(0).toUpperCase() + op.op.slice(1) : "Changed");
  let about = (op.label ?? "").replace(/ \[([^\]]+)\]$/, " ($1)");
  if (op.what === "relation") {
    // The log names both ends by their id.
    about = about
      .split(" ")
      .map((word) => worldName(names[word] ? word : worldVerb(word), names))
      .join(" ");
  }
  return `${did}: ${about || (op.what === "relation" ? "a connection" : "something without a name")}`;
}

/**
 * The entities the picture shows: the ones with the most connections first, then the
 * ones that matter most to the agents.
 */
export function worldGraphEntities<T extends { id?: string; weight?: number }>(
  entities: readonly T[],
  edges: readonly { from: string; to: string }[],
  max = WORLD_GRAPH_MAX,
): (T & { id: string })[] {
  const links = new Map<string, number>();
  for (const e of edges) for (const id of [e.from, e.to]) links.set(id, (links.get(id) ?? 0) + 1);
  return entities
    .filter((e): e is T & { id: string } => !!e.id)
    .sort((a, b) => (links.get(b.id) ?? 0) - (links.get(a.id) ?? 0) || (b.weight ?? 0) - (a.weight ?? 0))
    .slice(0, max);
}

/**
 * Where each entity stands in the picture: connected ones near each other, none on top
 * of another. Always the same for the same input, so the picture does not jump on refresh.
 * `box` is the size of one name with the room around it.
 */
export function worldLayout(
  ids: readonly string[],
  edges: readonly { from: string; to: string }[],
  box = { w: 190, h: 78 },
): Record<string, { x: number; y: number }> {
  const n = ids.length;
  const index = new Map(ids.map((id, i) => [id, i]));
  const links = edges
    .map((e) => [index.get(e.from), index.get(e.to)] as const)
    .filter((l): l is readonly [number, number] => l[0] !== undefined && l[1] !== undefined && l[0] !== l[1]);
  const p = ids.map((_, i) => {
    const r = Math.sqrt(i + 0.5);
    return { x: r * Math.cos(i * 2.39996), y: r * Math.sin(i * 2.39996) };
  });

  // Names push each other away, connections pull their two ends together.
  const steps = 260;
  for (let s = 0; s < steps; s++) {
    const move = p.map((a) => ({ x: -a.x * 0.12, y: -a.y * 0.12 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = p[i].x - p[j].x;
        const dy = p[i].y - p[j].y;
        const push = 3 / Math.max(dx * dx + dy * dy, 0.05);
        move[i].x += dx * push;
        move[i].y += dy * push;
        move[j].x -= dx * push;
        move[j].y -= dy * push;
      }
    }
    for (const [a, b] of links) {
      const dx = p[a].x - p[b].x;
      const dy = p[a].y - p[b].y;
      const pull = Math.hypot(dx, dy) / 1.7;
      move[a].x -= dx * pull;
      move[a].y -= dy * pull;
      move[b].x += dx * pull;
      move[b].y += dy * pull;
    }
    const heat = 0.5 * (1 - s / steps) + 0.02;
    for (let i = 0; i < n; i++) {
      const len = Math.hypot(move[i].x, move[i].y) || 1;
      const step = Math.min(len, heat) / len;
      p[i].x += move[i].x * step;
      p[i].y += move[i].y * step;
    }
  }

  // Then the whole is drawn in to a wide frame that has room for about two boxes a name,
  // so the names stay readable. From here one box is one unit.
  const fit = (axis: "x" | "y", target: number) => {
    const all = p.map((a) => a[axis]);
    const from = Math.min(...all);
    const extent = Math.max(...all) - from;
    for (const a of p) a[axis] = extent > 0.01 ? ((a[axis] - from) / extent) * target : 0;
  };
  const frame = Math.sqrt(2 * n);
  fit("x", frame * 0.95);
  fit("y", frame * 1.05);

  // Boxes that still overlap move apart, along the shorter way out.
  for (let s = 0; s < 200; s++) {
    let clash = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = p[j].x - p[i].x;
        const dy = p[j].y - p[i].y;
        const ox = 1 - Math.abs(dx);
        const oy = 1 - Math.abs(dy);
        if (ox <= 0.001 || oy <= 0.001) continue;
        clash = true;
        const axis = ox < oy ? "x" : "y";
        const by = ((axis === "x" ? ox : oy) / 2) * ((axis === "x" ? dx : dy) < 0 ? -1 : 1);
        p[i][axis] -= by;
        p[j][axis] += by;
      }
    }
    if (!clash) break;
  }
  return Object.fromEntries(ids.map((id, i) => [id, { x: p[i].x * box.w, y: p[i].y * box.h }]));
}
