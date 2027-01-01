// oversight — the supervisory dashboard's rules, in ONE place.
//
// WHY THIS EXISTS
//
// The Overseer page was a 533-line file that owned every rule it drew: which
// events are worth a refetch, what one event is called, which runs count as
// active, how the roster adds up, and the words a retirement is confirmed
// with. Every one of them was written once, for that page — which is exactly
// the shape the V2 layer cannot migrate: the V2 layer may not import a feature
// at all (src/boundaries.test.ts, R2), so a V2 oversight surface could not
// have reused a single one of them.
//
// So the rules MOVED UP here, and every surface reads the same copy:
//
//   - `overseerShouldRefresh` is the one answer to "does this event change
//     what the dashboard shows?", and `useOverseerReload` is the one refetch
//     it drives (the debounce, the fallback poll, the unsubscribe);
//   - `oversightEventLine` is the one sentence an event is printed as, with the
//     TONE and the ICON FAMILY it belongs to — the glyph itself is each
//     surface's own business, so two surfaces cannot disagree about what an
//     event IS while still drawing it their own way;
//   - the roster arithmetic is one function, so the tiles and the table cannot
//     disagree about what "enabled / total" counts;
//   - the retirement words are one object, so the confirmation both surfaces
//     show promises the same blast radius — and `oversightRetireReport` closes
//     that promise with the daemon's own numbers.
//
// WHAT THE DAEMON ACTUALLY SENDS
//
//   - `/api/runs` answers `runs[]` with `status`, `intent`, `model`, `iters`,
//     `started_unix_ms`, `parent_correlation`, `phase`, `tool` AND the `agent`
//     that owns the run. The row knows who is running it even when the live
//     stream carries no actor for it — a run that began before this browser
//     opened — which is why `oversightRunView` falls back to the row.
//   - `/api/agents` answers `profiles[]` plus `total`, and a page is capped,
//     so a roster bigger than the page has to be SAID, not silently truncated.
//   - `/api/board/help` answers the `open_help[]` calls nobody has answered.
//   - `/api/agents/retire` and `/api/agents/revive` answer how many standing
//     orders and schedules the change paused: the numbers behind the sentence
//     the confirmation makes.
import { useEffect, useRef } from "react";
import { clip } from "@/app/utils";
import { useEvents, type AgentEvent } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import { incidentEventSummary, isIncidentFamilyEvent } from "@/lib/incidentevents";
import { liveWakeLabel, type LiveRunContext } from "@/lib/liveruncontext";
import type {
  AgentListResponseProfilesItem,
  AgentRetireResponse,
  AgentReviveResponse,
  BoardReadResponseMessagesItem,
  RunsListResponseRunsItem,
} from "@/app/api/types.generated";

/** How a supervisory line reads — the V2 badge vocabulary. */
export type OversightTone = "neutral" | "accent" | "good" | "warn" | "bad" | "info";

/**
 * Which family of icon an event belongs to.
 *
 * A KEY, not a component: the rule says a `council.consensus` event is a
 * deliberation, and each surface decides which glyph draws a deliberation. Two
 * surfaces that each switched on `e.kind` would be two rules.
 */
export type OversightIcon =
  | "run-started"
  | "run-completed"
  | "run-failed"
  | "run-continued"
  | "subagent"
  | "council"
  | "help"
  | "board"
  | "retry"
  | "incident"
  | "event";

/**
 * One run, as `/api/runs` answers it.
 *
 * Every field is optional and indexed off the generated row, so this is a
 * NARROWING of the daemon's own shape: a field the daemon drops never crashes
 * the dashboard, and a field it renames is a compile error rather than a blank
 * panel.
 */
export type OversightRun = {
  correlation_id?: RunsListResponseRunsItem["correlation_id"];
  status?: RunsListResponseRunsItem["status"];
  intent?: RunsListResponseRunsItem["intent"];
  agent?: RunsListResponseRunsItem["agent"];
  model?: RunsListResponseRunsItem["model"];
  iters?: RunsListResponseRunsItem["iters"];
  duration_ms?: RunsListResponseRunsItem["duration_ms"];
  started_unix_ms?: RunsListResponseRunsItem["started_unix_ms"];
  parent_correlation?: RunsListResponseRunsItem["parent_correlation"];
  phase?: RunsListResponseRunsItem["phase"];
  tool?: RunsListResponseRunsItem["tool"];
};

