// The Data Lake's rules and wire views — Knowledge › Data & Files (V2-3f-3).
//
// WHY THIS EXISTS
//
// Data Lake is the human window onto the Personal Data Lake: the structured
// collections agents build and fill, their records, and the insert/update/
// delete writes the operator does by hand. The legacy page owned every rule
// inside its component — the 60-row window, the provenance helpers, the field
// inference, the form coercion, the bespoke view maths (expense totals,
// upcoming/past agenda, task split, habit/contact order) — which is exactly
// the shape the V2 layer cannot migrate (`src/boundaries.test.ts`, R2: the
// shared layer may not import a feature).
//
// So the rules live here, and BOTH surfaces read them: the V2 row
// (`components/v2/knowledge/data.tsx`) and the legacy page
// (`features/data/components/page.tsx`), which the console still serves while
// the V2 flag is off. One copy of the rules, two renderings — the same
// discipline every migrated row in this repo follows.
//
// WHAT IS HERE, AND WHAT IS NOT
//
// The types are views on the daemon's rows — the generated catalog is the
// source of truth, and every field indexes the generated row so a rename is a
// compile error. The date rules live beside this file in `lib/datalakedate.ts`
// because the data lake stores fields verbatim; the counting, filtering,
// coercion, confirmation and bespoke-view rules are pure functions.
import { fmtTime } from "@/app/utils";
import { canonicalDate, dayKey, localDayKey, localMonthKey, monthKey } from "@/lib/datalakedate";
import type {
  DataCollectionsResponseCollectionsItem,
  DataCollectionsResponseCollectionsItemFieldsItem,
  DataInsertResponseRecord,
} from "@/app/api/types.generated";

/**
 * DATA_RECORD_WINDOW caps how many records each renderer lists at once.
 *
 * The `/api/data/records` fetch is bounded at 500, but rendering all of them
 * at once balloons the DOM — the window grows client-side via the Load-more
 * footer below the active renderer. Aggregates (expense totals, task counts,
 * section headers) keep the FULL record set; only the listed rows are
 * windowed.
 */
export const DATA_RECORD_WINDOW = 60;

/**
 * windowSplit budgets a render window across two sections (pending/done,
 * upcoming/past): the first section draws from the window first, the second
 * gets whatever budget remains, so the total rendered never exceeds `limit`.
 */
export function windowSplit<T>(first: T[], second: T[], limit: number): [T[], T[]] {
  const a = first.slice(0, limit);
  return [a, second.slice(0, Math.max(0, limit - a.length))];
}

// FieldDef is a collection field as the page reads it.
export type FieldDef = {
  name: DataCollectionsResponseCollectionsItemFieldsItem["name"];
  type?: DataCollectionsResponseCollectionsItemFieldsItem["type"];
  label?: DataCollectionsResponseCollectionsItemFieldsItem["label"];
};

export type Collection = {
  name: DataCollectionsResponseCollectionsItem["name"];
  title?: DataCollectionsResponseCollectionsItem["title"];
  icon?: DataCollectionsResponseCollectionsItem["icon"];
  view?: DataCollectionsResponseCollectionsItem["view"];
  desc?: DataCollectionsResponseCollectionsItem["desc"];
  fields?: FieldDef[] | null;
  builtin?: DataCollectionsResponseCollectionsItem["builtin"];
  system?: DataCollectionsResponseCollectionsItem["system"];
  count?: DataCollectionsResponseCollectionsItem["count"];
};

export type DataRecord = {
  id: DataInsertResponseRecord["id"];
  fields?: DataInsertResponseRecord["fields"];
  created_ms?: DataInsertResponseRecord["created_ms"];
  updated_ms?: DataInsertResponseRecord["updated_ms"];
  created_by?: DataInsertResponseRecord["created_by"];
  updated_by?: DataInsertResponseRecord["updated_by"];
};

export function fmtCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "✓" : "✗";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** `str` prints a missing field as the empty string, never "undefined". */
export function str(v: unknown): string {
  return v == null ? "" : String(v);
}

