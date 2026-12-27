// Policy: what agents may do. The trust levels and ask modes with their words, the one
// sentence the page opens with, the verdicts, and the reader of the policy itself.
//
// WHAT THE DAEMON ACTUALLY SENDS (kernel/app/edict)
//
//   - `/api/edict_show` answers `ask_policy` (allow | prompt | deny), `levels`
//     (capability → "L0".."L4") and `hard_deny` (name + substring + applies_to).
//     A hard-deny rule's `name` is how the daemon remembers it: the rules the
//     operator adds from this console are named `runtime<N>`, and those are the
//     only ones this console may remove.
//   - `/api/edict/test` is a DRY RUN: `eng.Decide` mutates nothing, so it is the
//     safe way to ask "why is this blocked?".
//   - `/api/redact/test` answers only the REDACTED form and the category names
//     — never the matched secret — and the probe text rides the POST body, not
//     a URL, so it cannot land in an access log.
//   - `/api/policy_log` rows are journaled decisions; `seq` is the row id and
//     the cursor key.
import { useCallback, useEffect, useRef, useState } from "react";
import { getJSON } from "@/app/api";
import { byDescValue } from "@/app/format";
import type {
  EdictLogResponseDecisionsItem,
  EdictShowResponse,
  EdictShowResponseHardDenyItem,
  EdictStatsResponse,
  EdictTestResponse,
  RedactTestResponse,
} from "@/app/api/types.generated";

/** How a measurement reads at a glance — the V2 badge vocabulary. */
export type PolicyTone = "neutral" | "accent" | "good" | "warn" | "bad";

/** One governed capability and the trust level it sits at. */
export type PolicyLevelRow = [capability: string, level: string];

/**
 * What `/api/edict_show` answers.
 *
 * Every field is optional: an older daemon (or a fixture) may carry none of
 * them, and each type is indexed off the generated row, so this is a NARROWING
 * of the daemon's own shape rather than a hand-written copy of it.
 */
export type PolicyShow = {
  ask_policy?: EdictShowResponse["ask_policy"];
  levels?: EdictShowResponse["levels"];
  hard_deny?: EdictShowResponse["hard_deny"];
};

/** One hard-deny rule, as the daemon reports it. */
export type PolicyDenyRule = {
  name?: EdictShowResponseHardDenyItem["name"];
  substring?: EdictShowResponseHardDenyItem["substring"];
  applies_to?: EdictShowResponseHardDenyItem["applies_to"];
};

/** The verdict of a dry-run decision (`/api/edict/test`). */
export type PolicyDecision = {
  decision?: EdictTestResponse["decision"];
  capability?: EdictTestResponse["capability"];
  level?: EdictTestResponse["level"];
  reason?: EdictTestResponse["reason"];
  hard_denied?: EdictTestResponse["hard_denied"];
  hard_deny_rule?: EdictTestResponse["hard_deny_rule"];
  would_ask?: EdictTestResponse["would_ask"];
  requires_approval?: EdictTestResponse["requires_approval"];
};

/**
 * One journaled decision, as `/api/policy_log` answers it.
 *
 * A type ALIAS (not an interface) so it satisfies the cursor pager's
 * `Record<string, unknown>` bound, and `seq` is present because it is the
 * pager's dedup key.
 */
export type PolicyLogEntry = {
  seq?: EdictLogResponseDecisionsItem["seq"];
  ts_unix_ms?: EdictLogResponseDecisionsItem["ts_unix_ms"];
  allow?: EdictLogResponseDecisionsItem["allow"];
  hard_denied?: EdictLogResponseDecisionsItem["hard_denied"];
  capability?: EdictLogResponseDecisionsItem["capability"];
  tool?: EdictLogResponseDecisionsItem["tool"];
  reason?: EdictLogResponseDecisionsItem["reason"];
  actor?: EdictLogResponseDecisionsItem["actor"];
  correlation_id?: EdictLogResponseDecisionsItem["correlation_id"];
};

/** The verdict of a redaction probe (`/api/redact/test`). */
export type PolicyRedaction = {
  enabled?: RedactTestResponse["enabled"];
  would_redact?: RedactTestResponse["would_redact"];
  redacted?: RedactTestResponse["redacted"];
  categories?: RedactTestResponse["categories"];
  literal_hit?: RedactTestResponse["literal_hit"];
};

