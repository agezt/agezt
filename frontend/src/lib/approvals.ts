// approvals — the human-in-the-loop queue's derivations, in ONE place.
//
// WHY THIS EXISTS
//
// The queue had its rules in two files that could drift: the header bell
// (`components/ApprovalsBell.tsx`) owned `approvalLabel` and the `PendingApproval`
// type, and the full page (`features/govern/components/Approvals.tsx`) imported
// BOTH from the bell — a feature reaching into a shared component for its
// vocabulary. The V2 layer may not import a feature at all (src/boundaries.test.ts,
// R2), so a V2 approvals surface could not have used them where they lived.
//
// So the derivations MOVED UP here, and every surface reads the same copy:
//
//   - the page and the bell share ONE queue reader (`useApprovalsQueue`) — the
//     15 s poll and the `approval.*` refetch were copy-pasted between them;
//   - the label, the tool line, the history label, the status tone, the effect
//     tone and the counts are pure functions with one implementation;
//   - the wire types are NARROWINGS of the generated daemon catalogue
//     (`app/api/types.generated.ts`), so a renamed daemon field is a compile
//     error instead of a column that silently goes blank.
//
// WHAT THE DAEMON ACTUALLY SENDS (kernel/app/approvals/live.go, history.go)
//
//   - a pending row carries the whole decision context — actor, correlation id,
//     effect class, predicted effects, affected resources, rollback notes,
//     confidence, ambiguity, the harmful reading, the confirmation prompt and
//     the verbatim tool input. The legacy page showed FOUR of those fields.
//   - `created_unix` / `timeout_unix` are SECONDS (`time.Time.Unix()`); the
//     history row's `ts_unix_ms` is milliseconds. Mixing them up is a clock that
//     is off by a factor of a thousand, so the conversion is a named function.
//   - a history row's `status` is granted | denied | timeout | pending — the
//     last one is a request whose resolution was never journaled.
//   - `confidence` / `ambiguity_score` are 0..1, and **0 means unspecified**
//     (kernel/approval/approval.go), so a zero is not a measurement.
import { useCallback, useEffect, useRef, useState } from "react";
import { getJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import type {
  ApprovalsResponsePendingItem,
  ApprovalsLogResponseApprovalsItem,
} from "@/app/api/types.generated";

/**
 * One request waiting for the operator's decision.
 *
 * Every field is optional: the label only needs the capability and the reason,
 * and a fixture (or an older daemon) may carry nothing else. The types are
 * indexed off the generated row, so this is a NARROWING of the daemon's own
 * shape rather than a hand-written copy of it.
 */
export type PendingApproval = {
  id?: ApprovalsResponsePendingItem["id"];
  capability?: ApprovalsResponsePendingItem["capability"];
  tool_name?: ApprovalsResponsePendingItem["tool_name"];
  reason?: ApprovalsResponsePendingItem["reason"];
  input?: ApprovalsResponsePendingItem["input"];
  actor?: ApprovalsResponsePendingItem["actor"];
  correlation_id?: ApprovalsResponsePendingItem["correlation_id"];
  created_unix?: ApprovalsResponsePendingItem["created_unix"];
  timeout_unix?: ApprovalsResponsePendingItem["timeout_unix"];
  effect_class?: ApprovalsResponsePendingItem["effect_class"];
  predicted_effects?: ApprovalsResponsePendingItem["predicted_effects"];
  affected_resources?: ApprovalsResponsePendingItem["affected_resources"];
  rollback_notes?: ApprovalsResponsePendingItem["rollback_notes"];
  confidence?: ApprovalsResponsePendingItem["confidence"];
  canonical_intent?: ApprovalsResponsePendingItem["canonical_intent"];
  harmful_interpretation?: ApprovalsResponsePendingItem["harmful_interpretation"];
  ambiguity_score?: ApprovalsResponsePendingItem["ambiguity_score"];
  regret_axes?: ApprovalsResponsePendingItem["regret_axes"];
  confirmation_prompt?: ApprovalsResponsePendingItem["confirmation_prompt"];
  rememberable?: ApprovalsResponsePendingItem["rememberable"];
};

/**
 * One resolved decision, as `/api/approvals_log` answers it.
 *
 * Declared as a type ALIAS of an object literal type (not an interface) so it
 * satisfies the cursor pager's `Record<string, unknown>` bound, and every field
 * is indexed off the generated row — a narrowing, not a copy.
 */
export type ApprovalHistoryRow = {
  approval_id: ApprovalsLogResponseApprovalsItem["approval_id"];
  status: ApprovalsLogResponseApprovalsItem["status"];
  capability: ApprovalsLogResponseApprovalsItem["capability"];
  tool: ApprovalsLogResponseApprovalsItem["tool"];
  reason: ApprovalsLogResponseApprovalsItem["reason"];
  actor: ApprovalsLogResponseApprovalsItem["actor"];
  correlation_id: ApprovalsLogResponseApprovalsItem["correlation_id"];
  resolved_by: ApprovalsLogResponseApprovalsItem["resolved_by"];
  seq: ApprovalsLogResponseApprovalsItem["seq"];
  ts_unix_ms: ApprovalsLogResponseApprovalsItem["ts_unix_ms"];
};

/** What the operator can do with a waiting request. */
export type ApprovalDecision = "grant" | "deny";

/** What a grant is kept for. Absent = this one call only. */
export type ApprovalRemember = "run" | "always";

/** The `/api/decide` body: `remember` is sent only when the operator chose it. */
export function decideBody(
  id: string,
  decision: ApprovalDecision,
  remember?: ApprovalRemember,
): Record<string, string> {
  return remember ? { id, decision, remember } : { id, decision };
}

/** How a measurement reads at a glance — the V2 tone vocabulary. */
export type ApprovalTone = "good" | "bad" | "warn" | "neutral";

/** The history buckets. `all` is every row the log returned. */
export type ApprovalHistoryFilter = "all" | "granted" | "denied" | "timeout";

/** How often the queue re-reads itself, under the live event refetch. */
const APPROVALS_POLL_MS = 15_000;

/**
 * The one-line summary of a waiting request.
 *
 * The capability is the subject; the reason is why it is asking. A blank or
 * whitespace-only reason is NOT appended — "shell.exec — " is worse than
 * "shell.exec".
 */
export function approvalLabel(a: PendingApproval): string {
  const cap = a.capability || a.tool_name || "capability";
  const why = (a.reason || "").trim();
  return why ? `${cap}: ${why}` : cap;
}

/**
 * The tool name, but only when it says something the capability does not.
 *
 * A row whose tool IS the capability would print the same word twice, and the
 * operator would read the repetition as two facts.
 */
export function approvalToolLine(a: PendingApproval): string | null {
  const tool = a.tool_name || "";
  const cap = a.capability || "";
  return tool && cap && tool !== cap ? tool : null;
}

/** The one-line summary of a resolved decision. */
export function approvalHistoryLabel(h: ApprovalHistoryRow): string {
  return h.reason || h.capability || h.tool || "decision";
}

/**
 * How a decision reads: granted is good, denied is bad, and a TIMEOUT is its
 * own thing — the operator never answered, so it must not read as a refusal
 * they made (the legacy history drew every non-grant as a denial).
 */
export function approvalStatusTone(status?: string): ApprovalTone {
  switch (status) {
    case "granted":
      return "good";
    case "denied":
      return "bad";
    case "timeout":
      return "warn";
    default:
      return "neutral";
  }
}

/**
 * How an action's reversibility reads (kernel/approval: read_only / reversible /
 * compensable / irreversible). An unknown class is neutral, not good: a class
 * this console does not know is not a safe one.
 */
export function approvalEffectTone(effectClass?: string): ApprovalTone {
  switch (effectClass) {
    case "irreversible":
      return "bad";
    case "compensable":
      return "warn";
    case "reversible":
      return "good";
    default:
      return "neutral";
  }
}

/** The most characters of a request that are judged at a glance. */
export const APPROVAL_GLANCE = 240;

/** The classes a short card may approve; "" is a tool that declares none. A class this
 *  console does not know is not on the list, so it is not taken for a safe one. */
const GLANCE_CLASSES = ["", "read_only", "reversible"];

/** Whether a yes may be given on a short card (Home, the bell). It may only where
 *  everything that decides it is on the card. The rest is approved on its own page, with
 *  the whole request in front of the person. */
export function approvableAtAGlance(a: PendingApproval): boolean {
  return (
    GLANCE_CLASSES.includes(a.effect_class ?? "") &&
    !a.confirmation_prompt &&
    !a.harmful_interpretation &&
    [a.input ?? "", ...(a.predicted_effects ?? []), ...(a.affected_resources ?? [])].join("").length <= APPROVAL_GLANCE
  );
}

/** Whether a journal event changes the queue. */
export function approvalEventMatches(e: { kind?: string }): boolean {
  return (e.kind || "").startsWith("approval.");
}

/** The history rows of one bucket. `all` is every row, unfiltered. */
export function approvalHistoryRows(
  rows: readonly ApprovalHistoryRow[],
  filter: ApprovalHistoryFilter,
): ApprovalHistoryRow[] {
  return filter === "all" ? [...rows] : rows.filter((r) => r.status === filter);
}

/** The count of each bucket, so a chip can say "denied 3" before it is opened. */
export function approvalHistoryCounts(
  rows: readonly ApprovalHistoryRow[],
): Record<ApprovalHistoryFilter, number> {
  const counts: Record<ApprovalHistoryFilter, number> = {
    all: rows.length,
    granted: 0,
    denied: 0,
    timeout: 0,
  };
  for (const row of rows) {
    if (row.status === "granted") counts.granted++;
    else if (row.status === "denied") counts.denied++;
    else if (row.status === "timeout") counts.timeout++;
  }
  return counts;
}

/**
 * When the request was submitted, in milliseconds — or null when the daemon
 * sent no usable time.
 *
 * The wire is SECONDS, and a zero `time.Time` serialises as a large NEGATIVE
 * number, so "absent" is `not > 0`, not "falsy".
 */
export function approvalCreatedMs(a: PendingApproval): number | null {
  const s = a.created_unix;
  return typeof s === "number" && s > 0 ? s * 1000 : null;
}

/**
 * When the daemon would auto-deny the request, in milliseconds — or null.
 *
 * Timeouts default to DENY (kernel/approval: "Time-outs default to deny"), so
 * this is the deadline the operator is actually racing.
 */
export function approvalTimeoutMs(a: PendingApproval): number | null {
  const s = a.timeout_unix;
  return typeof s === "number" && s > 0 ? s * 1000 : null;
}

/** Whether the auto-deny deadline has already passed. No deadline, no expiry. */
export function approvalExpired(a: PendingApproval, nowMs: number): boolean {
  const deadline = approvalTimeoutMs(a);
  return deadline !== null && deadline <= nowMs;
}

/**
 * What a header may CLAIM about the queue: the number, or "unread".
 *
 * An unread queue is not an empty queue. When the read failed and nothing is
 * known, printing "0" is the most reassuring sentence on the screen and the
 * least true one — this is the queue where a click grants a real action.
 */
export function approvalQueueCountLabel(
  pending: readonly PendingApproval[],
  error: string | null,
): string {
  if (error && pending.length === 0) return "unread";
  return String(pending.length);
}

/**
 * The agent's confidence in its own prediction, as a percentage — or null.
 *
 * **0 means unspecified** on the wire, so a zero prints nothing rather than a
 * confident "0%". A value above 1 is clamped: a percentage over 100 is a bug
 * the console should not print.
 */
export function approvalConfidenceLabel(a: PendingApproval): string | null {
  const c = a.confidence;
  return typeof c === "number" && c > 0 ? `${Math.round(Math.min(1, c) * 100)}%` : null;
}

/** The interpreter's uncertainty, as a percentage — or null when unspecified. */
export function approvalAmbiguityLabel(a: PendingApproval): string | null {
  const s = a.ambiguity_score;
  return typeof s === "number" && s > 0 ? `${Math.round(Math.min(1, s) * 100)}%` : null;
}

/** The bell's badge: a hundred or more collapses, so the plate never grows. */
export function approvalCountLabel(n: number): string {
  return n > 99 ? "99+" : String(n);
}

/**
 * The live queue, read once for every surface that shows it.
 *
 * The page and the bell both need the same three things — the pending rows, a
 * way to re-read them, and the error when the read failed — and they used to
 * carry two copies of the same poll and the same `approval.*` subscription.
 * One reader, two surfaces.
 *
 * The error is returned rather than swallowed: the bell may choose to keep the
 * last known list, but a surface that cannot tell "empty" from "unread" will
 * print an all-clear it cannot stand behind.
 */
export function useApprovalsQueue(): {
  pending: PendingApproval[];
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
} {
  const { subscribe } = useEvents();
  const [pending, setPending] = useState<PendingApproval[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const d = await getJSON("/api/approvals");
      if (!alive.current) return;
      setPending(d.pending || []);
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
    const id = setInterval(() => void reload(), APPROVALS_POLL_MS);
    return () => {
      alive.current = false;
      clearInterval(id);
    };
  }, [reload]);

  // Any approval lifecycle event (requested / granted / denied / timeout)
  // changes the pending set, so the authoritative list is re-read.
  useEffect(
    () =>
      subscribe((e) => {
        if (approvalEventMatches(e)) void reload();
      }),
    [subscribe, reload],
  );

  useCaughtUp(() => void reload());

  return { pending, error, loading, reload };
}