/** One roster agent, as `/api/agents` answers it. */
export type OversightAgent = {
  slug: AgentListResponseProfilesItem["slug"];
  name?: AgentListResponseProfilesItem["name"];
  model?: AgentListResponseProfilesItem["model"];
  task_type?: AgentListResponseProfilesItem["task_type"];
  enabled?: AgentListResponseProfilesItem["enabled"];
  retired?: AgentListResponseProfilesItem["retired"];
  retired_reason?: AgentListResponseProfilesItem["retired_reason"];
  retired_ms?: AgentListResponseProfilesItem["retired_ms"];
  owner_agent?: AgentListResponseProfilesItem["owner_agent"];
};

/** One unanswered call for help, as `/api/board/help` answers it. */
export type OversightHelp = {
  id?: BoardReadResponseMessagesItem["id"];
  topic?: BoardReadResponseMessagesItem["topic"];
  from?: BoardReadResponseMessagesItem["from"];
  to?: BoardReadResponseMessagesItem["to"];
  text?: BoardReadResponseMessagesItem["text"];
  ts_unix_ms?: BoardReadResponseMessagesItem["ts_unix_ms"];
  help?: BoardReadResponseMessagesItem["help"];
};

/** How long a payload value may be before it is cut. */
const LABEL_CLIP = 64;

/** How many events the "what just happened" feed keeps. */
const FEED_LIMIT = 10;

/** How long the dashboard waits after a significant event before refetching. */
const DEBOUNCE_MS = 700;

/** The fallback poll, so the view still self-heals if the stream drops. */
const POLL_MS = 15_000;

/** The identity this console's quick action never retires. */
const OWNER_SLUG = "owner";

/**
 * Event kinds that change what the dashboard shows — an arrival of any of these
 * triggers a debounced refetch so the panels reflect reality within about a
 * second instead of waiting out the fallback poll.
 */
const REFRESH_KINDS = new Set([
  "task.received",
  "task.completed",
  "task.failed",
  "task.continued",
  "subagent.spawned",
  "council.consensus",
  "board.posted",
  "agent.retry",
  "agent.repair",
  "agent.resolve",
  "doctor.auto_repair",
]);

/**
 * Whether an event is supervisory-relevant.
 *
 * The incident family is asked too, and it is asked SECOND on purpose: a
 * `doctor.auto_repair` event arrives with a `kind` the refresh set does not
 * name, and the subject is what makes it significant.
 */
export function overseerShouldRefresh(e: AgentEvent): boolean {
  return (!!e.kind && REFRESH_KINDS.has(e.kind)) || isIncidentFamilyEvent(e);
}

