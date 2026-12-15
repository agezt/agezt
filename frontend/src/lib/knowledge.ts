// The Thinking Partners' rules and wire views — Knowledge › Thinking
// Partners (V2-3f-1).
//
// WHY THIS EXISTS
//
// Research, Analyst and Reflect are three small surfaces over the same two
// daemon streams — `/api/journal` and `/api/memory/audit` — plus one planner
// call, `/api/research/ask`. The legacy pages each declared their own copy of
// the journal and memory row and their own filter/count rules; the V2 layer
// may not import a feature (`src/boundaries.test.ts`, R2), so the rules and
// the views move UP here and BOTH shells read the one copy.
//
// WHAT IS HERE, AND WHAT IS NOT
//
// The types are views on the daemon's rows — the generated catalog is the
// source of truth, and `payloadtypes.ratchet.test.ts` pins every field named
// by hand. The counting, filtering and reflection rules are pure functions.
// Nothing here fetches, renders or knows about React.
import type { ResearchAskResponse } from "@/app/api/types.generated";

/** One journal event, as `/api/journal` answers it. */
export interface JournalEvent {
  ts?: number;
  kind?: string;
  actor?: string;
  subject?: string;
  correlation_id?: string;
  note?: string;
  data?: Record<string, unknown>;
}

/** One memory audit record, as `/api/memory/audit` answers it. */
export interface MemoryEvent {
  id?: string;
  ts?: number;
  subject?: string;
  type?: string;
  content?: string;
  confidence?: number;
  evidence?: string;
  superseded_by?: string;
  supersedes?: string;
}

/**
 * The browser's view of the daemon's answer to `/api/research/ask`.
 *
 * The daemon names the answer `markdown`, sends the sub-questions as plain
 * strings, and gives every claim a verdict (supported / refuted / uncertain).
 * One of the two legacy panels that was wrong read `answer`,
 * `sub_questions[].question` and `verified_claims[].verified` — none of which
 * the daemon sends — so every section of it rendered empty. The real names
 * live here, each indexing the generated row so a rename is a compile error.
 */
export interface ResearchResult {
  markdown?: ResearchAskResponse["markdown"];
  sub_questions?: ResearchAskResponse["sub_questions"];
  sources?: ResearchAskResponse["sources"];
  claims?: ResearchAskResponse["claims"];
  notes?: ResearchAskResponse["notes"];
  confidence?: ResearchAskResponse["confidence"];
  cited_sources?: ResearchAskResponse["cited_sources"];
  question?: ResearchAskResponse["question"];
  verified?: ResearchAskResponse["verified"];
  correlation_id?: ResearchAskResponse["correlation_id"];
}

/** The empty answer — what both Research surfaces start from. */
export const DEFAULT_RESEARCH_RESULT: ResearchResult = {};

/** How many past questions the sidebar keeps. */
export const RESEARCH_HISTORY_SIZE = 8;

/** The bounds the planner accepts, and what the form starts at. */
export const RESEARCH_SUB_QUESTIONS = { min: 1, max: 8 } as const;
export const RESEARCH_SOURCES = { min: 1, max: 20 } as const;
export const RESEARCH_CLAIMS = { min: 1, max: 20 } as const;
export const RESEARCH_DEFAULTS = { subQuestions: 3, sources: 5, claims: 5 } as const;

/** The journal read's bounds — what Analyst asks for and lets the operator change. */
export const JOURNAL_LIMIT = { min: 10, max: 500, initial: 50 } as const;

/** How many actors the Actor distribution names. */
export const JOURNAL_TOP_ACTORS = 8;

/** Reflect reads this many journal rows, names this many subjects, shows these many entries. */
export const REFLECT_JOURNAL_LIMIT = "80";
export const REFLECT_TOP_SUBJECTS = 10;
export const REFLECT_JOURNAL_ENTRIES = 30;

/** The journal kinds that are the daemon reasoning about itself. */
export const REFLECTIVE_KINDS: ReadonlySet<string> = new Set([
  "memory.write",
  "memory.supersede",
  "policy.decision",
  "run.fail",
  "approval.request",
  "approval.decide",
]);