// truthy coerces a stored field (bool, "true"/"1"/"yes", number) to a boolean —
// the data lake keeps whatever the agent/user wrote, so a "done" flag may arrive
// in several shapes.
export function truthy(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") return ["true", "1", "yes", "✓", "done"].includes(v.toLowerCase());
  return false;
}

export function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export function fmtMoney(n: number): string {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function tagList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") return v.split(",").map((s) => s.trim()).filter(Boolean);
  return [];
}

// ── provenance ──────────────────────────────────────────────────────────────

export function dataRecordWriter(r: Pick<DataRecord, "created_by" | "updated_by">): string {
  return r.updated_by || r.created_by || "unknown";
}

export function dataLakeActorAgent(actor?: string): string {
  const raw = (actor || "").trim();
  if (!raw) return "";
  const idx = raw.indexOf(":");
  return idx > 0 ? raw.slice(0, idx) : raw;
}

export function dataRecordAttribution(
  r: Pick<DataRecord, "created_by" | "updated_by" | "created_ms" | "updated_ms">,
): string {
  const created = r.created_by ? `created by ${r.created_by}${r.created_ms ? ` ${fmtTime(r.created_ms)}` : ""}` : "creator unknown";
  const updated = r.updated_by ? `updated by ${r.updated_by}${r.updated_ms ? ` ${fmtTime(r.updated_ms)}` : ""}` : "";
  return [created, updated].filter(Boolean).join(" · ");
}

export function dataLakeAgents(records: Pick<DataRecord, "created_by" | "updated_by">[]): string[] {
  return Array.from(
    new Set(
      records
        .flatMap((r) => [dataLakeActorAgent(r.created_by), dataLakeActorAgent(r.updated_by)])
        .filter((x) => x.trim() !== ""),
    ),
  ).sort((a, b) => a.localeCompare(b));
}

export function filterDataRecordsByAgent(records: DataRecord[], agent: string): DataRecord[] {
  const a = agent.trim();
  if (!a) return records;
  return records.filter(
    (r) => dataLakeActorAgent(r.created_by) === a || dataLakeActorAgent(r.updated_by) === a,
  );
}

/** The edit button's tooltip — who added the row and who last touched it. */
export function dataRecordEditTitle(
  r: Pick<DataRecord, "created_by" | "created_ms" | "updated_by">,
): string {
  return `edit · added by ${r.created_by || "?"} ${fmtTime(r.created_ms)}${r.updated_by ? ` · updated by ${r.updated_by}` : ""}`;
}

// ── fields and the record form ──────────────────────────────────────────────

/**
 * The columns a collection's table prints: its schema fields when it has them,
 * otherwise the union of the visible records' keys (a collection the agent
 * seeded with records and no schema still has columns worth showing).
 */
export function fieldDefsFor(collection: Collection | null | undefined, records: DataRecord[]): FieldDef[] {
  if (collection?.fields?.length) return collection.fields;
  return Array.from(new Set(records.flatMap((r) => Object.keys(r.fields ?? {})))).map((name) => ({ name }));
}

/** The fields the record editor draws: the schema when declared, else the row's own keys. */
export function recordFieldDefs(collection: Collection, record: DataRecord | null): FieldDef[] {
  if (collection.fields?.length) return collection.fields;
  return Object.keys(record?.fields ?? {}).map((name) => ({ name }));
}

/** The initial text values of the record form — objects JSON-stringified, blanks empty. */
export function recordFormValues(defs: FieldDef[], record: DataRecord | null): Record<string, string> {
  const init: Record<string, string> = {};
  for (const f of defs) {
    const v = record?.fields?.[f.name];
    init[f.name] = v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  }
  return init;
}

/**
 * Coerce one submitted text value to the field's declared type.
 *
 * A `date` value is canonicalized AT THE SOURCE: the read side tolerates any
 * spelling, but a freehand "2026-9-5" must leave the console already canonical
 * so the optimistic row and any offline reader see the spelling every
 * comparison assumes. The kernel normalizes too (agents bypass this editor),
 * but the UI must not depend on that.
 */
