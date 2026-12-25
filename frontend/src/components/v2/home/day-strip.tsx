// The day strip: twenty-four hours of sky, with the work of the agents on it.
//
// It is the one place in the console that is drawn rather than listed, because it
// answers what a list cannot: when did the agents work, who worked, and what is still
// to come today. Each mark opens the run it stands for. Everything on it is also in
// "What happened" and "Next up", so nothing is only a picture.
import * as React from "react";
import { cn, fmtClock } from "@/app/utils";
import { Face } from "@/components/Face";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/v2/controls";
import { crewClass } from "@/lib/agent";
import { openAgent } from "@/lib/agentnav";
import { openRun } from "@/lib/runnav";
import { at, dayOf, lanes, marks, outcome, type Mark, type Work } from "./day";

/** The console's own agent: work that no agent of the roster was named for. */
export const HOUSE = "";

export interface Due {
  id: string;
  agent: string;
  what: string;
  at: number;
}

const HOURS = [6, 12, 18];
/** The narrowest mark, wide enough to press and to hold a two-digit count. */
const MARK_PX = 24;
/** Lanes that fit before the strip pushes the rest of the page away. */
const ROOM = 5;
/** How much of one mark's work is listed when it holds several. */
const LISTED = 8;

const SKY =
  "linear-gradient(90deg, var(--sky-night) 0%, var(--sky-night) 19%, var(--sky-dusk) 24%, var(--sky-dawn) 29%, var(--sky-day) 36%, var(--sky-day) 71%, var(--sky-sunset) 80%, var(--sky-dusk) 85%, var(--sky-night) 91%)";

const focus = "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2";

function said(w: Work): string {
  const end = { running: "still running", done: "done", failed: "failed", stopped: "stopped" }[outcome(w.status)];
  return `${w.intent || "Untitled work"}, ${fmtClock(w.started_unix_ms)}, ${end}`;
}