/** What a lesson sounds like, and what a correction sounds like. */
const LESSON_RE = /(learned|lesson|next time|in future|remember|keep in mind|don't forget)/i;
const CORRECTION_RE = /(mistake|wrong|reverted|rolled back|fixed|fixed-up)/i;

/**
 * The tone a journal kind paints in — a NAME, not a colour string, so the V2
 * badge and the legacy pill each speak their own vocabulary.
 */
export type JournalTone = "neutral" | "accent" | "good" | "warn" | "bad" | "info";

const KIND_TONE: Record<string, JournalTone> = {
  "policy.decision": "warn",
  "provider.fallback": "bad",
  "tool.invoke": "accent",
  "tool.result": "good",
  "memory.write": "info",
  "memory.supersede": "info",
  "run.start": "good",
  "run.end": "good",
  "run.fail": "bad",
  "approval.request": "warn",
  "approval.decide": "good",
  "channel.message": "neutral",
};

/** The tone of one journal kind; an unknown kind is neutral, never an error. */
export function journalKindTone(kind?: string): JournalTone {
  return (kind && KIND_TONE[kind]) || "neutral";
}

/**
 * Clamp a typed number into a control's bounds.
 *
 * A non-number leaves the value where it was — typing a minus sign on the way
 * to `12` must not snap the field to the minimum.
 */
export function boundedCount(raw: string, current: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return current;
  return Math.max(min, Math.min(max, n));
}

/** The journal's kinds, most frequent first. */
export function journalKinds(events: readonly JournalEvent[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const e of events) {
    if (!e.kind) continue;
    counts.set(e.kind, (counts.get(e.kind) || 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
}

/** The journal's actors, most frequent first, capped. */
export function journalActors(
  events: readonly JournalEvent[],
  limit = JOURNAL_TOP_ACTORS,
): [string, number][] {
  const counts = new Map<string, number>();
  for (const e of events) {
    if (!e.actor) continue;
    counts.set(e.actor, (counts.get(e.actor) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);
}

/**
 * Filter the journal by kind and free text.
 *
 * The text matches the fields an operator can SEE in the row (kind, actor,
 * subject, correlation id, note) plus the event's own `data`, case-insensitive.
 */
export function journalFilter(
  events: readonly JournalEvent[],
  kind: string,
  text: string,
): JournalEvent[] {
  const txt = text.trim().toLowerCase();
  return events.filter((e) => {
    if (kind !== "all" && e.kind !== kind) return false;
    if (!txt) return true;
    const blob = [
      e.kind,
      e.actor,
      e.subject,
      e.correlation_id,
      e.note,
      JSON.stringify(e.data || {}),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return blob.includes(txt);
  });
}

/** Whether a research answer has anything to show. */
export function researchHasResult(result: ResearchResult): boolean {
  return (
    !!result.markdown ||
    (result.sub_questions?.length ?? 0) > 0 ||
    (result.sources?.length ?? 0) > 0
  );
}

/** The memory rows a reflection is built from — `audit` first, then `memories`. */
export function memoryAuditList(mem: unknown): MemoryEvent[] {
  const m = (mem ?? {}) as { audit?: MemoryEvent[] | null; memories?: MemoryEvent[] | null };
  return m.audit || m.memories || [];
}

/** The journal rows a reflection is built from. */
export function journalList(jour: unknown): JournalEvent[] {
  const j = (jour ?? {}) as { events?: JournalEvent[] | null };
  return j.events || [];
}

/** The lessons the daemon wrote for itself. */
export function reflectLessons(memories: readonly MemoryEvent[]): MemoryEvent[] {
  return memories.filter((m) => !!m.content && LESSON_RE.test(m.content));
}

/** The corrections — from memory records AND journal notes, in that order. */
export function reflectCorrections(
  memories: readonly MemoryEvent[],
  journal: readonly JournalEvent[],
): (MemoryEvent | JournalEvent)[] {
  return [
    ...memories.filter((m) => !!m.content && CORRECTION_RE.test(m.content)),
    ...journal.filter((j) => !!j.note && CORRECTION_RE.test(j.note)),
  ];
}

/** The memories that replaced, or were replaced by, another record. */
export function reflectSupersedes(memories: readonly MemoryEvent[]): MemoryEvent[] {
  return memories.filter((m) => !!m.superseded_by || !!m.supersedes);
}

/** The subjects reflected about most, across memory and journal. */
export function reflectSubjects(
  memories: readonly MemoryEvent[],
  journal: readonly JournalEvent[],
  limit = REFLECT_TOP_SUBJECTS,
): [string, number][] {
  const counts = new Map<string, number>();
  for (const e of [...memories, ...journal]) {
    if (!e.subject) continue;
    counts.set(e.subject, (counts.get(e.subject) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);
}

/** The reflective journal entries, newest first as the daemon sent them, capped. */
export function reflectJournal(
  journal: readonly JournalEvent[],
  limit = REFLECT_JOURNAL_ENTRIES,
): JournalEvent[] {
  return journal.filter((j) => !!j.kind && REFLECTIVE_KINDS.has(j.kind)).slice(0, limit);
}