/** The decision counters (`/api/policy`). */
export type PolicyStats = {
  allowed?: EdictStatsResponse["allowed"];
  denied?: EdictStatsResponse["denied"];
  hard_denied?: EdictStatsResponse["hard_denied"];
  denial_rate?: EdictStatsResponse["denial_rate"];
  total?: EdictStatsResponse["total"];
  window_ms?: EdictStatsResponse["window_ms"];
  denied_by_capability?: EdictStatsResponse["denied_by_capability"];
};

/**
 * The levels to choose from, the strictest first. `label` is what the level does; `value`
 * is what the daemon and its log call it. The daemon knows L1 and L3 too, and treats
 * them like L2: it asks every time.
 */
export const POLICY_LEVELS: { value: string; label: string }[] = [
  { value: "L0", label: "Never" },
  { value: "L2", label: "Ask me" },
  { value: "L4", label: "Without asking" },
];

/** The engine-wide ask modes, in the order an operator reads them. */
export const POLICY_MODES: readonly string[] = ["allow", "prompt", "deny"];

/**
 * How a trust level reads: L4 is the only level that needs no eyes, L0 blocks
 * outright, and the three levels in between all pause for a human — so they
 * share one tone rather than pretending to be three different risks.
 */
export function policyLevelTone(level: string): PolicyTone {
  if (level === "L4") return "good";
  if (level === "L0") return "bad";
  return "accent";
}

/** What a level does, in words. A level this console does not know keeps its own name. */
export function policyLevelLabel(level: string): string {
  return POLICY_LEVELS.find((l) => l.value === policyLevelChoice(level))?.label || level;
}

/** Shipped rules that read a command. Their phrase says what they are about; it is not searched for. */
export function policyRuleReads(rule: PolicyDenyRule): boolean {
  return ["wipe-system", "format-disk", "turn-off"].includes(rule.name ?? "");
}

/** The choice a level belongs to. */
export function policyLevelChoice(level: string): string {
  return level === "L1" || level === "L3" ? "L2" : level;
}

/**
 * How an ask mode reads.
 *
 * A mode this console does not know is NEUTRAL, not good: an ask mode is the
 * switch that decides whether a call waits for a human, so an unrecognised one
 * must never paint itself as "autonomous".
 */
export function policyModeTone(mode: string): PolicyTone {
  if (mode === "deny") return "bad";
  if (mode === "prompt") return "warn";
  if (mode === "allow") return "good";
  return "neutral";
}

/** What happens when an action is set to ask. An unread or unknown mode says so. */
export function policyModeLabel(mode: string): string {
  if (mode === "prompt") return "AGEZT asks you and waits";
  if (mode === "allow") return "It runs without asking";
  if (mode === "deny") return "It is refused";
  return mode ? `Not known (${mode})` : "Not known yet";
}

/** What the capabilities are, in the words of a person. The daemon's list may grow; a
 *  name that is not here is shown as it is. */
const CAPABILITIES: Record<string, string> = {
  acp_agent: "Hand work to an outside coding agent",
  board: "Write to other agents",
  "browser.action": "Click and type in a browser",
  "browser.read": "Read web pages in a browser",
  "code.exec": "Write and run code",
  coding: "Let a coding agent change a copy of a project",
  "config.read": "Read the settings",
  "config.write": "Change the settings",
  delegate: "Hand work to other agents",
  "file.delete": "Delete files",
  "file.list": "List files",
  "file.read": "Read files",
  "file.write": "Write files",
  "homeassistant.call": "Switch things in your home",
  "homeassistant.read": "See the state of your home",
  "http.get": "Fetch from the web",
  "http.post": "Send to the web",
  introspect: "See how AGEZT is doing",
  "market.install": "Install packs from the marketplace",
  "mcp.call": "Use the tools of MCP servers",
  "mcp.install": "Add MCP servers",
  memory: "Remember and recall",
  notify: "Send you messages",
  oversee: "Stop, pause and wake other agents",
  "plugin.call": "Use the tools of plugins",
  "provider.call": "Use AI models",
  remote_run: "Run work on another AGEZT",
  research: "Research a question on the web",
  "runs.read": "Look at past runs",
  schedule: "Plan work for later",
  shell: "Run commands",
  skill: "Change what they know how to do",
  standing: "Set up work that starts by itself",
  "tool.forge": "Make new tools",
  "web.search": "Search the web",
  workboard: "Keep the task board",
  "workflow.manage": "Change and run workflows",
  world: "Keep the map of people and things",
};

export function policyCapabilityTitle(capability: string): string {
  return CAPABILITIES[capability] ?? capability;
}

