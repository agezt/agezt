// policy — the capability control center's derivations, in ONE place.
//
// WHY THIS EXISTS
//
// The Policy page was a 766-line file that owned the trust ladder, the ask
// mode, the hard-deny list, the decision verdict, the redaction verdict and the
// decision log in ONE component. Every rule in it was written once, for that
// page — which is exactly the shape the V2 layer cannot migrate: the V2 layer
// may not import a feature at all (src/boundaries.test.ts, R2), so a V2 policy
// surface could not have reused a single one of them.
//
// So the rules MOVED UP here, and every surface reads the same copy:
//
//   - the trust ladder (L0..L4) and the ask modes are the shared vocabulary;
//   - the posture — how the governed capabilities spread across the ladder,
//     which level dominates and which rows are the EXCEPTIONS — is one pure
//     function, so two surfaces cannot disagree about what "the dominant
//     level" means;
//   - the three verdicts (a dry-run decision, a redaction probe, a logged
//     decision) are pure functions with one implementation;
//   - `/api/edict_show` is read by ONE reader (`usePolicyShow`) that the
//     legacy page and the V2 surface both use.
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
 * The trust ladder (edict L0..L4). Lower is more restrictive.
 *
 * The label carries BOTH halves on purpose: the code an operator reads in the
 * log ("L2") and the word that says what it does ("ask-first").
 */
export const POLICY_LEVELS: { value: string; label: string }[] = [
  { value: "L0", label: "L0 · deny" },
  { value: "L1", label: "L1 · ask" },
  { value: "L2", label: "L2 · ask-first" },
  { value: "L3", label: "L3 · ask-scoped" },
  { value: "L4", label: "L4 · allow" },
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

/** The full label of a trust level — "L4 · allow" — or the raw level. */
export function policyLevelLabel(level: string): string {
  return POLICY_LEVELS.find((l) => l.value === level)?.label || level;
}

/**
 * The word half of a trust level's label — "allow" — or "" for a level this
 * console does not know. An unknown level has no word to print, and inventing
 * one would be a rule the daemon never stated.
 */
export function policyLevelShort(level: string): string {
  const label = POLICY_LEVELS.find((l) => l.value === level)?.label;
  return label ? label.replace(/^L\d · /, "") : "";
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

/** The operator-facing word for an ask mode. */
export function policyModeLabel(mode: string): string {
  if (mode === "allow") return "autonomous";
  return mode || "unknown";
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
 * The operator-facing verdict of a dry-run decision: a hard deny, a plain deny,
 * an ask (the call is allowed but would pause for approval), or a clean allow.
 *
 * The ORDER is the rule. A hard deny is a hard deny even when the engine also
 * says the call would ask; and `decision === "deny"` with `requires_approval`
 * is an ASK, not a denial — the legacy page got that right and it is the one
 * sentence an operator reads to know whether they will be interrupted.
 */
export function policyDecisionOutcome(d: PolicyDecision): { label: string; tone: PolicyTone } {
  if (d.hard_denied) return { label: "DENY · hard", tone: "bad" };
  if (d.decision === "deny" && !d.requires_approval) return { label: "DENY", tone: "bad" };
  if (d.requires_approval || d.would_ask) return { label: "ASK", tone: "accent" };
  return { label: "ALLOW", tone: "good" };
}

/**
 * The verdict of a redaction probe.
 *
 * A disabled redactor is its own verdict and the loudest one: "no match" would
 * be true and useless, because nothing would ever be scrubbed.
 */
export function policyRedactOutcome(r: PolicyRedaction): { label: string; tone: PolicyTone } {
  if (!r.enabled) return { label: "redactor OFF", tone: "bad" };
  if (r.would_redact) return { label: "would redact", tone: "good" };
  return { label: "no match", tone: "neutral" };
}

/** The verdict of one journaled decision. */
export function policyLogVerdict(e: PolicyLogEntry): { label: string; tone: PolicyTone } {
  if (e.allow) return { label: "allow", tone: "good" };
  return e.hard_denied ? { label: "DENY(hard)", tone: "bad" } : { label: "DENY", tone: "bad" };
}

/** The capabilities that were denied, most-denied first, with their counts. */
export function policyDeniedByCapability(stats?: PolicyStats | null): [string, number][] {
  const by = stats?.denied_by_capability || {};
  return byDescValue(by).map((name) => [name, by[name]] as [string, number]);
}

/**
 * The live policy posture, read once for every surface that shows it.
 *
 * The legacy page and the V2 surface both need the same three things — the
 * show payload, a way to re-read it after an action, and the error when the
 * read failed — and they used to carry two copies of the same fetch. One
 * reader, two surfaces.
 *
 * There is no poll and no event subscription on purpose: the legacy page had
 * neither, and a policy page that re-read itself would be a page that moves
 * under the operator while they are choosing a level.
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
