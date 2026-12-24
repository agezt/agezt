// V2 Reflect — the third Thinking Partner.
//
// WHY THIS EXISTS
//
// Reflect reads what the daemon has been telling itself: the memories in use
// and the journal, grouped so a lesson, a correction, a superseded
// memory and a reflective entry each land where the operator can see them.
//
// The legacy page already did that, but two things in it were wrong rather
// than ugly:
//
//   - a FAILED read was swallowed. The two reads were wrapped in their own
//     `.catch(() => ({…}))`, so the page's `error` state could never fire and
//     a daemon that did not answer read as "No explicit lessons captured yet."
//     and "No corrections recorded yet." — a lie about the daemon's memory;
//   - the four cards sniffed their own children to decide whether they were
//     empty (`children.props.children.every(c => !c)`), which is a layout
//     detail deciding a product question.
//
// The V2 surface keeps the same four cards and the same journal list, and
// fixes both: each read reports its own failure in an `ErrorState` with a
// retry, the other read still draws, and every card takes an explicit
// `isEmpty` from the same list it renders. The rules and views moved UP to
// `lib/knowledge.ts` (R2), read by BOTH the legacy page and this one.
import * as React from "react";
import { Brain, ChevronRight, Lightbulb, RefreshCw, Repeat } from "lucide-react";
import { getJSON } from "@/app/api";
import { cn, fmtAgo } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { journalRows, memoryRows, supersededRows } from "@/components/v2/knowledge/journal-rows";
import {
  REFLECT_JOURNAL_LIMIT,
  journalKindTone,
  reflectCorrections,
  reflectJournal,
  reflectLessons,
  reflectSubjects,
  type JournalEvent,
  type MemoryEvent,
} from "@/lib/knowledge";

/** Why a read failed, as a sentence the page can print. */
function reasonOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Whether a correction came from a memory record (`content`) or a journal note. */
function isMemoryEntry(m: MemoryEvent | JournalEvent): m is MemoryEvent {
  return "content" in m;
}

