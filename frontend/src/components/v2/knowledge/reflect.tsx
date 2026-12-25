// Reflect: what the daemon has learned, where it corrected itself, and what it keeps
// coming back to.
//
// The notes and the journal are read apart. When one of them cannot be read, the parts
// that need it say so instead of looking empty, and the other parts still show.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON } from "@/app/api";
import { cn, fmtWhen } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { journalRows, memoryRows, supersededRows } from "@/components/v2/knowledge/journal-rows";
import { PROFILE_PREFIX } from "@/lib/memory";
import {
  REFLECT_JOURNAL_LIMIT,
  reflectCorrections,
  reflectJournal,
  reflectLessons,
  reflectSubjects,
  type JournalEvent,
  type MemoryEvent,
} from "@/lib/knowledge";
import { Bars } from "./bars";
import { JournalList } from "./journal-list";
import { More } from "./more";
import { useAgentNames } from "./who";
import { eventSentence } from "./words";

const ENTRIES = 6;

function reasonOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A correction is a note, or an entry of the journal. */
function isNote(m: MemoryEvent | JournalEvent): m is MemoryEvent {
  return "content" in m;
}

interface Line {
  key: string;
  text: string;
  about?: string;
  ts?: number;
}

export function ReflectV2() {
  const names = useAgentNames();
  // null until it was read once; after that the last good reading stays.
  const [memories, setMemories] = React.useState<MemoryEvent[] | null>(null);
  const [journal, setJournal] = React.useState<JournalEvent[] | null>(null);
  const [replaced, setReplaced] = React.useState<JournalEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [memError, setMemError] = React.useState<string | null>(null);
  const [journalError, setJournalError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    const [mem, jour] = await Promise.all([
      getJSON("/api/memory", { limit: "500" }).then(
        (r) => ({ ok: true as const, r }),
        (e: unknown) => ({ ok: false as const, error: reasonOf(e) }),
      ),
      Promise.all([
        getJSON("/api/journal", { limit: REFLECT_JOURNAL_LIMIT }),
        getJSON("/api/journal", { kind: "memory.superseded", limit: "50" }),
      ]).then(
        ([recent, superseded]) => ({ ok: true as const, recent, superseded }),
        (e: unknown) => ({ ok: false as const, error: reasonOf(e) }),
      ),
    ]);
    if (mem.ok) setMemories(memoryRows(mem.r));
    setMemError(mem.ok ? null : mem.error);
    if (jour.ok) {
      setJournal(journalRows(jour.recent));
      setReplaced(journalRows(jour.superseded));
    }
    setJournalError(jour.ok ? null : jour.error);
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const notes = React.useMemo(() => memories ?? [], [memories]);
  const entries = React.useMemo(() => journal ?? [], [journal]);
  const lessons = React.useMemo(
    () => reflectLessons(notes).map((m, i): Line => ({ key: m.id || `l${i}`, text: m.content ?? "", about: m.subject, ts: m.ts })),
    [notes],
  );
  const corrections = React.useMemo(
    () =>
      reflectCorrections(notes, entries).map(
        (m, i): Line =>
          isNote(m)
            ? { key: m.id || `c${i}`, text: m.content ?? "", about: m.subject, ts: m.ts }
            : { key: `j${i}`, text: eventSentence(m), about: m.subject, ts: m.ts },
      ),
    [notes, entries],
  );
  const changed = React.useMemo(() => supersededRows(replaced, notes), [replaced, notes]);
  const subjects = React.useMemo(() => reflectSubjects(notes, entries), [notes, entries]);
  const decisions = React.useMemo(() => reflectJournal(entries), [entries]);

  const read = memories !== null || journal !== null;
  const nothing = !memError && !journalError && notes.length === 0 && entries.length === 0;

  return (
    <Page
      title="Reflect"
      description="What your agents have learned, and where they corrected themselves."
      className="gap-section"
      actions={
        <Button
          variant="ghost"
          size="icon"
          onClick={() => void refresh()}
          disabled={loading}
          title="Refresh"
          aria-label={loading ? "Refreshing…" : "Refresh"}
        >
          <RefreshCw className={cn(loading && "animate-spin")} />
        </Button>
      }
    >
      {memError && <ErrorState title="The notes could not be read" message={memError} onRetry={() => void refresh()} />}
      {journalError && (
        <ErrorState title="The journal could not be read" message={journalError} onRetry={() => void refresh()} />
      )}

      {!read ? (
        loading && <LoadingState label="Reflect" />
      ) : nothing ? (
        <EmptyState
          title="Nothing to look back on yet"
          description="Once your agents have worked for a while, the lessons they wrote down and the mistakes they put right appear here."
        />
      ) : (
        <div className="grid gap-section lg:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="flex min-w-0 flex-col gap-section">
            {memories && <Lines title="Lessons" lines={lessons} empty="No lesson has been written down yet." />}
            <Lines
              title="Corrections"
              lines={corrections}
              empty={
                memories && journal
                  ? "Nothing had to be put right so far."
                  : `None in the ${memories ? "notes" : "journal"}; the ${memories ? "journal" : "notes"} could not be read.`
              }
            />
            {journal && (
              <Section title="Decisions and changes" note="What was asked, allowed, refused or went wrong, and what was noted.">
                {decisions.length === 0 ? (
                  <p className="text-sm text-ink-muted">None of that has happened yet.</p>
                ) : (
                  <JournalList label="Decisions and changes" events={decisions} names={names} />
                )}
              </Section>
            )}
          </div>

          <aside aria-label="Over time" className="flex min-w-0 flex-col gap-section">
            <Bars title="What comes up most" entries={subjects.map(([s, n]) => ({ key: s, label: s.startsWith(PROFILE_PREFIX) ? `About you: ${s.slice(PROFILE_PREFIX.length)}` : s, count: n }))} />
            {journal && (
              <Section title="Changed its mind">
                {changed.length === 0 ? (
                  <p className="text-sm text-ink-muted">No note has been replaced yet.</p>
                ) : (
                  <ul className="flex flex-col gap-inline">
                    {changed.map((m, i) => (
                      <li key={`${m.id}-${i}`} className="text-sm" title={`Note ${m.id} took the place of ${m.supersedes}`}>
                        <p className="line-clamp-4 break-words text-ink-primary">
                          {memories ? m.content : "The note could not be read."}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {[m.subject, fmtWhen(m.ts)].filter(Boolean).join(", ")}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}
          </aside>
        </div>
      )}
    </Page>
  );
}

/** Sentences worth reading, a few at a time. */
function Lines({ title, lines, empty }: { title: string; lines: Line[]; empty: string }) {
  const [shown, setShown] = React.useState(ENTRIES);
  const left = lines.length - shown;
  return (
    <Section title={title}>
      {lines.length === 0 ? (
        <p className="text-sm text-ink-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-line-subtle">
          {lines.slice(0, shown).map((l) => (
            <li key={l.key} className="py-inline">
              <p className="max-w-prose whitespace-pre-wrap break-words text-base text-ink-primary">{l.text}</p>
              <p className="mt-1 text-xs text-ink-muted">{[l.about, fmtWhen(l.ts)].filter(Boolean).join(", ")}</p>
            </li>
          ))}
        </ul>
      )}
      {left > 0 && <More label={`Show ${left} more`} onMore={() => setShown(lines.length)} />}
    </Section>
  );
}
