// Two questions about one row, asked when the row needs them: when did this order fire, and
// when will this schedule run next.
import { useEffect, useState } from "react";
import { getJSON } from "@/app/api";
import { fmtDateTime } from "@/app/utils";
import { ErrorState } from "@/components/ui/v2/page";
import { plain, whenNext, whenPast } from "./words";
import { type AgentActivityResponseActivityItem } from "@/app/api/types.generated";

type WhyEvent = {
  seq?: AgentActivityResponseActivityItem["seq"];
  kind?: AgentActivityResponseActivityItem["kind"];
  ts_unix_ms?: AgentActivityResponseActivityItem["ts_unix_ms"];
};

/** The order's own log, newest first. */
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
  if (!events) return <p className="mt-field-gap text-sm text-ink-muted">Loading…</p>;
  if (events.length === 0)
    return <p className="mt-field-gap text-sm text-ink-muted">It has not fired yet.</p>;
  return (
    <ul className="mt-field-gap space-y-1">
      {events.map((e, i) => (
        <li key={e.seq ?? i} className="flex items-baseline gap-inline text-sm">
          <span className="text-ink-primary">{plain((e.kind || "").replace(/^standing\./, "").replace(/[._]/g, " "))}</span>
          {e.ts_unix_ms && (
            <time className="text-ink-muted" title={fmtDateTime(e.ts_unix_ms)}>
              {whenPast(e.ts_unix_ms)}
            </time>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The next few times. When the dry run has no answer, the schedule's own next time stands in:
 *  a forecast that failed must not make a healthy schedule look broken. */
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
  if (fires === null) return <p className="text-sm text-ink-muted">Working out the next times…</p>;
  if (list.length === 0) return <p className="text-sm text-ink-muted">No next time.</p>;
  return (
    <p className="text-sm text-ink-muted" title={list.map((u) => fmtDateTime(u * 1000)).join(", ")}>
      Next: {list.map((u) => whenNext(u * 1000)).join(", ")}
    </p>
  );
}
