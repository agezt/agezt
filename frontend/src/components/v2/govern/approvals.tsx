// Approvals: what an agent may only do with a person's yes, and what was decided before.
//
// A yes may only be given where the person sees what it allows. So a request is open:
// its input, its effects, whether it can be undone and every warning stand before the
// buttons, none of it behind a fold.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { postAction } from "@/app/api";
import { useCursorPager } from "@/app/cursor-pager";
import { useEvents } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import { cn, prettyJSON } from "@/app/utils";
import { Face } from "@/components/Face";
import { useUI } from "@/components/feedback";
import { Badge, Button, ButtonLink } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { useAgents, useNow, type Agents } from "@/components/v2/observe/people";
import { distance, moment, sentence } from "@/components/v2/observe/words";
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
  approvalTimeoutMs,
  decideBody,
  useApprovalsQueue,
  type ApprovalDecision,
  type ApprovalHistoryFilter,
  type ApprovalHistoryRow,
  type ApprovalRemember,
  type PendingApproval,
} from "@/lib/approvals";
import { RUN_HASH_PREFIX } from "@/lib/runnav";

const HISTORY_PAGE = 50;

const HISTORY_FILTERS: { id: ApprovalHistoryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "granted", label: "Approved" },
  { id: "denied", label: "Denied" },
  { id: "timeout", label: "No answer" },
];

const NO_RECORDS: Record<ApprovalHistoryFilter, string> = {
  all: "Nothing was decided yet",
  granted: "Nothing was approved yet",
  denied: "Nothing was denied yet",
  timeout: "Every request got an answer",
};

/** Whether the daemon says the action can be taken back. A class it does not send, or one
 *  this does not know, is not a safe one. */
function undoWords(effect?: string): string {
  switch (effect) {
    case "irreversible":
      return "No, this cannot be undone.";
    case "compensable":
      return "Not directly. The damage can be repaired afterwards.";
    case "reversible":
      return "Yes.";
    case "read_only":
      return "There is nothing to undo: it only reads.";
    default:
      return "Not known.";
  }
}

const runHref = (id: string) => `#${RUN_HASH_PREFIX}${encodeURIComponent(id)}`;

export function ApprovalsV2() {
  const ui = useUI();
  const { subscribe } = useEvents();
  const queue = useApprovalsQueue();
  const agents = useAgents();
  const now = useNow(10_000);
  const {
    paged: decisions,
    error: historyError,
    loading: historyLoading,
    loadMore,
    loadingMore,
    moreError,
    hasMore,
    reload: reloadHistory,
  } = useCursorPager<ApprovalHistoryRow>("/api/approvals_log", "approvals", "approval_id", HISTORY_PAGE);

  const [filter, setFilter] = React.useState<ApprovalHistoryFilter>("all");
  const [busy, setBusy] = React.useState<string | null>(null);

  // Before the first answer the queue is unknown, not empty.
  const asked = React.useRef(false);
  const [read, setRead] = React.useState(false);
  React.useEffect(() => {
    if (queue.loading) asked.current = true;
    else if (asked.current) setRead(true);
  }, [queue.loading]);

  // A decision made anywhere (here, in a terminal, on a channel, or by the deadline)
  // changes the history too, not only the queue.
  React.useEffect(
    () =>
      subscribe((e) => {
        if (approvalEventMatches(e)) reloadHistory();
      }),
    [subscribe, reloadHistory],
  );

  useCaughtUp(reloadHistory);

  const counts = React.useMemo(() => approvalHistoryCounts(decisions), [decisions]);
  const rows = React.useMemo(() => approvalHistoryRows(decisions, filter), [decisions, filter]);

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
          ? "Approved, and allowed from now on"
          : remember === "run"
            ? "Approved for the rest of this run"
            : decision === "grant"
              ? "Approved"
              : "Denied",
        "success",
      );
      reloadAll();
    } catch (e) {
      // The request still waits, so its buttons come back.
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const waiting = queue.pending.length;
  const unread = queue.error !== null && waiting === 0;

  return (
    <Page
      title="Approvals"
      description="What your agents may only do with your yes."
      className="gap-section"
      actions={
        <Button size="icon" variant="ghost" onClick={reloadAll} disabled={queue.loading} aria-label="Refresh" title="Refresh">
          <RefreshCw className={cn(queue.loading && "animate-spin")} />
        </Button>
      }
    >
      <Section
        title="Waiting for you"
        aside={(waiting > 0 || unread) && <span className="tabular-nums">{sentence(approvalQueueCountLabel(queue.pending, queue.error))}</span>}
      >
        {unread ? (
          <ErrorState
            title="The requests could not be read"
            message={`${queue.error}. Something may be waiting.`}
            onRetry={() => void queue.reload()}
          />
        ) : waiting > 0 ? (
          <>
            {queue.error && (
              <p role="alert" className="text-sm text-status-bad">
                The requests could not be read again ({queue.error}). This is what waited the last time.
              </p>
            )}
            <ul className="flex flex-col gap-block">
              {queue.pending.map((a, i) => (
                <Request key={a.id || i} ask={a} agents={agents} now={now} busy={busy === a.id} onDecide={decide} />
              ))}
            </ul>
          </>
        ) : !read ? (
          <LoadingState label="what waits for you" className="min-h-24" />
        ) : (
          <EmptyState
            title="Nothing waits for you"
            description="When an agent wants to do something the policy does not let it decide alone, the request appears here."
            action={
              <ButtonLink href="#policy" variant="secondary">
                Choose what needs a yes
              </ButtonLink>
            }
          />
        )}
      </Section>

      <Section title="Already decided">
        <FilterChips
          items={HISTORY_FILTERS.map((f) => ({ ...f, count: counts[f.id] }))}
          value={filter}
          onChange={setFilter}
          ariaLabel="Filter the decisions by answer"
        />
        {historyError ? (
          <ErrorState title="The earlier decisions could not be read" message={historyError} onRetry={reloadHistory} />
        ) : historyLoading && decisions.length === 0 ? (
          <LoadingState label="earlier decisions" className="min-h-24" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-ink-muted">{NO_RECORDS[filter]}.</p>
        ) : (
          <ul aria-label="Earlier decisions" className="divide-y divide-line-subtle">
            {rows.map((r) => (
              <Decided key={r.approval_id} row={r} agents={agents} now={now} />
            ))}
          </ul>
        )}
        {hasMore && (
          <Button className="self-start" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? "Loading…" : "Load older decisions"}
          </Button>
        )}
        {moreError && <p className="text-sm text-status-bad">{moreError}</p>}
      </Section>
    </Page>
  );
}

