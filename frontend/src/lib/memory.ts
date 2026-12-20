// The memory domain: what a memory record IS, how the browser groups, filters
// and searches the records it has loaded, and the sentences every memory write
// asks or reports.
//
// WHY THIS EXISTS
//
// V2-3f-5 moved the Memory surface onto the V2 layer, and the V2 layer may not
// import a feature (R2 — `boundaries.test.ts`). The Memory page carried every
// rule the section has — the profile facet namespace, the cursor page size, the
// prune cutoff, the JSON import parser, the scope fold, the search haystack,
// the visible-record fold (profile facets out, newest first), the type
// breakdown, the brand-new test, the write-log row mapping, the payload
// builders for teach/supersede and every confirm/toast sentence. Each of those
// is a product rule, not a screen detail, so it lives here and BOTH shells read
// the same copy: the V2 surface (`components/v2/knowledge/memory.tsx`), the two
// shared write dialogs (`components/v2/knowledge/memory-dialogs.tsx`) and the
// legacy page (`features/memory/components/page.tsx`).
//
// THE ONE RULE THIS FILE CHANGED ON THE WAY UP
//
// The legacy search built its haystack with a template literal:
// `` `${r.subject} ${r.content} ${r.type} …` ``. A record with no subject made
// the string "undefined" part of the haystack, so searching for "undefined"
// matched every subject-less record. `memorySearchHaystack` joins only the
// fields that ARE strings, which is what "searchable by subject/content/tag"
// always meant.
import { Brain, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import type {
  MemoryAddRequest,
  MemoryAuditResponse,
  MemoryListResponseRecordsItem,
  MemorySupersedeRequest,
} from "@/app/api/types.generated";

/** A memory record as the browser reads it — a narrowing of the daemon row. */
export type MemRecord = {
  id?: MemoryListResponseRecordsItem["id"];
  type?: MemoryListResponseRecordsItem["type"];
  subject?: MemoryListResponseRecordsItem["subject"];
  content?: MemoryListResponseRecordsItem["content"];
  confidence?: MemoryListResponseRecordsItem["confidence"];
  created_ms?: MemoryListResponseRecordsItem["created_ms"];
  last_seen_ms?: MemoryListResponseRecordsItem["last_seen_ms"];
  source_event?: MemoryListResponseRecordsItem["source_event"];
  added_by?: MemoryListResponseRecordsItem["added_by"];
  updated_by?: MemoryListResponseRecordsItem["updated_by"];
  tags?: MemoryListResponseRecordsItem["tags"];
};

/** The hygiene audit as the browser reads it. */
export type MemoryAudit = {
  total?: MemoryAuditResponse["total"];
  usable?: MemoryAuditResponse["usable"];
  expired?: MemoryAuditResponse["expired"];
  suspended?: MemoryAuditResponse["suspended"];
  contradiction_load?: MemoryAuditResponse["contradiction_load"];
  contradictions?: MemoryAuditResponse["contradictions"];
};

/** The shape the shared confirm panel takes. */
export type MemoryConfirm = {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
};

/** Toast tone the shared feedback provider accepts for these flows. */
export type MemoryToastTone = "success" | "info" | "error";

// PROFILE_PREFIX namespaces the learned operator-profile facets (M1000): they are
// ordinary PREFERENCE records the daemon injects into every run.
export const PROFILE_PREFIX = "operator profile: ";

// MEM_PAGE_SIZE is the cursor-pager page size for /api/memory: a busy store no
// longer ships every record on first paint — the view loads a page at a time.
export const MEM_PAGE_SIZE = 100;

// MEM_LOG_PAGE_SIZE is the cursor-pager page size for the journal-backed write
// history (/api/memory_log).
export const MEM_LOG_PAGE_SIZE = 50;

// MEMORY_EXPORT_LIMIT is the snapshot the Export action asks for: the server's
// 1000-record page cap, so a backup is not silently truncated to the pages
// loaded on screen.
export const MEMORY_EXPORT_LIMIT = "1000";

// MEMORY_EXPORT_FILE is the filename the browser saves the export under.
export const MEMORY_EXPORT_FILE = "agezt-memory.json";

// PRUNE_DAYS is the cutoff the Prune action hard-deletes soft-deleted records
// past (M857) — the "no memory-bomb" sweep. Dry-run first, then confirm.
export const PRUNE_DAYS = 30;

// MEM_TYPES are the record types an operator would manually teach. The agent
// also writes SUMMARY/RELATION on its own; those are not useful to hand-author.
export const MEM_TYPES = ["FACT", "PREFERENCE", "OBSERVATION"] as const;
export type MemoryType = (typeof MEM_TYPES)[number];

// MEM_TYPE_META is the picker's vocabulary: the value, its lowercase label and
// the icon each type wears.
export const MEM_TYPE_META: { type: MemoryType; label: string; icon: LucideIcon }[] = [
  { type: "FACT", label: "fact", icon: Brain },
  { type: "PREFERENCE", label: "preference", icon: UserRound },
  { type: "OBSERVATION", label: "observation", icon: Sparkles },
];

// parseMemoryJSON normalises an exported memory file into a list of re-addable
// `memory_add` arg objects. Accepts a bare array, a {memory:[…]} or a {records:[…]}
// wrapper (the list shape). Keeps only entries with content (what the daemon
// requires), carrying optional subject/type/confidence; drops kernel-assigned
// identity/lifecycle fields (id/timestamps/source_event/tags) so a re-add stores
// fresh — though memory is content-addressed, so re-importing the same fact dedupes
// rather than duplicating. Throws on bad JSON / nothing valid.
export function parseMemoryJSON(text: string): MemoryAddRequest[] {
  const data = JSON.parse(text);
  const arr = Array.isArray(data)
    ? data
    : Array.isArray((data as { memory?: unknown[] })?.memory)
      ? (data as { memory: unknown[] }).memory
      : Array.isArray((data as { records?: unknown[] })?.records)
        ? (data as { records: unknown[] }).records
        : null;
  if (!arr) throw new Error("expected an array of memories (or a {memory:[…]} / {records:[…]} wrapper)");
  const out: MemoryAddRequest[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const r = raw as Record<string, unknown>;
    const content = typeof r.content === "string" ? r.content.trim() : "";
    if (!content) continue;
    const args: MemoryAddRequest = { content };
    if (typeof r.subject === "string" && r.subject.trim()) args.subject = r.subject.trim();
    if (typeof r.type === "string" && r.type.trim()) args.type = r.type.trim().toUpperCase();
    if (typeof r.confidence === "number" && r.confidence > 0) args.confidence = r.confidence;
    out.push(args);
  }
  if (out.length === 0) throw new Error("no valid memories (each needs content) found");
  return out;
}

// memoryExportJSON is the backup the Export action writes: the daemon's records
// under a versioned wrapper, pretty-printed.
export function memoryExportJSON(records: readonly MemRecord[]): string {
  return JSON.stringify({ version: 1, memory: records }, null, 2);
}

// memoryRecordScope is the scope a record belongs to: "" for the shared brain,
// "<agent>" for that agent's private notes (M915).
export function memoryRecordScope(r: MemRecord): string {
  return r.tags?.scope || "";
}

// memorySearchHaystack is the lowercased text a query is matched against: the
// subject, the content, the type and every tag value. Absent fields join
// nothing — a record with no subject must not match the word "undefined".
export function memorySearchHaystack(r: MemRecord): string {
  const tags = Object.values(r.tags || {});
  return [r.subject, r.content, r.type, ...tags]
    .filter((v): v is string => typeof v === "string" && v !== "")
    .join(" ")
    .toLowerCase();
}

// memoryMatchesQuery is the cheap case-insensitive search over the haystack.
export function memoryMatchesQuery(r: MemRecord, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return memorySearchHaystack(r).includes(needle);
}

// memoryProfile is the learned operator profile (M1000): PREFERENCE facets on
// reserved subjects. They have their own card, so the general list leaves them
// out.
export function memoryProfile(records: readonly MemRecord[]): MemRecord[] {
  return records.filter((r) => (r.subject || "").startsWith(PROFILE_PREFIX));
}

// memoryVisibleRecords is the record list the page actually draws: profile
// facets out, newest first, then the scope filter, then the search over the
// loaded pages.
export function memoryVisibleRecords(
  records: readonly MemRecord[],
  query: string,
  scopeFilter: string | null,
): MemRecord[] {
  let list = [...records]
    .filter((r) => !(r.subject || "").startsWith(PROFILE_PREFIX))
    .sort((a, b) => (b.created_ms || 0) - (a.created_ms || 0));
  if (scopeFilter !== null) list = list.filter((r) => memoryRecordScope(r) === scopeFilter);
  if (!query.trim()) return list;
  return list.filter((r) => memoryMatchesQuery(r, query));
}

// memoryByType drives the type breakdown over all LOADED records (not the
// filtered view). A record with no type counts as FACT.
export function memoryByType(records: readonly MemRecord[]): { label: string; count: number }[] {
  const counts: Record<string, number> = {};
  for (const r of records) {
    const label = (r.type || "FACT").toUpperCase();
    counts[label] = (counts[label] || 0) + 1;
  }
  return Object.entries(counts).map(([label, count]) => ({ label, count }));
}

// memoryScopes is the per-agent memory map (M915): the shared count and each
// private scope's count, most populated first — the scope filter's chips.
export function memoryScopes(records: readonly MemRecord[]): {
  shared: number;
  scoped: [string, number][];
} {
  const counts = new Map<string, number>();
  let shared = 0;
  for (const r of records) {
    const s = memoryRecordScope(r);
    if (s) counts.set(s, (counts.get(s) || 0) + 1);
    else shared++;
  }
  return { shared, scoped: [...counts.entries()].sort((a, b) => b[1] - a[1]) };
}

// The scope filter is a string | null where null means "every scope" and ""
// means the shared brain. A chip id must be a non-empty string, so the control
// carries a "scope:" prefix for scopes — "*" stands for "all" and "scope:" for
// shared. These two functions are the whole translation, so a chip id can
// never be mistaken for an agent slug.
export const MEMORY_SCOPE_ALL = "*";
const MEMORY_SCOPE_CHIP_PREFIX = "scope:";

export function memoryScopeChipId(scope: string): string {
  return `${MEMORY_SCOPE_CHIP_PREFIX}${scope}`;
}

export function memoryScopeFilterId(scopeFilter: string | null): string {
  return scopeFilter === null ? MEMORY_SCOPE_ALL : memoryScopeChipId(scopeFilter);
}

export function memoryScopeFromChipId(id: string): string | null {
  if (id === MEMORY_SCOPE_ALL) return null;
  return id.startsWith(MEMORY_SCOPE_CHIP_PREFIX) ? id.slice(MEMORY_SCOPE_CHIP_PREFIX.length) : null;
}

// memoryBrandNew says the brain nobody has taught yet: nothing loaded, nothing
// in the store, no search narrowing the view and no usable record in the
// audit. The page leads with the empty state instead of three panels of
// nothing; the diagnostics return with the first memory.
export function memoryBrandNew(args: {
  loading: boolean;
  recordCount: number;
  total: number | null;
  query: string;
  usable: number;
}): boolean {
  return (
    !args.loading &&
    args.recordCount === 0 &&
    (args.total ?? 0) === 0 &&
    args.query.trim() === "" &&
    args.usable === 0
  );
}

// memoryTeachPayload is the `memory_add` body: trimmed content, trimmed
// subject (empty when the operator left it blank) and the chosen type.
export function memoryTeachPayload(content: string, subject: string, type: string): MemoryAddRequest {
  return { content: content.trim(), subject: subject.trim(), type };
}

// memorySupersedePayload is the `memory_supersede` body (M731). Memory is
// content-addressed and immutable, so "editing" means SUPERSEDING: a new record
// is written and the old one's superseded_by points to it. The old record keeps
// its confidence when it had one.
export function memorySupersedePayload(
  record: MemRecord,
  content: string,
  subject: string,
  type: string,
): MemorySupersedeRequest {
  const args: MemorySupersedeRequest = {
    old_id: record.id ?? "",
    content: content.trim(),
    subject: subject.trim(),
    type,
  };
  if (record.confidence != null) args.confidence = record.confidence;
  return args;
}

// The dialog and form headings. The teach dialog has one fixed title; the
// revise dialog names the record (subject, else "memory"), and its form header
// names the subject being typed (else the record id).
export const MEMORY_TEACH_TITLE = "Teach memory";

export function memoryReviseTitle(record: Pick<MemRecord, "subject">): string {
  return `Revise ${record.subject || "memory"}`;
}

export function memoryReviseHeading(record: Pick<MemRecord, "id" | "subject">): string {
  return (record.subject || "").trim() || record.id || "Memory revision";
}

// A write-log row as the browser reads it (/api/memory_log ops).
export type MemoryWriteRow = {
  seq: number;
  op: string;
  recordId: string;
  agent: string;
  summary: string;
  ts: number | null;
};

export function memoryWriteRow(row: Record<string, unknown>): MemoryWriteRow {
  return {
    seq: Number(row.seq ?? 0),
    op: String(row.op || ""),
    recordId: String(row.record_id || ""),
    agent: String(row.agent || ""),
    summary: String(row.summary || ""),
    ts: typeof row.ts_unix_ms === "number" ? row.ts_unix_ms : null,
  };
}

// ── the sentences every memory write asks or reports ───────────────────────

// memoryForgetConfirm is the ONE forget confirmation both shells ask.
export function memoryForgetConfirm(subject?: string): MemoryConfirm {
  return {
    title: "Forget this memory?",
    message: subject ? `“${subject}” will be permanently removed.` : "This memory will be permanently removed.",
    confirmLabel: "Forget",
    danger: true,
  };
}

// memoryPromoteConfirm is the selective-sharing valve (M915): the owner promotes
// a private note into the shared memory every agent recalls.
export function memoryPromoteConfirm(scope: string, subject?: string): MemoryConfirm {
  return {
    title: "Share this memory with every agent?",
    message: `${subject ? `“${subject}” is` : "This note is"} currently private to “${scope}”. Promoting moves it into the shared memory all agents recall.`,
    confirmLabel: "Share",
  };
}

// memoryBulkForgetConfirm is the one-shot soft delete over the selection.
export function memoryBulkForgetConfirm(count: number): MemoryConfirm {
  return {
    title: `Forget ${count} memory record${count === 1 ? "" : "s"}?`,
    message: "Soft-delete — the records stay recoverable until the next prune.",
    confirmLabel: "Forget",
    danger: true,
  };
}

// memoryPruneConfirm is the hard-delete sweep over soft-deleted records older
// than the cutoff.
export function memoryPruneConfirm(count: number, days = PRUNE_DAYS): MemoryConfirm {
  return {
    title: "Prune old deleted memories?",
    message: `${count} forgotten/superseded record${count === 1 ? "" : "s"} older than ${days} days will be permanently removed. Active memories are never touched.`,
    confirmLabel: "Prune",
    danger: true,
  };
}

// memoryTidyConfirm collapses near-duplicate auto-distilled notes (M994): the
// strongest note per subject is kept, the rest forgotten (reversible).
export function memoryTidyConfirm(count: number): MemoryConfirm {
  return {
    title: "Tidy duplicate distilled notes?",
    message: `${count} near-duplicate auto-distilled note${count === 1 ? "" : "s"} will be collapsed — the strongest note per subject is kept, the rest forgotten (reversible). Curated memories you wrote are never touched.`,
    confirmLabel: "Tidy",
  };
}

// memoryCleanConfirm deletes active records that look like logs or low-value
// automatic notes — log output is not memory.
export function memoryCleanConfirm(count: number): MemoryConfirm {
  return {
    title: "Clean low-value memories?",
    message: `${count} record${count === 1 ? "" : "s"} look like logs, transient notes, or low-value automatic memories. They will be permanently deleted because log output is not memory.`,
    confirmLabel: "Delete",
  };
}

export function memoryPruneNothingToast(days = PRUNE_DAYS): string {
  return `Nothing to prune — no soft-deleted records older than ${days} days`;
}

export function memoryPruneDoneToast(count: number): string {
  return `Pruned ${count} record(s)`;
}

export function memoryTidyNothingToast(): string {
  return "Nothing to tidy — no duplicate distilled notes";
}

export function memoryTidyDoneToast(count: number): string {
  return `Collapsed ${count} duplicate note(s)`;
}

export function memoryCleanNothingToast(): string {
  return "Nothing to clean — no low-value active memories found";
}

export function memoryCleanDoneToast(count: number): string {
  return `Deleted ${count} low-value record(s)`;
}

export function memoryBulkForgetDoneToast(count: number): string {
  return `Forgot ${count} record${count === 1 ? "" : "s"}`;
}

export function memoryLearnedToast(subject: string): string {
  return subject ? `Learned: “${subject}”` : "Memory added";
}

export function memoryImportToast(added: number, total: number): {
  message: string;
  tone: MemoryToastTone;
} {
  return {
    message: `Imported ${added}/${total} memor${total === 1 ? "y" : "ies"}`,
    tone: added ? "success" : "error",
  };
}

// memoryProfileRebuiltToast reports what Rebuild actually wrote (M1000). An
// empty store is not an error — it is "nothing to learn from yet".
export function memoryProfileRebuiltToast(facets: number, input: number): {
  message: string;
  tone: MemoryToastTone;
} {
  return input === 0
    ? { message: "Nothing to learn from yet — no accumulated memory", tone: "info" }
    : {
        message: `Operator profile rebuilt: ${facets} facet${facets === 1 ? "" : "s"} from ${input} memories`,
        tone: "success",
      };
}

// The fixed success sentences the write flows toast.
export const MEMORY_FORGOTTEN_TOAST = "Memory forgotten";
export const MEMORY_REVISED_TOAST = "Memory revised";
export const MEMORY_PROMOTED_TOAST = "Memory shared with every agent";

// memoryOpFailedToast is every failure toast the memory writes emit: "<op>
// failed: <reason>", where op is the action's own name ("forget", "prune",
// "tidy", "clean", "promote", "bulk forget", "export", "Import").
export function memoryOpFailedToast(op: string, err: unknown): string {
  return `${op} failed: ${err instanceof Error ? err.message : String(err)}`;
}
