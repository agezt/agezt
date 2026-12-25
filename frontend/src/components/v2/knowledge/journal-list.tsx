// Journal entries as a diary: a heading for each day, the time, what happened, who did
// it. An entry opens to what the daemon recorded, word for word.
import * as React from "react";
import { cn, fmtClock } from "@/app/utils";
import { Badge } from "@/components/ui/v2/button";
import { JsonView } from "@/components/ui/v2/json";
import { journalKindTone, type JournalEvent } from "@/lib/knowledge";
import { Who, type AgentNames } from "./who";
import { actorSlug, dayTitle, eventSentence, kindWords } from "./words";

export function JournalList({ events, names, label }: { events: readonly JournalEvent[]; names: AgentNames; label: string }) {
  const days: { title: string; events: JournalEvent[] }[] = [];
  for (const e of events) {
    const title = e.ts ? dayTitle(e.ts) : "At an unknown time";
    const last = days[days.length - 1];
    if (last?.title === title) last.events.push(e);
    else days.push({ title, events: [e] });
  }
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-block">
      {days.map((d, i) => (
        <div key={`${d.title}-${i}`}>
          <h3 className="text-sm font-semibold text-ink-secondary">{d.title}</h3>
          <ul className="divide-y divide-line-subtle">
            {d.events.map((e, j) => (
              <Entry key={`${e.ts}-${e.kind}-${j}`} event={e} names={names} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Entry({ event: e, names }: { event: JournalEvent; names: AgentNames }) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  const tone = journalKindTone(e.kind);
  const said = eventSentence(e);
  const kind = kindWords(e.kind);
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-inline rounded-lg px-2 py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <time className="w-12 shrink-0 pt-px text-xs tabular-nums text-ink-muted">{fmtClock(e.ts)}</time>
        <span className="min-w-0 flex-1">
          <span className={cn("line-clamp-2 break-words text-sm text-ink-primary", open && "line-clamp-none")}>{said}</span>
          <span className="flex flex-wrap items-center gap-x-inline text-xs text-ink-muted">
            <Who actor={e.actor} names={names} />
            {!said.startsWith(kind) && tone !== "bad" && <span>{kind}</span>}
          </span>
        </span>
        {tone === "bad" && <Badge tone="bad">{kind}</Badge>}
      </button>
      {open && (
        <div id={id} className="mb-inline ml-0 rounded-lg bg-surface-sunken p-inline text-sm sm:ml-14">
          <dl className="mb-field-gap grid grid-cols-[auto_1fr] gap-x-block gap-y-1 text-xs">
            {(
              [
                ["Kind", e.kind],
                ["Written by", actorSlug(e.actor) && e.actor],
                ["About", e.subject],
                ["Run ID", e.correlation_id],
              ] as const
            )
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt className="text-ink-muted">{k}</dt>
                  <dd className="min-w-0 break-all font-mono text-ink-primary">{v}</dd>
                </React.Fragment>
              ))}
          </dl>
          <JsonView data={e.data} />
        </div>
      )}
    </li>
  );
}