/** One question of the request, and its answer. */
function Fact({ term, className, children }: { term: string; className?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-ask-ink">{term}</dt>
      <dd className={cn("mt-0.5 break-words text-sm text-ink-primary", className)}>{children}</dd>
    </div>
  );
}

function Lines({ items }: { items: string[] }) {
  return (
    <ul className="grid gap-0.5">
      {items.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  );
}

function Request({
  ask: a,
  agents,
  now,
  busy,
  onDecide,
}: {
  ask: PendingApproval;
  agents: Agents;
  now: number;
  busy: boolean;
  onDecide: (id: string, decision: ApprovalDecision, remember?: ApprovalRemember) => Promise<void>;
}) {
  const label = approvalLabel(a);
  const what = a.capability || a.tool_name || "something";
  const confidence = approvalConfidenceLabel(a);
  const ambiguity = approvalAmbiguityLabel(a);
  const axes = Object.entries(a.regret_axes ?? {});
  const createdMs = approvalCreatedMs(a);
  const deadline = approvalTimeoutMs(a);
  const headingId = React.useId();

  return (
    <li aria-labelledby={headingId} className="rounded-2xl bg-ask-surface p-block sm:p-gutter">
      <div className="flex items-start gap-inline">
        <Face slug={agents.face(a.actor)} mood="asking" size={44} />
        <div className="min-w-0 flex-1">
          <h3 id={headingId} className="break-words font-display text-lg font-semibold text-ink-primary">
            {a.actor ? agents.name(a.actor) : "An agent"} asks for {what}
          </h3>
          <p className="text-sm text-ask-ink">
            {createdMs ? `Asked ${distance(createdMs, now)}. ` : ""}
            {a.correlation_id && (
              <a href={runHref(a.correlation_id)} className="font-medium underline underline-offset-2">
                Open the run
              </a>
            )}
          </p>
        </div>
      </div>

      {a.reason && <p className="mt-inline break-words text-base text-ink-primary">{sentence(a.reason)}</p>}

      <div className="mt-inline">
        <h4 className="text-xs font-medium text-ask-ink">
          What will run{a.tool_name ? <>, with the tool <code className="font-mono">{a.tool_name}</code></> : ""}
        </h4>
        {a.input ? (
          <pre className="mt-1 whitespace-pre-wrap break-all rounded-control bg-surface-raised p-inline font-mono text-sm text-ink-primary">
            {prettyJSON(a.input)}
          </pre>
        ) : (
          <p className="mt-0.5 text-sm text-ink-primary">The agent sent no input with this request.</p>
        )}
      </div>

      <dl className="mt-block grid gap-x-block gap-y-inline sm:grid-cols-2">
        <Fact
          term="Can it be undone?"
          className={approvalEffectTone(a.effect_class) === "bad" ? "font-semibold text-status-bad" : undefined}
        >
          {undoWords(a.effect_class)}
        </Fact>
        {a.rollback_notes && <Fact term="How to undo it">{a.rollback_notes}</Fact>}
        {!!a.predicted_effects?.length && (
          <Fact term="What it will change">
            <Lines items={a.predicted_effects} />
          </Fact>
        )}
        {!!a.affected_resources?.length && (
          <Fact term="What it touches" className="break-all font-mono text-xs">
            <Lines items={a.affected_resources} />
          </Fact>
        )}
        {a.canonical_intent && <Fact term="What the agent understood">{a.canonical_intent}</Fact>}
        {a.harmful_interpretation && (
          <Fact term="What could go wrong" className="font-medium text-status-bad">
            {a.harmful_interpretation}
          </Fact>
        )}
        {confidence && <Fact term="How sure the agent is">{confidence}</Fact>}
        {ambiguity && <Fact term="How unclear the request was">{ambiguity}</Fact>}
        {axes.length > 0 && (
          <Fact term="Cost of a mistake, from 0 to 1">{axes.map(([axis, v]) => `${sentence(axis)} ${v.toFixed(2)}`).join(", ")}</Fact>
        )}
      </dl>

      {a.confirmation_prompt && (
        <p className="mt-block break-words text-base font-semibold text-ink-primary">{a.confirmation_prompt}</p>
      )}

      {a.id && (
        <div className="mt-block flex flex-wrap items-center gap-field-gap">
          <Button variant="primary" onClick={() => void onDecide(a.id!, "grant")} disabled={busy} aria-label={`Approve ${label}`}>
            Approve
          </Button>
          <Button onClick={() => void onDecide(a.id!, "deny")} disabled={busy} aria-label={`Deny ${label}`}>
            Deny
          </Button>
          {deadline && (
            <p className="text-sm text-ask-ink sm:pl-field-gap">
              {approvalExpired(a, now)
                ? "The time to answer is over."
                : `Denied by itself ${distance(deadline, now)} if nobody answers.`}
            </p>
          )}
        </div>
      )}

      {a.rememberable && a.id && (
        <div className="mt-block border-t border-ask-ink/20 pt-inline">
          <p className="text-sm text-ink-primary">
            Or approve every use of {a.capability}, not only this one. You can take “always” back on the{" "}
            <a href="#policy" className="font-medium underline underline-offset-2">
              Policy page
            </a>
            .
          </p>
          <div className="mt-field-gap flex flex-wrap gap-field-gap">
            {a.correlation_id && (
              <Button size="sm" onClick={() => void onDecide(a.id!, "grant", "run")} disabled={busy}>
                Allow for this run
              </Button>
            )}
            <Button size="sm" onClick={() => void onDecide(a.id!, "grant", "always")} disabled={busy}>
              Always allow {a.capability}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function Decided({ row: r, agents, now }: { row: ApprovalHistoryRow; agents: Agents; now: number }) {
  const label = r.reason ? sentence(r.reason) : approvalHistoryLabel(r);
  const by = r.resolved_by ? ` by ${r.resolved_by}` : "";
  const verdict =
    r.status === "granted"
      ? `Approved${by}`
      : r.status === "denied"
        ? `Denied${by}`
        : r.status === "timeout"
          ? "Denied by itself, nobody answered in time"
          : "How it ended was not recorded";
  return (
    <li className="flex items-start gap-inline py-inline">
      <Face slug={agents.face(r.actor)} size={32} />
      <div className="min-w-0 flex-1">
        {r.correlation_id ? (
          <a href={runHref(r.correlation_id)} title="Open the run" className="line-clamp-2 break-words text-sm font-medium text-ink-primary hover:underline">
            {label}
          </a>
        ) : (
          <p className="line-clamp-2 break-words text-sm font-medium text-ink-primary">{label}</p>
        )}
        {r.capability && r.capability !== label && <p className="break-words text-sm text-ink-muted">Asked for {r.capability}</p>}
        <p className="text-xs text-ink-muted">
          {r.actor ? `${agents.name(r.actor)}, ` : ""}
          {moment(r.ts_unix_ms, now)}. {verdict}.
        </p>
      </div>
      {r.status !== "granted" && (
        <Badge tone={r.status === "denied" ? "bad" : r.status === "timeout" ? "warn" : "neutral"}>
          {r.status === "denied" ? "Denied" : r.status === "timeout" ? "No answer" : "Unknown"}
        </Badge>
      )}
    </li>
  );
}
