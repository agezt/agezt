// The alerts the bell counts and the Alerts page lists: last week's from the
// journal, plus what arrives live. One list for both, so they never disagree.
import type { AgentEvent } from "@/app/events";
import { recentAttentionAlerts, type RankedAlert } from "@/lib/alerts";
import { eventDedupKey } from "@/lib/rundetail";
import { RUN_HASH_PREFIX } from "@/lib/runnav";

const SEEN_KEY = "agezt-alerts-seen";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** What the browser keeps; the daemon sends at most 100 of each kind. */
const MAX_EVENTS = 1500;

/** One problem: the same alert repeated is one entry with a count. */
export interface AlertGroup extends RankedAlert {
  count: number;
  firstMs?: number;
}

/**
 * gist is a message without what differs each time it is sent: request ids, times,
 * counts. "status 429" and "status 500" stay apart.
 */
function gist(detail: string): string {
  return detail
    .replace(/\d+(\.\d+)+(ms|s|m)?|\d+(ms|s)\b/g, "#")
    .replace(/[\w-]*\d[\w-]*/g, (word) => (word.length >= 8 || /\d{4}/.test(word) ? "#" : word))
    .slice(0, 160);
}

/** groupAlerts lists the problems, the latest first. */
export function groupAlerts(events: AgentEvent[], nowMs: number, name?: (slug: string) => string): AlertGroup[] {
  const groups = new Map<string, AlertGroup>();
  // A halt stays listed after a resume: this is what happened, not what is.
  for (const a of recentAttentionAlerts(events, { limit: MAX_EVENTS, nowMs, windowMs: WEEK_MS, halted: true, name })) {
    const key = [a.level, a.title, a.source, gist(a.detail)].join("\n");
    const g = groups.get(key);
    if (g) {
      g.count++;
      g.firstMs = a.tsMs;
    } else {
      groups.set(key, { ...a, count: 1, firstMs: a.tsMs });
    }
  }
  return [...groups.values()];
}

/** unseen counts the problems that happened, or happened again, after seenMs. */
export function unseen(groups: AlertGroup[], seenMs: number): { warning: number; critical: number } {
  const out = { warning: 0, critical: 0 };
  for (const g of groups) {
    if ((g.tsMs ?? 0) > seenMs && g.level !== "info") out[g.level]++;
  }
  return out;
}

/** mergeEvents adds newer events to a list, each once, newest first. */
export function mergeEvents(more: AgentEvent[], have: AgentEvent[]): AgentEvent[] {
  const keys = new Set<string>();
  const out: AgentEvent[] = [];
  for (const e of [...more, ...have]) {
    const key = eventDedupKey(e);
    if (key && keys.has(key)) continue;
    if (key) keys.add(key);
    out.push(e);
  }
  return out.sort((a, b) => (b.ts_unix_ms ?? 0) - (a.ts_unix_ms ?? 0) || (b.seq ?? -1) - (a.seq ?? -1)).slice(0, MAX_EVENTS);
}

export function loadSeen(): number {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0; // storage is off: every alert of the week counts as new
  }
}

export function saveSeen(ms: number): void {
  try {
    localStorage.setItem(SEEN_KEY, String(ms));
  } catch {
    // The count then starts over in the next window.
  }
}

/** Where to act on an alert. */
export function alertLink(a: RankedAlert): { href: string; label: string } | null {
  switch (a.source) {
    case "budget":
      return { href: "#mission", label: "Spending limit" };
    case "provider":
      return { href: "#models", label: "Models & Keys" };
    case "channel":
      return { href: "#channels", label: "Channels" };
    case "doctor":
      return { href: "#autonomy", label: "Autonomy" };
  }
  return a.correlationId
    ? { href: `#${RUN_HASH_PREFIX}${encodeURIComponent(a.correlationId)}`, label: "Open the run" }
    : null;
}
