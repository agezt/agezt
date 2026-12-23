// V2 Approvals — the human-in-the-loop queue, as two tables you can scan.
//
// WHY THIS EXISTS
//
// The legacy page was 183 lines of two card stacks. It showed FOUR of the
// fields the daemon sends for a waiting request — the capability, the tool, the
// reason and the id — and hid the other fifteen: who asked, which run, what the
// action would change, which resources it touches, how it could be undone, how
// confident the agent is, how ambiguous the request was, the most plausible
// costly misreading, the question the daemon wants answered, and the verbatim
// input the model passed to the tool.
//
// That is the whole decision. An operator asked to grant `file.delete` with
// only a capability name and a one-line reason is not deciding; they are
// guessing. So this surface is a TABLE of what is waiting plus ONE row
// expansion carrying the rest, and a second table of what was already decided.
//
// WHAT CHANGED, AND WHAT DID NOT
//
//   - the daemon's contract is untouched: `/api/approvals`, `/api/approvals_log`
//     and `/api/decide` with the same payloads;
//   - the derivations are shared with the legacy page and the bell through
//     `lib/approvals.ts` (R2: the V2 layer may not import a feature);
//   - the history is PAGED. The daemon's default page is 20 rows
//     (`kernel/app/approvals/history.go`), and the legacy page asked for no
//     limit and ignored `next_cursor` — so "no granted decisions on record"
//     could be true while a hundred sat one page away;
//   - a TIMED-OUT decision is visible. The daemon journals granted, denied AND
//     timeout; the legacy filter had no timeout bucket, so a request nobody
//     answered was invisible in history and, when it did render, was drawn as a
//     denial the operator never made.
import * as React from "react";
import { Check, CheckSquare, History, RefreshCw, ShieldAlert, X } from "lucide-react";
import { postAction } from "@/app/api";
import { useCursorPager } from "@/app/cursor-pager";
import { useEvents } from "@/app/events";
import { clip, fmtAgo, fmtDateTime, fmtDue, fmtWhen, prettyJSON } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { openRun } from "@/lib/runnav";
import {
  approvalAmbiguityLabel,
  approvalConfidenceLabel,
  approvalCreatedMs,
  approvalEffectTone,
  approvalEventMatches,
  approvalExpired,
  approvalHistoryCounts,
  approvalHistoryLabel,
  approvalHistoryRows,
  approvalLabel,
  approvalQueueCountLabel,
  approvalStatusTone,
  approvalTimeoutMs,
  approvalToolLine,
  decideBody,
  useApprovalsQueue,
  type ApprovalDecision,
  type ApprovalHistoryFilter,
  type ApprovalHistoryRow,
  type ApprovalRemember,
  type ApprovalTone,
} from "@/lib/approvals";

/** How many decisions the first history page asks for. */
const HISTORY_PAGE = 50;

/** The V2 badge vocabulary, applied to a derivation's tone key. */
const TONE_CLASS: Record<ApprovalTone, BadgeTone> = {
  good: "good",
  bad: "bad",
  warn: "warn",
  neutral: "neutral",
};

/** The history buckets, in the order an operator reads them. */
const HISTORY_FILTERS: { id: ApprovalHistoryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "granted", label: "Granted" },
  { id: "denied", label: "Denied" },
  { id: "timeout", label: "Timed out" },
];