export function ReflectV2() {
  const [memories, setMemories] = React.useState<MemoryEvent[]>([]);
  const [journal, setJournal] = React.useState<JournalEvent[]>([]);
  const [replaced, setReplaced] = React.useState<JournalEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loaded, setLoaded] = React.useState(false);
  const [memError, setMemError] = React.useState<string | null>(null);
  const [journalError, setJournalError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setMemError(null);
    setJournalError(null);
    // The two reads settle independently: one failing must not hide the other,
    // and each failure is reported where its own cards are.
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
    else setMemError(mem.error);
    if (jour.ok) {
      setJournal(journalRows(jour.recent));
      setReplaced(journalRows(jour.superseded));
    } else setJournalError(jour.error);
    setLoading(false);
    setLoaded(true);
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const lessons = React.useMemo(() => reflectLessons(memories), [memories]);
  const corrections = React.useMemo(
    () => reflectCorrections(memories, journal),
    [memories, journal],
  );
  const supersedes = React.useMemo(() => supersededRows(replaced, memories), [replaced, memories]);
  const bySubject = React.useMemo(() => reflectSubjects(memories, journal), [memories, journal]);
  const reflectiveJournal = React.useMemo(() => reflectJournal(journal), [journal]);

  return (
    <Page
      icon={Brain}
      title="Reflect"
      description="Read what the daemon has been telling itself: lessons written, corrections made, memories superseded, and decisions logged."
      width="wide"
      actions={
        <>
          <Badge tone="accent">Thinking partner</Badge>
          <Button variant="ghost" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            {loading ? "Refreshing…" : "Refresh"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-block px-gutter pb-section">
        {memError && (
          <ErrorState
            title="The memories could not be read"
            message={`${memError} — the memory cards below are empty because the read failed.`}
            onRetry={() => void refresh()}
          />
        )}
        {journalError && (
          <ErrorState
            title="The journal could not be read"
            message={`${journalError} — the journal list below is empty because the read failed.`}
            onRetry={() => void refresh()}
          />
        )}

        {!loaded ? (
          <LoadingState label="Reflect" />
        ) : (
          <>
            <div className="grid gap-block lg:grid-cols-2">
              <ReflectCard
                title="Lessons written"
                icon={Lightbulb}
                empty="No explicit lessons captured yet."
                isEmpty={lessons.length === 0}
              >
                <ul className="flex flex-col gap-field-gap">
                  {lessons.map((m, i) => (
                    <li
                      key={m.id || i}
                      className="rounded-control border border-status-good/30 bg-status-good/5 px-inline py-row-gap text-xs text-ink-primary"
                    >
                      <div className="flex items-center justify-between gap-field-gap text-[10px] uppercase tracking-wide text-ink-muted">
                        <span>{m.subject || "—"}</span>
                        <span>{fmtAgo(m.ts)}</span>
                      </div>
                      <p className="mt-1 leading-relaxed">{m.content}</p>
                    </li>
                  ))}
                </ul>
              </ReflectCard>

              <ReflectCard
                title="Corrections"
                icon={Repeat}
                empty="No corrections recorded yet."
                isEmpty={corrections.length === 0}
              >
                <ul className="flex flex-col gap-field-gap">
                  {corrections.map((m, i) => {
                    const memory = isMemoryEntry(m);
                    return (
                      <li
                        key={(memory ? m.id : `${m.kind || "j"}-${i}`) || i}
                        className="rounded-control border border-status-warn/30 bg-status-warn/5 px-inline py-row-gap text-xs text-ink-primary"
                      >
                        <div className="flex items-center justify-between gap-field-gap text-[10px] uppercase tracking-wide text-ink-muted">
                          <span>{m.subject || (memory ? "" : m.kind) || "—"}</span>
                          <span>{fmtAgo(m.ts)}</span>
                        </div>
                        <p className="mt-1 leading-relaxed">{memory ? m.content : m.note}</p>
                      </li>
                    );
                  })}
                </ul>
              </ReflectCard>

              <ReflectCard
                title="Superseded memories"
                icon={RefreshCw}
                empty="No supersede activity."
                isEmpty={supersedes.length === 0}
              >
                <ul className="flex flex-col gap-field-gap">
                  {supersedes.map((m, i) => (
                    <li
                      key={m.id || i}
                      className="rounded-control border border-line-subtle bg-surface-sunken px-inline py-row-gap text-xs"
                    >
                      <div className="flex items-center justify-between gap-field-gap text-[10px] uppercase tracking-wide text-ink-muted">
                        <span>{m.subject || "—"}</span>
                        <span>{fmtAgo(m.ts)}</span>
                      </div>
                      <p className="mt-1 leading-relaxed text-ink-primary">{m.content}</p>
                      <p className="mt-1 text-[10px] text-ink-muted">
                        ← replaces {m.supersedes}
                      </p>
                    </li>
                  ))}
                </ul>
              </ReflectCard>

              <ReflectCard
                title="Top subjects"
                icon={ChevronRight}
                empty="No subjects yet."
                isEmpty={bySubject.length === 0}
              >
                <ul className="flex flex-col gap-field-gap">
                  {bySubject.map(([label, count]) => (
                    <li key={label} className="flex items-center gap-field-gap text-xs">
                      <span className="w-32 shrink-0 truncate text-ink-primary" title={label}>
                        {label}
                      </span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                        <span
                          className="block h-full rounded-full bg-accent"
                          style={{ width: `${Math.max(8, (count / bySubject[0][1]) * 100)}%` }}
                        />
                      </span>
                      <span className="w-8 shrink-0 text-right text-[10px] text-ink-muted">
                        {count}
                      </span>
                    </li>
                  ))}
                </ul>
              </ReflectCard>
            </div>

            <section className="rounded-control border border-line-subtle bg-surface-raised p-section">
              <h2 className="text-sm font-semibold text-ink-primary">Reflective journal entries</h2>
              {reflectiveJournal.length === 0 ? (
                <p className="mt-field-gap text-xs text-ink-muted">
                  The journal hasn't recorded any reflective events yet. Run a few policy decisions
                  or memory writes to populate this.
                </p>
              ) : (
                <ul className="mt-inline divide-y divide-line-subtle">
                  {reflectiveJournal.map((j, i) => (
                    <li key={i} className="flex items-start gap-field-gap py-row-gap text-xs">
                      <span className="w-20 shrink-0 text-ink-muted">{fmtAgo(j.ts)}</span>
                      <Badge tone={journalKindTone(j.kind)} className="uppercase tracking-wide">
                        {j.kind}
                      </Badge>
                      <span className="w-28 shrink-0 truncate text-ink-secondary" title={j.actor}>
                        {j.actor || "—"}
                      </span>
                      <span className="flex-1 text-ink-primary">{j.note || j.subject || "—"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </Page>
  );
}

/** One titled card of the reflection; its emptiness is decided by its caller. */
function ReflectCard({
  title,
  icon: Icon,
  empty,
  isEmpty,
  children,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  empty: string;
  isEmpty: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-section">
      <h2 className="flex items-center gap-field-gap text-sm font-semibold text-ink-primary">
        <Icon className="size-4 text-accent" />
        {title}
      </h2>
      <div className="mt-field-gap">
        {isEmpty ? <p className="text-xs text-ink-muted">{empty}</p> : children}
      </div>
    </section>
  );
}