/** The text of a payload value, or "" when the value is not text. */
function asText(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** "1 standing order" / "3 standing orders" — the daemon's own count. */
function counted(n: number | undefined, one: string): string {
  const v = n ?? 0;
  return `${v} ${v === 1 ? one : `${one}s`}`;
}

/**
 * The one line an event is printed as, with the family it belongs to.
 *
 * The TONE is a severity, not a hue: a council consensus is informational, so
 * it reads `info` like a sub-agent spawn rather than carrying a colour of its
 * own. The legacy ticker drew it violet, which no surface could name and no
 * rule could explain.
 */
export function oversightEventLine(e: AgentEvent): {
  label: string;
  tone: OversightTone;
  icon: OversightIcon;
} {
  if (isIncidentFamilyEvent(e)) {
    return {
      label: incidentEventSummary(e),
      tone: e.subject === "doctor.auto_repair" ? "warn" : "info",
      icon: "incident",
    };
  }
  const p = e.payload || {};
  switch (e.kind) {
    case "task.received":
      return {
        label: `Run started: ${clip(asText(p.intent), LABEL_CLIP) || e.correlation_id || "task"}`,
        tone: "accent",
        icon: "run-started",
      };
    case "task.completed":
      return {
        label: `Run completed${p.iters ? ` in ${p.iters} step${p.iters === 1 ? "" : "s"}` : ""}`,
        tone: "good",
        icon: "run-completed",
      };
    case "task.failed":
      return {
        // The guard reads the TEXT, not the value: an error that is not text
        // used to leave the label ending in a dangling colon.
        label: `Run failed${asText(p.error) ? `: ${clip(asText(p.error), LABEL_CLIP)}` : ""}`,
        tone: "bad",
        icon: "run-failed",
      };
    case "task.continued":
      return {
        label: "Run went on past its step limit",
        tone: "neutral",
        icon: "run-continued",
      };
    case "subagent.spawned":
      return {
        label: `Helper started: ${clip(asText(p.task), LABEL_CLIP) || p.child_correlation || "delegated"}`,
        tone: "info",
        icon: "subagent",
      };
    case "council.consensus":
      return { label: "Council reached consensus", tone: "info", icon: "council" };
    case "board.posted":
      return p.help
        ? { label: `Help requested by ${p.from || "agent"}`, tone: "warn", icon: "help" }
        : { label: `Board post by ${p.from || "agent"}`, tone: "neutral", icon: "board" };
    case "agent.retry":
      return {
        label: `Retrying ${p.agent || e.actor || "agent"}${
          p.next_attempt && p.max_attempts ? ` ${p.next_attempt}/${p.max_attempts}` : ""
        }${p.reason ? `: ${clip(asText(p.reason), LABEL_CLIP)}` : ""}`,
        tone: "warn",
        icon: "retry",
      };
    default:
      return { label: e.kind || "event", tone: "neutral", icon: "event" };
  }
}

/**
 * The runs that are active.
 *
 * A run with NO status counts as running: the daemon omits the field while a
 * run is in flight, so reading "absent" as "finished" would empty the panel
 * exactly when there is most to watch.
 */
export function oversightActiveRuns(runs: readonly OversightRun[]): OversightRun[] {
  return runs.filter((r) => (r.status || "running") === "running");
}

/** Where one agent stands. */
export type OversightAgentState = "retired" | "enabled" | "paused";

/**
 * The state of one agent.
 *
 * `retired` is read as `=== true`, not as "truthy": the roster counter and the
 * row badge used to disagree about a non-boolean `retired`, and a value this
 * console cannot read must not be counted as a fact.
 */
export function oversightAgentState(a: OversightAgent): OversightAgentState {
  if (a.retired === true) return "retired";
  return a.enabled === false ? "paused" : "enabled";
}

/**
 * How the roster adds up.
 *
 * `total` is the LIVE roster — the agents that are not in the graveyard — so
 * "enabled / total" is a ratio about agents that can still run. `retired` is
 * reported beside it rather than folded in: an operator whose roster is five
 * live agents and five retired ones should not be shown "5 / 5" with no hint
 * that the other five exist.
 */
export function oversightRoster(agents: readonly OversightAgent[]): {
  total: number;
  enabled: number;
  paused: number;
  retired: number;
} {
  const counts = { enabled: 0, paused: 0, retired: 0 };
  for (const a of agents) counts[oversightAgentState(a)]++;
  return { total: counts.enabled + counts.paused, ...counts };
}

/** The newest supervisory events, most recent first. */
export function oversightRecentEvents(
  events: readonly AgentEvent[],
  limit: number = FEED_LIMIT,
): AgentEvent[] {
  return events.filter((e) => overseerShouldRefresh(e)).slice(0, limit);
}

/**
 * Whether this console's quick action may retire the agent.
 *
 * The daemon would allow it. This console does not offer it, because agents
 * name `owner` as the identity they report to and retiring it leaves them
 * pointing at a retired one — the daemon's own reaper reports that as a
 * misconfiguration. A control the surface will not offer must say so, so the
 * surfaces print the reason where the button would be.
 */
export function oversightRetirable(slug: string): boolean {
  return slug !== OWNER_SLUG;
}

/**
 * The confirmation a retirement is asked with.
 *
 * The words are the contract: they name the target, the blast radius and the
 * way back, and both surfaces send the same object.
 */
export function oversightRetireConfirm(ref: string): {
  title: string;
  message: string;
  target: string;
  impact: string;
  recovery: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: `Retire ${ref}?`,
    message: "It stops working and moves to the retired agents.",
    target: `Agent ${ref}`,
    impact: "Stops new wakes and delegation, and pauses its standing orders and schedules.",
    recovery:
      "The identity and history are preserved. You can bring it back later; paused triggers must be re-enabled explicitly.",
    confirmLabel: "Retire agent",
    danger: true,
  };
}

