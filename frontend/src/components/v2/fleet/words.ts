// How the agent pages say things. The daemon's own spellings ("every 12h0m0s",
// "0 9 * * *", "pulse.initiative.act", "a · b") become sentences here, in one place, so
// the team page, the census, the agent's page and the overseer cannot differ.
import { fmtClock } from "@/app/utils";
import type { FaceMood } from "@/lib/agent";
import { fleetCardIssueSummary, type AgentCardRuntimeSummary } from "@/lib/agentdetail";
import type { FleetState, FleetTrigger } from "@/lib/fleet";
import type { BadgeTone } from "@/components/ui/v2/button";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** A fragment the daemon wrote for a badge, as a sentence: no dot chains, a capital first. */
export function plain(text?: string | null): string {
  const t = (text || "").trim().replace(/ · /g, ", ").replace(/ — /g, ": ").replace(/\bcorr: /g, "run ID ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function midnight(ms: number, plusDays = 0): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + plusDays);
  return d.getTime();
}

/** When something will happen: "in 11 hours", "tomorrow 08:46", "Mon 08:00", "3 Jan 08:00". */
export function whenNext(ms: number, now = Date.now()): string {
  const delta = ms - now;
  if (delta <= 0) return "any moment now";
  if (delta < MIN) return "in less than a minute";
  if (delta < 59.5 * MIN) return `in ${count(Math.round(delta / MIN), "minute")}`;
  if (delta < 12 * HOUR) return `in ${count(Math.round(delta / HOUR), "hour")}`;
  if (ms < midnight(now, 1)) return `at ${fmtClock(ms)}`;
  if (ms < midnight(now, 2)) return `tomorrow ${fmtClock(ms)}`;
  const day = new Date(ms).toLocaleDateString("en-GB", ms < now + 6 * DAY ? { weekday: "short" } : { day: "numeric", month: "short" });
  return `${day} ${fmtClock(ms)}`;
}

/** When something happened: "just now", "3 minutes ago", "yesterday 14:20", "4 Dec". */
export function whenPast(ms: number, now = Date.now()): string {
  const delta = now - ms;
  if (delta < MIN) return "just now";
  if (delta < HOUR) return `${count(Math.floor(delta / MIN), "minute")} ago`;
  if (ms >= midnight(now) || delta < 6 * HOUR) return `${count(Math.floor(delta / HOUR), "hour")} ago`;
  if (ms >= midnight(now, -1)) return `yesterday ${fmtClock(ms)}`;
  if (delta < 30 * DAY) return `${count(Math.max(2, Math.floor(delta / DAY)), "day")} ago`;
  const year = new Date(ms).getFullYear() === new Date(now).getFullYear() ? {} : ({ year: "numeric" } as const);
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...year });
}

