// Times, durations and rhythms as a person says them. Pure: `now` is always handed in.
// Dates are written in English because the whole console is.
import { fmtClock } from "@/app/utils";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** Lists names or reasons in a sentence: "a", "a and b", "a, b and c". */
export const listed = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

export const sentence = (s: string) => (s ? s[0].toLocaleUpperCase("en") + s.slice(1) : s);

/** How long something took: "11 ms", "4.2 s", "3 min 20 s", "2 h 5 min". */
export function took(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < MIN) return `${(Math.round(ms / 100) / 10).toLocaleString("en")} s`;
  const s = Math.round(ms / 1000);
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
  const m = Math.round(s / 60);
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

function span(ms: number): string {
  if (ms < 90_000) return plural(Math.max(1, Math.round(ms / 1000)), "second");
  if (ms < 90 * MIN) return plural(Math.round(ms / MIN), "minute");
  if (ms < 36 * HOUR) return plural(Math.round(ms / HOUR), "hour");
  return plural(Math.round(ms / DAY), "day");
}

/** How far away a moment is: "in 11 hours", "3 minutes ago". */
export function distance(ms: number, now: number): string {
  const d = ms - now;
  if (Math.abs(d) < 5_000) return "now";
  return d > 0 ? `in ${span(d)}` : `${span(-d)} ago`;
}

/** The moment on the clock: "14:30", "tomorrow 08:00", "Mon 08:00", "14 Nov, 22:13". */
export function moment(ms: number | undefined, now: number): string {
  if (!ms) return "";
  const at = new Date(ms);
  const clock = fmtClock(ms);
  // Calendar days, so a day with a clock change still counts as one.
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(ms) - midnight(now)) / DAY);
  if (days === 0) return clock;
  if (days === 1) return `tomorrow ${clock}`;
  if (days === -1) return `yesterday ${clock}`;
  if (days > 1 && days < 7) return `${at.toLocaleDateString("en", { weekday: "short" })} ${clock}`;
  const sameYear = at.getFullYear() === new Date(now).getFullYear();
  return `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) })}, ${clock}`;
}

/** A repeat, from its length in seconds: "every 12 hours", "every day". */
export function every(sec: number): string {
  for (const [size, unit] of [[86_400, "day"], [3600, "hour"], [60, "minute"]] as const) {
    if (sec >= size && sec % size === 0) return sec === size ? `every ${unit}` : `every ${plural(sec / size, unit)}`;
  }
  return sec === 1 ? "every second" : `every ${plural(sec, "second")}`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const two = (n: number) => String(n).padStart(2, "0");
export const clockOf = (minutes: number) => `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;

/** Which days, from the daemon's bit mask (Sunday is bit 0; none and all mean every day). */
export function onDays(mask: number): string {
  if (!mask || mask === 127) return "every day";
  if (mask === 62) return "on weekdays";
  if (mask === 65) return "at weekends";
  // The week starts on Monday when it is read out.
  return `every ${listed([1, 2, 3, 4, 5, 6, 0].filter((d) => mask & (1 << d)).map((d) => WEEKDAYS[d]))}`;
}

/**
 * A cron rule in words, or null when it has a shape this does not know: a rule that is
 * put into the wrong words is worse than one shown as it is written.
 */
export function cronWords(rule: string): string | null {
  const f = rule.trim().split(/\s+/);
  if (f.length !== 5 || f[3] !== "*") return null;
  const [min, hour, dom, , dow] = f;
  const num = (s: string, hi: number) => (/^\d{1,2}$/.test(s) && Number(s) <= hi ? Number(s) : null);
  const step = (s: string) => Number(/^\*\/(\d{1,2})$/.exec(s)?.[1] ?? 0);
  const [m, h] = [num(min, 59), num(hour, 23)];

  if (dom === "*" && dow === "*") {
    if (min === "*" && hour === "*") return "every minute";
    // A step that does not divide the hour starts over at its end, so it is not a rhythm.
    if (hour === "*" && step(min) && 60 % step(min) === 0) return every(step(min) * 60);
    if (hour === "*" && m !== null) return m === 0 ? "every hour" : `every hour at ${m} past`;
    if (m === 0 && step(hour) && 24 % step(hour) === 0) return every(step(hour) * 3600);
  }
  if (m === null || h === null) return null;
  const at = `at ${clockOf(h * 60 + m)}`;
  if (dow === "*") {
    if (dom === "*") return `every day ${at}`;
    const day = num(dom, 31);
    return day ? `every month on day ${day} ${at}` : null;
  }
  if (dom !== "*") return null;
  let mask = 0;
  for (const part of dow.split(",")) {
    const r = /^([0-7])(?:-([0-7]))?$/.exec(part);
    if (!r) return null;
    const [a, b] = [Number(r[1]), Number(r[2] ?? r[1])];
    if (a > b) return null;
    for (let d = a; d <= b; d++) mask |= 1 << d % 7;
  }
  return `${onDays(mask)} ${at}`;
}
