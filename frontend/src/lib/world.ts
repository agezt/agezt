// The World model's rules and wire views — Knowledge › World (V2-3f-2).
//
// WHY THIS EXISTS
//
// World is the agents' shared model of entities and how they relate:
// `/api/world` answers the whole graph in one fetch (entities, edges and a
// relation count) and `/api/world_log` pages the operations behind it. The
// legacy page owned every rule inside its own component — the kind breakdown,
// the entity filter, the import parser, the 60-row windows, the sentences of
// the two forget confirmations — which is exactly the shape the V2 layer
// cannot migrate (`src/boundaries.test.ts`, R2: the shared layer may not
// import a feature).
//
// So the rules live here, and BOTH surfaces read them: the V2 row
// (`components/v2/knowledge/world.tsx`) and the legacy page
// (`features/world/components/page.tsx`), which the console still serves while
// the V2 flag is off. One copy of the rules, two renderings — the same
// discipline every migrated row in this repo follows.
//
// WHAT IS HERE, AND WHAT IS NOT
//
// The types are views on the daemon's rows — the generated catalog is the
// source of truth, and every field indexes the generated row so a rename is a
// compile error. The counting, filtering, parsing, clamping and sentence rules
// are pure functions; the three async helpers (import, export text, the log-row
// view) stand beside them so the two surfaces cannot disagree about the wire.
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
 * One serializer for both shells: the V2 Import button and the legacy Export
 * button must produce the same document, or a file exported from one console
 * would not re-import cleanly in the other.
 */
export function worldExportJSON(ents: WorldEntity[], edges: WorldEdge[]): string {
  return JSON.stringify({ version: 1, world: { entities: ents, edges } }, null, 2);
}

/**
 * Relation endpoints store the entity id; the surfaces show the name.
 *
 * Both shells resolve the edges through the same map — the V2 relation table
 * and the legacy relation list must print the same name for the same edge.
 */
export function worldEntityNames(ents: WorldEntity[]): Record<string, string> {
  const names: Record<string, string> = {};
  for (const e of ents) if (e.id) names[e.id] = e.name;
  return names;
}

/**
 * How many relations the world model holds.
 *
 * The list answers `relation_count`; a daemon that sends only the edge rows
 * still yields the right number from them. The legacy page read a `relations`
 * field the daemon never sends; that dead fallback went with the move.
 */
export function worldRelationCount(data: {
  relation_count?: number | null;
  edges?: unknown[] | null;
}): number {
  if (typeof data.relation_count === "number") return data.relation_count;
  return data.edges?.length ?? 0;
}

/** The sentence an empty filtered entity list shows — the same words in both shells. */
export function worldEmptyMatch(query: string, kind: string): string {
  const q = query.trim();
  return `no entities match${q ? ` “${q}”` : ""}${kind ? ` in ${kind}` : ""}`;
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

/** The facts badge's number: every attribute row plus every non-blank alias. */
export function worldFactCount(pairs: { k: string; v: string }[], aliasesText: string): number {
  return pairs.length + aliasesText.split(",").filter((x) => x.trim()).length;
}

/** Whether a relation can be sent — two endpoints and they are not the same entity. */
export function worldRelateValid(from: string, to: string): boolean {
  return from !== "" && to !== "" && from !== to;
}

/** The success toast of a relation write — the verb printed in words. */
export function worldRelateLabel(from: string, verb: string, to: string): string {
  return `${from} ${verb.replace(/_/g, " ")} ${to}`;
}

/**
 * The confirmation an entity forget asks for — ONE object, both surfaces.
 *
 * The sentence names the entity and says its relations go with it: a bare
 * "are you sure?" hides that forgetting a node also forgets every edge to it.
 */
export function worldForgetEntityConfirm(name?: string): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: "Forget this entity?",
    message: name
      ? `“${name}” and its relations will be permanently removed from the world model.`
      : "This entity and its relations will be permanently removed from the world model.",
    confirmLabel: "Forget",
    danger: true,
  };
}

/**
 * The confirmation a relation forget asks for — ONE object, both surfaces.
 *
 * The sentence spells the edge out in its own words so the operator can check
 * they are removing the relation they clicked.
 */
export function worldForgetRelationConfirm(from: string, verb: string, to: string): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: "Forget this relation?",
    message: `“${from} ${verb} ${to}” will be removed from the world model.`,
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

/** The toast sentence one import raises — the counts the operator sees. */
export function worldImportSummary(r: WorldImportResult): string {
  const relPart = r.relations
    ? ` + ${r.importedRelations}/${r.relations} relation${r.relations === 1 ? "" : "s"}`
    : "";
  return `Imported ${r.importedEntities}/${r.entities} entit${r.entities === 1 ? "y" : "ies"}${relPart}`;
}

/** Whether an import took at least one row — the toast's tone. */
export function worldImportTone(r: WorldImportResult): "success" | "error" {
  return r.importedEntities || r.importedRelations ? "success" : "error";
}

/**
 * One `/api/world_log` row as the typed view.
 *
 * The cursor pager hands back an open row (`Record<string, unknown>`), so the
 * four fields the table prints are picked with a type guard here — the same
 * shape the daemon declares, with anything missing read as absent instead of
 * coerced into the string "undefined".
 *
 * The legacy read the row as `entity_type:entity_id` and `field` — none of
 * which the daemon sends (the row is `label`, `what`, `op`, `seq`,
 * `ts_unix_ms`) — so every legacy row was a bare badge over blank text. The
 * V2 table reads the real fields through this view.
 */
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