/**
 * The governed capabilities, in a stable order.
 *
 * The daemon answers a MAP, and a map has no order the operator can rely on;
 * alphabetical by capability is the one order that does not move when a level
 * changes.
 */
export function policyLevelRows(levels?: PolicyShow["levels"]): PolicyLevelRow[] {
  return levels ? Object.entries(levels).sort((a, b) => a[0].localeCompare(b[0])) : [];
}

/** How the governed capabilities spread across the trust ladder. */
export type PolicyPosture = {
  /** How many capabilities sit at each level. */
  counts: Record<string, number>;
  /** The level most capabilities sit at, or "" when nothing is governed. */
  dominant: string;
  /** The rows that are NOT at the dominant level — the only ones worth a glance. */
  exceptions: PolicyLevelRow[];
  /** The rows that ARE at the dominant level. */
  uniform: PolicyLevelRow[];
};

/**
 * The posture of the trust ladder.
 *
 * In the default-allow posture every capability sits at the same level, and
 * thirty-six identical rows read like a ledger while saying one sentence. So
 * the posture leads with that sentence and the EXCEPTIONS, and the uniform
 * majority is what the surfaces fold.
 *
 * The three parts are computed together on purpose: a surface that computed
 * its own exceptions against its own dominant level could show a "3 exceptions"
 * that disagrees with the sentence beside it.
 *
 * `sort` is stable, so a tie between two equally common levels keeps the one
 * that appears first in the (alphabetical) capability order — the same answer
 * the legacy page gave, which is what keeps a tie from flipping the page's
 * headline when an unrelated capability is added.
 */
export function policyPosture(rows: readonly PolicyLevelRow[]): PolicyPosture {
  const counts: Record<string, number> = {};
  for (const [, level] of rows) counts[level] = (counts[level] || 0) + 1;
  const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  return {
    counts,
    dominant,
    exceptions: rows.filter(([, level]) => level !== dominant),
    uniform: rows.filter(([, level]) => level === dominant),
  };
}

/** What an action set to a level really does while the engine is in an ask mode. */
type PolicyEffect = "free" | "ask" | "never" | "unknown";

function policyEffect(level: string, mode: string): PolicyEffect {
  if (level === "L0") return "never";
  if (level === "L4") return "free";
  if (mode === "allow") return "free";
  if (mode === "prompt") return "ask";
  if (mode === "deny") return "never";
  return "unknown";
}

/**
 * The one sentence of the page: what agents may do as things are set now.
 *
 * It joins the levels with the ask mode, because a level alone does not say what happens:
 * with asking switched off, everything that is set to ask runs. What cannot be told is
 * said, and never counted among what is allowed or asked.
 */
export function policySentence(rows: readonly PolicyLevelRow[], mode: string): string {
  const n: Record<PolicyEffect, number> = { free: 0, ask: 0, never: 0, unknown: 0 };
  for (const [, level] of rows) n[policyEffect(level, mode)]++;
  const total = rows.length;
  if (total === 0) return "";
  if (n.free === total) return "Agents may do everything without asking you.";
  if (n.ask === total) return "Agents ask you before everything they do.";
  if (n.never === total) return "Agents may do nothing.";
  const parts = [
    n.free > 0 && `may do ${n.free} of ${total} things without asking`,
    n.ask > 0 && `ask you before ${n.ask}${n.free > 0 ? " more" : ` of ${total} things`}`,
    n.never > 0 && `may never do ${n.never}${n.free + n.ask > 0 ? "" : ` of ${total} things`}`,
    n.unknown > 0 && `have ${n.unknown} set to ask, and how that is answered is not known`,
  ].filter(Boolean) as string[];
  const last = parts.pop()!;
  return `Agents ${parts.length > 0 ? `${parts.join(", ")} and ${last}` : last}.`;
}

/** Why the levels alone would mislead: some are set to ask and nobody is asked. */
export function policyAskingOff(rows: readonly PolicyLevelRow[], mode: string): number {
  return mode === "allow" ? rows.filter(([, level]) => level !== "L0" && level !== "L4").length : 0;
}

/** The capability names, in the same order as the rows. */
export function policyCapabilityNames(rows: readonly PolicyLevelRow[]): string[] {
  return rows.map(([capability]) => capability);
}

/** Whether a substring may become a deny rule. */
export function policyDenyRuleValid(substring: string): boolean {
  return substring.trim() !== "";
}

/**
 * The rule spec the daemon takes: a bare substring, or "<capability>:substring"
 * when it is scoped to one capability.
 *
 * The substring is TRIMMED here, not at the call site: an operator who pastes
 * " rm -rf " means `rm -rf`, and a rule carrying the surrounding spaces would
 * silently never match.
 */