export function coerceField(def: FieldDef, raw: string): unknown {
  const s = raw.trim();
  if (s === "") return null;
  if (def.type === "number" || def.type === "money") {
    const n = Number(s);
    return Number.isFinite(n) ? n : s;
  }
  if (def.type === "bool") return s === "true" || s === "1" || s === "yes" || s === "✓";
  if (def.type === "tags") return s.split(",").map((x) => x.trim()).filter(Boolean);
  if (def.type === "date") return canonicalDate(s);
  return s;
}

/** The dialog title — Add/Edit + the collection's display name + "record". */
export function dataRecordDialogTitle(collection: Collection, record: DataRecord | null): string {
  const mode = record ? "Edit" : "Add";
  return `${mode} ${collection.title || collection.name} record`;
}

/** The delete confirmation — ONE object, both surfaces. */
export function dataDeleteConfirm(r: Pick<DataRecord, "id">): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return { title: "Delete record?", message: r.id, confirmLabel: "Delete", danger: true };
}

// ── bespoke view rules ──────────────────────────────────────────────────────

/**
 * The expense view's aggregates: total, this-month total, category bars
 * (largest first) and the recent list (newest day first).
 *
 * `today` is passed in so the "this month" frame is the operator's LOCAL
 * calendar month (a stored `date` is a bare local day), and both surfaces
 * agree on the same instant under test. `dayKey`/`monthKey` canonicalize the
 * stored spelling before any compare, because the lake stores fields verbatim.
 */
export function expenseSummary(
  records: DataRecord[],
  today: Date,
): {
  total: number;
  thisMonth: number;
  categories: { category: string; amount: number }[];
  recent: DataRecord[];
} {
  const total = records.reduce((s, r) => s + num(r.fields?.amount), 0);
  const ym = localMonthKey(today);
  const thisMonth = records
    .filter((r) => monthKey(r.fields?.date) === ym)
    .reduce((s, r) => s + num(r.fields?.amount), 0);

  const byCat = new Map<string, number>();
  for (const r of records) {
    const cat = String(r.fields?.category ?? "uncategorized") || "uncategorized";
    byCat.set(cat, (byCat.get(cat) ?? 0) + num(r.fields?.amount));
  }
  const categories = [...byCat.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([category, amount]) => ({ category, amount }));

  const recent = [...records].sort((a, b) =>
    dayKey(b.fields?.date).localeCompare(dayKey(a.fields?.date)),
  );

  return { total, thisMonth, categories, recent };
}

/** The tasks view's two buckets — pending above done, each keeping input order. */
export function tasksSplit(records: DataRecord[]): { pending: DataRecord[]; done: DataRecord[] } {
  return {
    pending: records.filter((r) => !truthy(r.fields?.done)),
    done: records.filter((r) => truthy(r.fields?.done)),
  };
}

/**
 * The calendar agenda: upcoming (today and later) sorted soonest-first, past
 * (before today) sorted most-recent-first.
 *
 * `dayKey` before ANY comparison — a stored "2026-9-20" is legal, and on the
 * raw string it outranks "2026-10-05". An unreadable date keys to "" — below
 * every real day — so it lands in Past rather than being presented as upcoming.
 */
export function calendarAgenda(
  records: DataRecord[],
  today: Date,
): { upcoming: DataRecord[]; past: DataRecord[] } {
  const day = (r: DataRecord) => dayKey(r.fields?.date);
  const sorted = [...records].sort((a, b) => day(a).localeCompare(day(b)));
  const todayKey = localDayKey(today);
  return {
    upcoming: sorted.filter((r) => day(r) >= todayKey),
    past: sorted.filter((r) => day(r) < todayKey).reverse(),
  };
}

/** The habits view's order — biggest streak first. */
export function habitRows(records: DataRecord[]): DataRecord[] {
  return [...records].sort((a, b) => num(b.fields?.streak) - num(a.fields?.streak));
}

/** The contacts view's order — by display name, ascending. */
export function contactRows(records: DataRecord[]): DataRecord[] {
  return [...records].sort((a, b) => str(a.fields?.name).localeCompare(str(b.fields?.name)));
}
