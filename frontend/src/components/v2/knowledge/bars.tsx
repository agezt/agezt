// A short ranking: the longest bar is the most frequent one.
import * as React from "react";
import { Section } from "@/components/ui/v2/page";

export function Bars({
  title,
  entries,
}: {
  title: string;
  /** Most frequent first. */
  entries: { key: string; label: React.ReactNode; count: number; /** How the count is written, when not as a plain number. */ shown?: string }[];
}) {
  const max = entries[0]?.count || 1;
  return (
    <Section title={title}>
      {entries.length === 0 ? (
        <p className="text-sm text-ink-muted">Nothing to count yet.</p>
      ) : (
        <ul className="flex flex-col gap-inline">
          {entries.map((e) => (
            <li key={e.key} className="text-sm">
              <div className="flex items-baseline justify-between gap-inline">
                <span className="min-w-0 truncate text-ink-primary">{e.label}</span>
                <span className="shrink-0 tabular-nums text-ink-muted">{e.shown ?? e.count}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-surface-inset" aria-hidden>
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(3, (e.count / max) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