export function policyDenyRuleSpec(scope: string, substring: string): string {
  const s = substring.trim();
  return scope ? `${scope}:${s}` : s;
}

/**
 * Whether this console may remove the rule.
 *
 * Only the rules the operator added from here are named `runtime<N>`; the ones
 * the daemon ships are the safety floor, and a UI that could delete them would
 * be a UI that can quietly drop the floor.
 */
export function policyDenyRemovable(rule: PolicyDenyRule): boolean {
  return (rule.name ?? "").startsWith("runtime");
}

/**
 * The verdict of a dry run. The order is the rule: a block wins over everything, and a
 * "deny" that requires approval is a question, not a refusal. `would_ask` alone means the
 * level says ask while the ask mode lets it run, which is not a question either.
 */
export function policyDecisionOutcome(d: PolicyDecision): { label: string; tone: PolicyTone } {
  if (d.hard_denied) return { label: "Blocked", tone: "bad" };
  if (d.decision === "deny" && !d.requires_approval) return { label: "Refused", tone: "bad" };
  if (d.requires_approval) return { label: "Asks you first", tone: "accent" };
  if (d.would_ask) return { label: "Runs, because asking is off", tone: "warn" };
  return { label: "Allowed", tone: "good" };
}

/**
 * The verdict of a redaction probe.
 *
 * A disabled redactor is its own verdict and the loudest one: "no match" would
 * be true and useless, because nothing would ever be scrubbed.
 */
export function policyRedactOutcome(r: PolicyRedaction): { label: string; tone: PolicyTone } {
  if (!r.enabled) return { label: "The filter is off", tone: "bad" };
  if (r.would_redact) return { label: "It would be removed", tone: "good" };
  return { label: "Nothing found", tone: "neutral" };
}

/** The verdict of one journaled decision. */
export function policyLogVerdict(e: PolicyLogEntry): { label: string; tone: PolicyTone } {
  if (e.allow) return { label: "Allowed", tone: "good" };
  return e.hard_denied ? { label: "Blocked", tone: "bad" } : { label: "Refused", tone: "bad" };
}

/** The daemon's reason for a decision, without its shorthand for levels and modes. */
export function policyReason(reason: string | undefined): string {
  const r = (reason ?? "").trim();
  // A run that is held to a lower level than the policy says so in its own words.
  if (/ceiling/i.test(r)) return r;
  const set = /^capability set to (L\d)/.exec(r);
  if (set) return `Set to “${policyLevelLabel(set[1])}”`;
  if (/AskPolicy=AskDeny/.test(r)) return "Set to ask, and asking is answered with no";
  if (/AskPolicy=AskAllow/.test(r)) return "Set to ask, and asking is off";
  if (/AskPolicy=AskPrompt/.test(r)) return "Needed your approval";
  return r;
}

/** The counters as a sentence. */
export function policyStatsSentence(s: PolicyStats): string {
  const total = s.total ?? 0;
  if (total === 0) return "";
  const denied = s.denied ?? 0;
  const hours = Math.round((s.window_ms ?? 0) / 3_600_000);
  const when = hours >= 1 ? ` in the last ${hours === 1 ? "hour" : `${hours} hours`}` : "";
  const refused = denied === 0 ? "none refused" : `${denied} refused (${Math.max(1, Math.round((s.denial_rate ?? denied / total) * 100))}%)`;
  const hard = s.hard_denied ? `, ${s.hard_denied} of them by a blocked phrase` : "";
  return `${total} decisions${when}: ${s.allowed ?? 0} allowed, ${refused}${hard}.`;
}

/** The capabilities that were denied, most-denied first, with their counts. */
export function policyDeniedByCapability(stats?: PolicyStats | null): [string, number][] {
  const by = stats?.denied_by_capability || {};
  return byDescValue(by).map((name) => [name, by[name]] as [string, number]);
}

/**
 * The policy as it is now.
 *
 * It does not poll on purpose: a page that re-reads itself would move under the person
 * who is choosing a level.
 */
export function usePolicyShow(): {
  show: PolicyShow | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
} {
  const [show, setShow] = useState<PolicyShow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const d = await getJSON("/api/edict_show");
      if (!alive.current) return;
      setShow(d);
      setError(null);
    } catch (e) {
      if (!alive.current) return;
      setError((e as Error).message);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  return { show, error, loading, reload };
}