function MarkView({ mark, agent }: { mark: Mark<Work>; agent: string }) {
  const [only, more] = mark.works;
  const state = mark.works.some((w) => outcome(w.status) === "running")
    ? "running"
    : mark.works.some((w) => outcome(w.status) === "failed")
      ? "failed"
      : "done";
  const look = cn(
    "absolute top-1/2 flex h-6 -translate-y-1/2 items-center justify-center rounded-full border-2 border-crew-ink bg-[var(--crew)] text-xs font-semibold text-crew-ink transition-transform hover:scale-y-110",
    crewClass(agent),
    state === "failed" && "border-status-bad",
    state === "running" && "breathe",
    focus,
  );
  const place = { left: `${mark.left}%`, width: `${mark.width}%` };
  if (!more) {
    return (
      <button type="button" className={look} style={place} title={said(only)} aria-label={said(only)} onClick={() => openRun(only.correlation_id)} />
    );
  }
  const newest = [...mark.works].reverse();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={look} style={place} aria-label={`${mark.works.length} pieces of work around ${fmtClock(only.started_unix_ms)}`}>
          {mark.works.length}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-2" aria-label="Work at this time">
        <ul>
          {newest.slice(0, LISTED).map((w) => (
            <li key={w.correlation_id}>
              <button
                type="button"
                onClick={() => openRun(w.correlation_id)}
                className={cn("flex w-full items-baseline gap-field-gap rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-sunken", focus)}
              >
                <span className="min-w-0 flex-1 truncate text-ink-primary">{w.intent || "Untitled work"}</span>
                {outcome(w.status) === "failed" && <span className="text-xs text-status-bad">failed</span>}
                <span className="shrink-0 text-xs tabular-nums text-ink-muted">{fmtClock(w.started_unix_ms)}</span>
              </button>
            </li>
          ))}
        </ul>
        {newest.length > LISTED && (
          <a href="#runs" className="block px-2 pt-1.5 text-sm text-accent hover:underline">
            {newest.length - LISTED} more in Runs
          </a>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function DayStrip({
  works,
  due,
  nameOf,
  now,
}: {
  works: Work[];
  due: Due[];
  nameOf: (slug: string) => string;
  now: number;
}) {
  const day = dayOf(now);
  const ahead = due.filter((d) => d.at >= now && d.at < day.end);
  const { shown, rest } = lanes(works, [HOUSE, ...ahead.map((d) => d.agent)], ROOM);
  const nowAt = at(now, day);
  const sky = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(1000);
  React.useLayoutEffect(() => {
    const el = sky.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const see = new ResizeObserver(() => setWidth(el.clientWidth || 1000));
    see.observe(el);
    return () => see.disconnect();
  }, []);
  const narrowest = (MARK_PX / width) * 100;
  const hour = (h: number) => {
    const d = new Date(day.start);
    d.setHours(h);
    return d.toLocaleTimeString([], { hour: "numeric" });
  };

  return (
    <section aria-label="Today, hour by hour">
      <div className="grid grid-cols-[2.25rem_minmax(0,1fr)] sm:grid-cols-[11rem_minmax(0,1fr)]">
        <ul className="flex flex-col py-3">
          {shown.map(({ agent, works: ws }) => {
            const mood = ws.some((w) => outcome(w.status) === "running") ? "working" : ws.length ? "idle" : "asleep";
            const body = (
              <>
                <Face slug={agent || "agezt"} mood={mood} size={28} />
                <span className="hidden truncate text-sm font-medium text-ink-primary sm:block">{nameOf(agent)}</span>
              </>
            );
            const row = "flex h-10 w-full min-w-0 items-center gap-field-gap pr-inline text-left";
            return (
              <li key={agent || "house"}>
                {agent ? (
                  <button type="button" title={nameOf(agent)} aria-label={nameOf(agent)} onClick={() => openAgent(agent)} className={cn(row, "rounded-lg", focus)}>
                    {body}
                  </button>
                ) : (
                  <span className={row} title={nameOf(agent)}>{body}</span>
                )}
              </li>
            );
          })}
        </ul>
        <div ref={sky} className="relative min-h-28 rounded-xl py-3" style={{ background: SKY }}>
          {HOURS.map((h) => (
            <span key={h} aria-hidden className="absolute inset-y-0 w-px bg-[var(--sky-line)]" style={{ left: `${(h / 24) * 100}%` }} />
          ))}
          <span aria-hidden className="absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-signal" style={{ left: `${nowAt}%` }}>
            <span className="absolute -top-1 left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-signal" />
          </span>
          {works.length === 0 && (
            <p className="absolute left-[38%] top-3 max-w-[30%] text-sm leading-snug text-[var(--sky-ink)]">
              Work shows up here at the hour it is done.
            </p>
          )}
          {shown.map(({ agent, works: ws }) => (
            <div key={agent || "house"} className="relative h-10">
              {marks(ws, day, now, narrowest).map((m) => (
                <MarkView key={m.works[0].correlation_id} mark={m} agent={agent || "agezt"} />
              ))}
              {ahead
                .filter((d) => d.agent === agent)
                .map((d) => (
                  <span
                    key={d.id}
                    title={`${d.what}, ${fmtClock(d.at)}`}
                    className={cn("absolute top-1/2 size-4 -translate-y-1/2 rounded-full border-2 border-dashed border-crew-ink bg-[var(--crew)] opacity-80", crewClass(agent || "agezt"))}
                    style={{ left: `min(${at(d.at, day)}%, calc(100% - 1rem))` }}
                  />
                ))}
            </div>
          ))}
        </div>
        <span />
        <div aria-hidden className="relative mt-1.5 h-5 text-xs tabular-nums text-ink-muted">
          {HOURS.filter((h) => Math.abs((h / 24) * 100 - nowAt) > 6).map((h) => (
            <span key={h} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(h / 24) * 100}%` }}>
              {hour(h)}
            </span>
          ))}
          <span className="absolute whitespace-nowrap font-semibold text-ink-primary" style={{ left: `${nowAt}%`, transform: `translateX(-${nowAt}%)` }}>
            {fmtClock(now)}
          </span>
        </div>
      </div>
      {rest.length > 0 && (
        <p className="mt-field-gap text-sm text-ink-muted">
          Also today: {rest.slice(0, 6).map((l) => nameOf(l.agent)).join(", ")}
          {rest.length > 6 && ` and ${rest.length - 6} more`}.
        </p>
      )}
    </section>
  );
}
