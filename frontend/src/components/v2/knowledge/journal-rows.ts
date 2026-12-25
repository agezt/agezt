// What Analyst and Reflect read, turned from the daemon's own fields into the
// rows their pages draw. Pure.
import { summarize } from "@/components/v2/observe/kinds";
import type {
  AlertsResponseEventsItem,
  JournalGrepResponse,
  MemoryListResponse,
} from "@/app/api/types.generated";
import type { JournalEvent, MemoryEvent } from "@/lib/knowledge";

function journalRow(e: AlertsResponseEventsItem): JournalEvent {
  const said = summarize(e);
  return {
    ts: e.ts_unix_ms,
    kind: e.kind,
    actor: e.actor,
    subject: e.subject,
    correlation_id: e.correlation_id,
    // The summary falls back to the subject, which has its own column.
    note: said === e.subject ? undefined : said,
    data: e.payload,
  };
}

/** The journal's answer as rows, newest first; the daemon sends the oldest first. */
export function journalRows(answer?: Partial<JournalGrepResponse> | null): JournalEvent[] {
  return (answer?.events || []).map(journalRow).reverse();
}

/** The memories in use, newest first, as the daemon lists them. */
export function memoryRows(answer?: Partial<MemoryListResponse> | null): MemoryEvent[] {
  return (answer?.records || []).map((r) => ({ ...r, ts: r.last_seen_ms || r.created_ms }));
}

/**
 * The memories that took another one's place. The list holds only memories in use, so
 * the journal says which was replaced; its text is that of the one now used.
 */
export function supersededRows(
  events: readonly JournalEvent[],
  memories: readonly MemoryEvent[],
): MemoryEvent[] {
  return events.map((e) => {
    const now = memories.find((m) => m.id === e.data?.new_id);
    return {
      id: String(e.data?.new_id ?? ""),
      ts: e.ts,
      subject: now?.subject,
      content: now?.content ?? "This note is no longer in use either.",
      supersedes: String(e.data?.old_id ?? ""),
    };
  });
}