/** "12h0m0s" as "12 hours"; undefined when it is not a duration. */
export function duration(text: string): string | undefined {
  const m = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(text.trim());
  if (!m || !text.trim()) return undefined;
  const parts = [
    [Number(m[1] || 0), "day"],
    [Number(m[2] || 0), "hour"],
    [Number(m[3] || 0), "minute"],
    [Number(m[4] || 0), "second"],
  ].filter(([n]) => (n as number) > 0) as [number, string][];
  if (parts.length === 0) return undefined;
  if (parts.length === 1 && parts[0][1] === "second" && parts[0][0] % 60 === 0) return count(parts[0][0] / 60, "minute");
  if (parts.length === 1 && parts[0][1] === "hour" && parts[0][0] % 24 === 0) return count(parts[0][0] / 24, "day");
  return parts.map(([n, unit]) => count(n, unit)).join(" ");
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function every(span: string): string {
  return `every ${span.replace(/^1 (\w+)$/, "$1")}`;
}

function cronWords(text: string): string | undefined {
  const f = text.trim().split(/\s+/);
  if (f.length !== 5) return undefined;
  const [min, hour, dom, month, dow] = f;
  if (dom !== "*" || month !== "*") return undefined;
  const step = (s: string) => /^\*\/(\d+)$/.exec(s)?.[1];
  if (hour === "*" && dow === "*") {
    if (min === "*") return "every minute";
    if (step(min)) return every(count(Number(step(min)), "minute"));
    if (/^\d+$/.test(min)) return "every hour";
  }
  if (/^\d+$/.test(min) && step(hour) && dow === "*") return every(count(Number(step(hour)), "hour"));
  if (!/^\d+$/.test(min) || !/^\d+$/.test(hour)) return undefined;
  const at = `${hour.padStart(2, "0")}:${min.padStart(2, "0")}`;
  if (dow === "*") return `every day at ${at}`;
  if (dow === "1-5") return `on weekdays at ${at}`;
  if (/^[0-7]$/.test(dow)) return `every ${WEEKDAYS[Number(dow)]} at ${at}`;
  return undefined;
}

/** A timing in the daemon's spelling, as people say it. What it does not know stays as it is. */
export function cadenceWords(text: string): string {
  const t = text.trim();
  const span = duration(t.replace(/^(@?every|cooldown)\s+/i, ""));
  if (span) return every(span);
  const cron = cronWords(t);
  if (cron) return cron;
  return t.replace(/^daily at /i, "every day at ");
}

/** The events the console's own agents listen to. */
const EVENT_WORDS: Record<string, string> = {
  "budget.exceeded": "a spending limit is reached",
  "budget.cap.inert": "a spending limit cannot work",
  "provider.fallback": "a model has to be replaced by its backup",
  "rate.limited": "a provider asks to slow down",
  "pulse.initiative.act": "something can be done without being asked",
  "pulse.observer.system:reaper": "something looks dead or stale",
  "task.failed": "some work fails",
  "task.completed": "some work is finished",
  "task.received": "new work arrives",
};

function eventWords(subject: string): string {
  const s = subject.replace(/^on /, "").trim();
  if (EVENT_WORDS[s]) return EVENT_WORDS[s];
  if (/^board\.dm\./.test(s) || /^dm[:.]/.test(s)) return "a message arrives for it";
  if (/help/.test(s) && /^board/.test(s)) return "an agent asks for help";
  if (/^board/.test(s) && /broadcast/.test(s)) return "a message goes to everyone";
  return `“${s}” happens`;
}

/** What wakes something, one trigger: "every day at 09:00", "when some work fails". */
export function triggerWords(t: Pick<FleetTrigger, "mode" | "label">): string {
  switch (t.mode) {
    case "event":
      return `when ${eventWords(t.label)}`;
    case "webhook":
      return "when another program calls it";
    case "delegation":
    case "manual":
      return "when you or another agent asks";
    case "continuous":
      return t.label && duration(t.label.replace(/^(@?every|cooldown)\s+/i, "")) ? `again and again, ${cadenceWords(t.label)}` : "again and again";
    default:
      return t.label === "live" || t.label === "heartbeat" ? "all the time" : t.label === "pulse observer" ? "with every heartbeat" : cadenceWords(t.label);
  }
}

/** All of them in one line, the first two in full. */
export function wakesOn(triggers: Pick<FleetTrigger, "mode" | "label">[], max = 2): string {
  const said = [...new Set(triggers.map(triggerWords))];
  const rest = said.length - max;
  return plain(rest > 0 ? `${said.slice(0, max).join(", ")} and ${count(rest, "more reason")}` : said.join(" and "));
}

export type AgentSigns = {
  mood: FaceMood;
  /** One line: what it is doing, or when it wakes next. */
  line: string;
  /** What is off, or null when nothing is. `detail` lists everything that is. */
  off: { label: string; tone: BadgeTone; detail: string } | null;
};

/** What an agent's face, line and badge say, from the status the daemon reports. */
export function agentSigns(
  p: {
    retired?: boolean;
    enabled?: boolean;
    kind?: string;
    managed?: boolean;
    direct_callable?: boolean;
    parent_agent?: string;
    owner_agent?: string;
    status?: { health_state?: string; repair_state?: string };
  },
  rt: AgentCardRuntimeSummary,
  opts: { state?: FleetState; nameOf?: (slug: string) => string; now?: number } = {},
): AgentSigns {
  const running = !p.retired && (rt.activeRunCount > 0 || opts.state === "running");
  const paused = p.enabled === false || rt.operationalState === "paused";
  const manager = (p.parent_agent || p.owner_agent || "").trim();
  const managed = p.kind === "subagent" || !!p.managed || p.direct_callable === false;

  let line: string;
  const phase = rt.activePhase || (/^(running|sleeping|working)$/i.test(rt.operationalText || "running") ? "" : rt.operationalText);
  if (p.retired) line = "Sleeps until you bring it back";
  else if (running) line = phase ? `Working now: ${phase}` : "Working now";
  else if (paused) line = "Nothing wakes it until you resume it";
  else if (rt.nextWakeMs) line = `Wakes ${whenNext(rt.nextWakeMs, opts.now)}`;
  else if (managed) line = `Wakes when ${manager ? (opts.nameOf?.(manager) ?? manager) : "its manager"} asks`;
  else if (rt.wakeStandingCount > 0 || rt.wakeScheduleCount > 0) line = "Wakes when it is needed";
  else line = "Wakes when you ask";

  const off = p.retired ? null : offOf(p, rt, paused);
  const mood: FaceMood = running ? "working" : off && off.tone === "bad" ? "trouble" : p.retired || paused || rt.nextWakeMs || rt.wakeStandingCount > 0 ? "asleep" : "idle";
  return { mood, line, off };
}

function offOf(p: Parameters<typeof agentSigns>[0], rt: AgentCardRuntimeSummary, paused: boolean): AgentSigns["off"] {
  const detail = [plain(fleetCardIssueSummary(rt).detail), ...rt.configIssues.map(plain)].filter(Boolean).join(". ");
  const say = (label: string, tone: BadgeTone) => ({ label, tone, detail: detail || label });
  const health = (p.status?.health_state || "").toLowerCase();
  if (rt.repairInflight > 0) return say("Being repaired", "accent");
  if (rt.repairTone === "bad" && rt.repairText) return say("Repair failed", "bad");
  if (health === "misconfigured") return say("Settings are wrong", "bad");
  if (health === "force_failed" || health === "force_exhausted" || health === "unstable") return say("Model trouble", "bad");
  if (rt.healthTone === "bad" && rt.healthText) return say("Needs repair", "bad");
  if (rt.repairTone === "accent" && rt.repairText) return say("Repair is waiting", "accent");
  if (rt.invalidRuntimeOverrides > 0) return say("Settings are wrong", "bad");
  if (rt.retryCount > 0) return say("Trying again", "warn");
  if (rt.routingFallbackCount > 0) return say("On a backup model", "warn");
  if (rt.escalationOpenCount > 0) return say("Asked for help", "warn");
  if (paused) return say("Paused", "neutral");
  if (health === "stale") return say("Quiet for long", "warn");
  return null;
}

/** What the five trust levels let an agent do. */
export const TRUST_WORDS: Record<string, string> = {
  L4: "Works on its own within your policy",
  L3: "Asks before what is risky",
  L2: "Asks before most actions",
  L1: "Asks almost always",
  L0: "Does nothing on its own",
};
