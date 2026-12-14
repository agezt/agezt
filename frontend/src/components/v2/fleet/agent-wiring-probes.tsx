// V2-3e-7f — the Wiring tab's two on-demand reads, once each.
//
// WHY THESE TWO LIVE IN ONE FILE
//
// Both are probes rather than feeds: they are fired by a row, they are read-only,
// and they answer a question about ONE binding — "why has this order fired the
// way it did" (`/api/standing/why`) and "when will this schedule fire next"
// (`/api/schedule/test`, a dry run). The shell owns the feeds (V2-3e-7b), so a
// panel that reads is reading a detail, and a detail has three states that must
// look the same wherever it is drawn: reading, failed, and empty. That is one
// rule with two callers, which is exactly why it is a file rather than two
// copies inside the panel.
import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { getJSON } from "@/app/api";
import { fmtDateTime, fmtTime } from "@/app/utils";
import { ErrorState } from "@/components/ui/v2/page";
import { type AgentActivityResponseActivityItem } from "@/app/api/types.generated";

/** The words a probe prints while it is reading, and when it has nothing. */
const PROBE_READING = "reading…";

type WhyEvent = {
  seq?: AgentActivityResponseActivityItem["seq"];
  kind?: AgentActivityResponseActivityItem["kind"];
  ts_unix_ms?: AgentActivityResponseActivityItem["ts_unix_ms"];
};

/**
 * Why a standing order fired the way it did.
 *
 * The daemon answers with the order's own trigger log, newest first; the panel
 * prints the event kind it stripped of its `standing.` prefix and the time, and
 * nothing else, because the rest of the daemon's line is noise for an operator
 * looking for "did it fire and when".
 */
export function WhyHistory({ id }: { id: string }) {
  const [events, setEvents] = useState<WhyEvent[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getJSON("/api/standing/why", { id })
      .then((d) => alive && setEvents(d.events || []))
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [id]);
  if (err) return <ErrorState title="This order's history could not be read" message={err} />;
  if (!events) return <p className="mt-field-gap text-xs text-ink-muted">{PROBE_READING}</p>;
  if (events.length === 0)
    return <p className="mt-field-gap text-xs text-ink-muted">no history yet</p>;
  return (
    <ul className="mt-field-gap space-y-1">
      {events.map((e, i) => (
        <li key={e.seq ?? i} className="flex items-center gap-row-gap text-xs">
          <span className="rounded-control bg-surface-sunken px-field-gap py-0.5 font-mono text-xs text-accent">
            {(e.kind || "").replace(/^standing\./, "")}
          </span>
          <span className="ml-auto font-mono text-xs text-ink-muted">{fmtTime(e.ts_unix_ms)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The next few fire times of a schedule.
 *
 * `/api/schedule/test` is a dry run and answers with forecasts; when it answers
 * with nothing the schedule's own `next_run_unix` is the fallback, because a
 * schedule that has not fired yet still knows when it will. A failed probe is
 * NOT an error to the operator: the row it belongs to already says the schedule
 * is armed, and a forecast that could not be computed must not turn a healthy
 * binding into a red line — it says there is nothing to show.
 */
export function ScheduleForecast({ id, fallbackNext }: { id: string; fallbackNext?: number }) {
  const [fires, setFires] = useState<number[] | null>(null);
  useEffect(() => {
    let alive = true;
    getJSON("/api/schedule/test", { id, count: "4" })
      .then((d) => alive && setFires((d.forecasts || []).map((f) => f.unix || 0).filter(Boolean)))
      .catch(() => alive && setFires([]));
    return () => {
      alive = false;
    };
  }, [id]);
  const list = fires && fires.length ? fires : fallbackNext ? [fallbackNext] : [];
  if (fires === null)
    return <p className="mt-field-gap text-xs text-ink-muted">forecasting…</p>;
  if (list.length === 0)
    return <p className="mt-field-gap text-xs text-ink-muted">no upcoming runs</p>;
  return (
    <div className="mt-field-gap flex flex-wrap gap-field-gap">
      {list.map((u, i) => (
        <span
          key={i}
          className="inline-flex items-center gap-field-gap rounded-control border border-line-subtle bg-surface-raised px-field-gap py-0.5 text-xs text-ink-secondary"
        >
          <Clock className="size-2.5 text-ink-muted" />
          {fmtDateTime(u * 1000)}
        </span>
      ))}
    </div>
  );
}