/** What a retirement actually paused, in the daemon's own numbers. */
export function oversightRetireReport(
  ref: string,
  res: Pick<AgentRetireResponse, "standing_paused" | "schedules_paused">,
): string {
  return `Retired ${ref}. Paused ${counted(res.standing_paused, "standing order")} and ${counted(
    res.schedules_paused,
    "schedule",
  )}.`;
}

/**
 * What a revival left paused.
 *
 * A revive re-enables NOTHING the retirement paused — and that includes the
 * agent itself. The daemon's store pauses an agent when it retires it and
 * leaves it paused on revival ("reviving leaves it paused for the operator to
 * explicitly resume", `kernel/modules/agents/roster/roster_store.go`), and a
 * retired profile cannot be re-enabled while it is in the graveyard, so a
 * revived agent is ALWAYS paused. The answer is read from the profile the
 * daemon sent rather than assumed, and it is the agent's own state that decides
 * whether "nothing is left paused" may be printed at all: that sentence is true
 * only when the agent came back enabled and no trigger stayed paused.
 */
export function oversightReviveReport(
  ref: string,
  res: Pick<AgentReviveResponse, "standing_paused" | "schedules_paused"> & {
    profile?: Pick<AgentReviveResponse["profile"], "enabled">;
  },
): string {
  const standing = res.standing_paused ?? 0;
  const schedules = res.schedules_paused ?? 0;
  const left: string[] = [];
  if (res.profile?.enabled === false) {
    left.push("the agent is paused; resume it when it should run again");
  }
  if (standing > 0 || schedules > 0) {
    left.push(
      `${counted(standing, "standing order")} and ${counted(
        schedules,
        "schedule",
      )} are still paused; re-enable them explicitly`,
    );
  }
  if (left.length === 0) return `${ref} is back, and nothing is left paused.`;
  return `${ref} is back. ${left.map((l) => l.charAt(0).toUpperCase() + l.slice(1)).join(". ")}.`;
}

/**
 * What one active run is doing, from the live stream and from the row itself.
 *
 * The live stream wins where it has an answer, because it is the newer of the
 * two; the row fills the gaps. That fallback is the whole reason this is one
 * function: the legacy card omitted the agent chip for every run that started
 * before the page loaded, because it asked only the stream.
 */
export function oversightRunView(
  run: OversightRun,
  ctx?: LiveRunContext,
): { agent: string; phase: string; tool: string; model: string; wake: string; lastEventMs: number } {
  return {
    agent: ctx?.agent || run.agent || "",
    phase: ctx?.phase || run.phase || "",
    tool: ctx?.tool || run.tool || "",
    model: ctx?.model || run.model || "",
    wake: ctx?.wakeSource ? liveWakeLabel(ctx) : "",
    lastEventMs: ctx?.lastEventMs ?? 0,
  };
}

/**
 * The one refetch the dashboard runs: now, on every significant event, and on
 * a slow fallback poll.
 *
 * `reload` is held in a ref so the effect depends on the subscription alone.
 * The stream's `subscribe` is referentially stable, so this subscribes once
 * for the life of the surface — while a `reload` that is a fresh closure each
 * render still gets called, and called with the CURRENT closure.
 */
export function useOverseerReload(reload: () => void): void {
  const { subscribe } = useEvents();
  useCaughtUp(reload);
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  }, [reload]);

  useEffect(() => {
    const run = () => latest.current();
    run();
    const poll = setInterval(run, POLL_MS);
    const pending = { timer: null as ReturnType<typeof setTimeout> | null };
    const unsub = subscribe((e: AgentEvent) => {
      if (!overseerShouldRefresh(e)) return;
      if (pending.timer) clearTimeout(pending.timer);
      pending.timer = setTimeout(run, DEBOUNCE_MS);
    });
    return () => {
      clearInterval(poll);
      unsub();
      if (pending.timer) clearTimeout(pending.timer);
    };
  }, [subscribe]);
}