export function ApprovalsV2() {
  const ui = useUI();
  const { subscribe } = useEvents();
  const queue = useApprovalsQueue();
  const {
    paged: decisions,
    error: historyError,
    loading: historyLoading,
    loadMore,
    loadingMore,
    moreError,
    hasMore,
    reload: reloadHistory,
  } = useCursorPager<ApprovalHistoryRow>(
    "/api/approvals_log",
    "approvals",
    "approval_id",
    HISTORY_PAGE,
  );

  const [filter, setFilter] = React.useState<ApprovalHistoryFilter>("all");
  const [busy, setBusy] = React.useState<string | null>(null);
  /** The waiting request whose decision context is open. */
  const [open, setOpen] = React.useState<string | null>(null);

  // A decision made anywhere — this console, the CLI, a channel, or the
  // daemon's own timeout — changes the history too, not only the queue.
  React.useEffect(
    () =>
      subscribe((e) => {
        if (approvalEventMatches(e)) reloadHistory();
      }),
    [subscribe, reloadHistory],
  );

  const counts = React.useMemo(() => approvalHistoryCounts(decisions), [decisions]);
  const rows = React.useMemo(
    () => approvalHistoryRows(decisions, filter),
    [decisions, filter],
  );

  function reloadAll() {
    void queue.reload();
    reloadHistory();
  }

  async function decide(id: string, decision: ApprovalDecision, remember?: ApprovalRemember) {
    setBusy(id);
    try {
      await postAction("/api/decide", decideBody(id, decision, remember));
      ui.toast(
        remember === "always"
          ? "Granted, and allowed from now on"
          : remember === "run"
            ? "Granted for the rest of this run"
            : decision === "grant"
              ? "Granted"
              : "Denied",
        "success",
      );
      reloadAll();
    } catch (e) {
      // A decision that did not land is not a decision: the row stays and the
      // buttons come back, so the operator can try again.
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const queueUnread = queue.error !== null && queue.pending.length === 0;

  return (
    <Page
      icon={CheckSquare}
      title="Approvals"
      description="Human-in-the-loop queue — the capabilities the policy refuses to auto-decide."
      width="full"
      actions={
        <>
          <span className="text-xs text-ink-muted">
            {queueUnread
              ? "the queue could not be read"
              : `${queue.pending.length} request${queue.pending.length === 1 ? "" : "s"} waiting`}
          </span>
          <Button
            variant="ghost"
            onClick={reloadAll}
            disabled={queue.loading}
            aria-label="Reload"
            title="Reload"
          >
            <RefreshCw className={queue.loading ? "animate-spin" : undefined} />
          </Button>
        </>
      }
    >
      {/* ── The live queue ─────────────────────────────────────────────── */}
      <section className="grid gap-field-gap">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Waiting on you
          </h2>
          <Badge tone={queue.pending.length > 0 || queueUnread ? "warn" : "neutral"}>
            {approvalQueueCountLabel(queue.pending, queue.error)}
          </Badge>
        </div>

        {queueUnread ? (
          <ErrorState
            title="The queue could not be read"
            message={`${queue.error} — the count above is not a real zero.`}
            onRetry={() => void queue.reload()}
          />
        ) : queue.pending.length === 0 ? (
          <EmptyState
            icon={ShieldAlert}
            title="No agent is waiting on your eyes"
            description="The policy engine is auto-deciding. A request that needs you appears here the moment it is asked."
          />
        ) : (
          <Table caption="The approvals waiting for your decision">
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell>Request</TableHeaderCell>
                <TableHeaderCell className="w-40">Who</TableHeaderCell>
                <TableHeaderCell className="w-28">Run</TableHeaderCell>
                <TableHeaderCell className="w-36">Effect</TableHeaderCell>
                <TableHeaderCell className="w-28">Asked</TableHeaderCell>
                <TableHeaderCell className="w-28">Expires</TableHeaderCell>
                <TableHeaderCell className="w-72" align="right">
                  Actions
                </TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {queue.pending.map((a, i) => {
                const key = a.id || `row-${i}`;
                const id = a.id || "";
                const label = approvalLabel(a);
                const tool = approvalToolLine(a);
                const createdMs = approvalCreatedMs(a);
                const timeoutMs = approvalTimeoutMs(a);
                const overdue = approvalExpired(a, Date.now());
                const effect = a.effect_class || "";
                const expanded = open === key;
                const confidence = approvalConfidenceLabel(a);
                const ambiguity = approvalAmbiguityLabel(a);
                const axes = a.regret_axes ? Object.entries(a.regret_axes) : [];
                return (
                  <React.Fragment key={key}>
                    <TableRow>
                      <TableCell>
                        <div className="font-medium text-ink-primary">{label}</div>
                        {tool && (
                          <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                            tool: {tool}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="truncate" mono>
                        <span title={a.actor || ""}>{clip(a.actor || "—", 22)}</span>
                      </TableCell>
                      <TableCell>
                        {a.correlation_id ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openRun(a.correlation_id!)}
                            title={a.correlation_id}
                          >
                            Open
                          </Button>
                        ) : (
                          <span className="text-xs text-ink-muted">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {effect ? (
                          <Badge
                            tone={TONE_CLASS[approvalEffectTone(effect)]}
                            title="How reversible the daemon says this action is"
                          >
                            {effect}
                          </Badge>
                        ) : (
                          <span className="text-xs text-ink-muted">—</span>
                        )}
                      </TableCell>
                      <TableCell mono>
                        <span title={createdMs ? fmtDateTime(createdMs) : ""}>
                          {createdMs ? fmtAgo(createdMs) : "—"}
                        </span>
                      </TableCell>
                      <TableCell mono>
                        <span
                          title={
                            timeoutMs
                              ? `Auto-denies at ${fmtDateTime(timeoutMs)} — timeouts default to deny`
                              : ""
                          }
                          className={overdue ? "text-status-warn" : undefined}
                        >
                          {timeoutMs ? fmtDue(timeoutMs) : "—"}
                        </span>
                      </TableCell>
                      <TableCell align="right">
                        <div className="flex items-center justify-end gap-field-gap">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setOpen(expanded ? null : key)}
                            aria-expanded={expanded}
                            aria-label={`Details for ${label}`}
                          >
                            Details
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => id && void decide(id, "deny")}
                            disabled={!id || busy === id}
                            aria-label={`Deny ${label}`}
                          >
                            <X className="size-3.5" /> Deny
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => id && void decide(id, "grant")}
                            disabled={!id || busy === id}
                            aria-label={`Grant ${label}`}
                          >
                            <Check className="size-3.5" /> Grant
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>

                    {expanded && (
                      <TableRow>
                        <TableCell colSpan={7} className="bg-surface-sunken">
                          <div className="grid gap-block">
                            {a.rememberable && id && (
                              <div>
                                <h3 className="text-xs font-medium text-ink-primary">
                                  Stop asking about {a.capability}
                                </h3>
                                <p className="mt-0.5 text-sm text-ink-secondary">
                                  Both answers cover every {a.capability} action, not only this one.
                                  Undo “always” on the Policy page.
                                </p>
                                <div className="mt-1 flex flex-wrap gap-field-gap">
                                  {a.correlation_id && (
                                    <Button
                                      size="sm"
                                      onClick={() => void decide(id, "grant", "run")}
                                      disabled={busy === id}
                                    >
                                      Allow for this run
                                    </Button>
                                  )}
                                  <Button
                                    size="sm"
                                    onClick={() => void decide(id, "grant", "always")}
                                    disabled={busy === id}
                                  >
                                    Always allow {a.capability}
                                  </Button>
                                </div>
                              </div>
                            )}
                            {a.confirmation_prompt && (
                              <div>
                                <h3 className="text-xs font-medium text-ink-primary">
                                  The question to answer
                                </h3>
                                <p className="mt-0.5 text-sm text-ink-secondary">
                                  {a.confirmation_prompt}
                                </p>
                              </div>
                            )}

                            {(confidence || ambiguity || axes.length > 0) && (
                              <div className="flex flex-wrap items-center gap-field-gap">
                                {confidence && (
                                  <Badge tone="neutral" title="The agent's confidence in its own prediction">
                                    confidence {confidence}
                                  </Badge>
                                )}
                                {ambiguity && (
                                  <Badge tone="neutral" title="The interpreter's uncertainty about the request">
                                    ambiguity {ambiguity}
                                  </Badge>
                                )}
                                {axes.map(([axis, value]) => (
                                  <Badge key={axis} tone="neutral" title="Estimated cost of a wrong action on this axis">
                                    {axis} {value.toFixed(2)}
                                  </Badge>
                                ))}
                              </div>
                            )}

                            {a.canonical_intent && (
                              <div>
                                <h3 className="text-xs font-medium text-ink-primary">
                                  What the agent meant
                                </h3>
                                <p className="mt-0.5 text-sm text-ink-secondary">
                                  {a.canonical_intent}
                                </p>
                              </div>
                            )}

                            {a.harmful_interpretation && (
                              <div>
                                <h3 className="text-xs font-medium text-ink-primary">
                                  The costly reading
                                </h3>
                                <p className="mt-0.5 text-sm text-status-warn">
                                  {a.harmful_interpretation}
                                </p>
                              </div>
                            )}

                            {a.predicted_effects && a.predicted_effects.length > 0 && (
                              <div>
                                <h3 className="text-xs font-medium text-ink-primary">
                                  What it is expected to change
                                </h3>
                                <ul className="mt-0.5 grid gap-px text-sm text-ink-secondary">
                                  {a.predicted_effects.map((effectLine) => (
                                    <li key={effectLine} className="truncate" title={effectLine}>
                                      • {effectLine}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {a.affected_resources && a.affected_resources.length > 0 && (
                              <div>
                                <h3 className="text-xs font-medium text-ink-primary">
                                  What it touches
                                </h3>
                                <ul className="mt-0.5 grid gap-px font-mono text-[11px] text-ink-secondary">
                                  {a.affected_resources.map((resource) => (
                                    <li key={resource} className="truncate" title={resource}>
                                      {resource}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {a.rollback_notes && (
                              <div>
                                <h3 className="text-xs font-medium text-ink-primary">
                                  How it could be undone
                                </h3>
                                <p className="mt-0.5 text-sm text-ink-secondary">
                                  {a.rollback_notes}
                                </p>
                              </div>
                            )}

                            {a.input && (
                              <div>
                                <h3 className="text-xs font-medium text-ink-primary">
                                  The exact input
                                </h3>
                                <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-control border border-line-subtle bg-surface-inset p-inline font-mono text-[11px] text-ink-secondary">
                                  {prettyJSON(a.input)}
                                </pre>
                              </div>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      {/* ── What was already decided ───────────────────────────────────── */}
      <section className="grid gap-field-gap">
        <div className="flex flex-wrap items-center justify-between gap-field-gap">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Decisions on record
          </h2>
          <FilterChips
            items={HISTORY_FILTERS.map((f) => ({ ...f, count: counts[f.id] }))}
            value={filter}
            onChange={setFilter}
            ariaLabel="Filter the decisions by verdict"
          />
        </div>

        {historyError ? (
          <ErrorState
            title="The decision history could not be read"
            message={historyError}
            onRetry={reloadHistory}
          />
        ) : historyLoading && decisions.length === 0 ? (
          <LoadingState label="the decision history" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={History}
            title={
              filter === "all"
                ? "No decisions on record yet"
                : `No ${filter} decisions on record yet`
            }
            description="The policy engine only escalates when it is uncertain, so a quiet history is normal — not a sign the queue is broken."
          />
        ) : (
          <Table caption="The decisions already made">
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell className="w-32">Verdict</TableHeaderCell>
                <TableHeaderCell>Request</TableHeaderCell>
                <TableHeaderCell className="w-40">Who</TableHeaderCell>
                <TableHeaderCell className="w-32">Decided by</TableHeaderCell>
                <TableHeaderCell className="w-32">When</TableHeaderCell>
                <TableHeaderCell className="w-28" align="right">
                  Run
                </TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => {
                const label = approvalHistoryLabel(r);
                return (
                  <TableRow key={r.approval_id}>
                    <TableCell>
                      <Badge
                        tone={TONE_CLASS[approvalStatusTone(r.status)]}
                        title={
                          r.status === "timeout"
                            ? "Nobody answered before the deadline; the daemon auto-denied it"
                            : undefined
                        }
                      >
                        {r.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="truncate">
                      <span title={label}>{label}</span>
                    </TableCell>
                    <TableCell className="truncate" mono>
                      <span title={r.actor}>{clip(r.actor || "—", 22)}</span>
                    </TableCell>
                    <TableCell className="truncate text-xs text-ink-muted">
                      {r.resolved_by || "—"}
                    </TableCell>
                    <TableCell mono>{fmtWhen(r.ts_unix_ms)}</TableCell>
                    <TableCell align="right">
                      {r.correlation_id ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openRun(r.correlation_id)}
                          title={r.correlation_id}
                        >
                          Open
                        </Button>
                      ) : (
                        <span className="text-xs text-ink-muted">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {hasMore && (
          <div className="flex items-center justify-center">
            <Button variant="ghost" onClick={() => void loadMore()} disabled={loadingMore}>
              {loadingMore ? "Loading…" : "Load older decisions"}
            </Button>
          </div>
        )}
        {moreError && <p className="text-xs text-status-bad">{moreError}</p>}
      </section>
    </Page>
  );
}
