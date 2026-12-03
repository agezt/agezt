// Approvals.tsx — full-page human-in-the-loop queue. Day 25 brought this back
// after Day 23 deleted @/views/Approvals. The page is the long-form version of
// the header bell (M913) — same /api/approvals endpoint, same decide action,
// but with filters and history rather than just a counter + dropdown.
//
// THE RULES MOVED (V2-3d-1). The label, the tool line, the history label, the
// status filter and the queue reader itself now live in `lib/approvals.ts`,
// and this page reads them from there — the same copy the V2 table and the V2
// bell read. This page keeps its own card layout until V2-4 retires the legacy
// console; what it no longer owns is a second implementation of the rules.

import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Check, History, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { useEvents } from "@/app/events";
import { useUI } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/app/utils";
import {
  APPROVALS_POLL_MS,
  approvalEventMatches,
  approvalHistoryLabel,
  approvalHistoryRows,
  approvalLabel,
  approvalToolLine,
  useApprovalsQueue,
  type ApprovalDecision,
  type ApprovalHistoryRow,
} from "@/lib/approvals";

// The history buckets this page offers. `pending` is not a history bucket — it
// is the live queue above, and the chip says so.
type Filter = "pending" | "granted" | "denied";

export default function Approvals() {
  const { subscribe } = useEvents();
  const ui = useUI();
  // The pending queue is read by the SHARED reader: the bell and this page
  // cannot disagree about what is waiting.
  const queue = useApprovalsQueue();
  const [history, setHistory] = useState<ApprovalHistoryRow[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("pending");
  const [busy, setBusy] = useState<string | null>(null);

  const reloadHistory = useCallback(async () => {
    try {
      const log = await getJSON("/api/approvals_log");
      setHistory(log.approvals || []);
      setHistoryError(null);
    } catch (e) {
      setHistoryError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void reloadHistory();
    const id = setInterval(() => void reloadHistory(), APPROVALS_POLL_MS);
    return () => clearInterval(id);
  }, [reloadHistory]);

  useEffect(
    () =>
      subscribe((e) => {
        if (approvalEventMatches(e)) void reloadHistory();
      }),
    [subscribe, reloadHistory],
  );

  async function decide(id: string, decision: ApprovalDecision) {
    setBusy(id);
    try {
      await postAction("/api/decide", { id, decision });
      ui.toast(decision === "grant" ? "Granted" : "Denied", "success");
      await Promise.all([queue.reload(), reloadHistory()]);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const pending = queue.pending;
  const error = queue.error || historyError;
  const historyFiltered = filter === "pending" ? [] : approvalHistoryRows(history, filter);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4">
      <header className="flex flex-wrap items-baseline gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <ShieldAlert className="size-5 text-accent" />
          Approvals
        </h2>
        <p className="text-xs text-muted">
          human-in-the-loop queue — capabilities the policy refuses to auto-decide
        </p>
        <div className="ml-auto">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void queue.reload();
              void reloadHistory();
            }}
          >
            Reload
          </Button>
        </div>
      </header>

      {error && (
        <p className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad">{error}</p>
      )}

      <section className="glass rounded-2xl p-4">
        <h3 className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-muted">
          <span>Pending</span>
          <Badge variant={pending.length > 0 ? "warn" : "default"}>{pending.length}</Badge>
        </h3>
        {pending.length === 0 ? (
          // An unread queue is not an empty queue. When the fetch failed,
          // `pending` is still [] — and saying "no agent is waiting on your
          // eyes, the policy engine is auto-deciding" then is the most
          // reassuring sentence on the screen and the least true one. This is
          // the queue where a click grants or denies a real action, so a silent
          // fetch failure must not read as an all-clear.
          error ? (
            <p className="mt-2 text-sm text-muted">The queue could not be read. The count above is not a real zero.</p>
          ) : (
            <p className="mt-2 text-sm text-muted">No agent is waiting on your eyes. The policy engine is auto-deciding.</p>
          )
        ) : (
          <ul className="mt-3 space-y-2">
            {pending.map((a) => {
              const tool = approvalToolLine(a);
              return (
                <li key={a.id} className="flex items-start gap-3 rounded-md border border-warn/30 bg-warn/5 px-3 py-2">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warn" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-foreground/90">{approvalLabel(a)}</div>
                    {tool && (
                      <div className="mt-0.5 text-[11px] text-muted">tool: <span className="font-mono">{tool}</span></div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => a.id && decide(a.id, "deny")}
                      disabled={!a.id || busy === a.id}
                      aria-label="Deny"
                    >
                      <X className="size-3.5" /> Deny
                    </Button>
                    <Button
                      size="sm"
                      variant="accent"
                      onClick={() => a.id && decide(a.id, "grant")}
                      disabled={!a.id || busy === a.id}
                      aria-label="Grant"
                    >
                      <Check className="size-3.5" /> Grant
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="glass rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
            <History className="size-3.5" />
            History
          </h3>
          <div className="inline-flex rounded-md border border-border bg-card p-0.5" role="group" aria-label="Filter">
            {(["pending", "granted", "denied"] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "h-7 rounded px-2 text-[11px] font-medium transition-colors",
                  filter === f ? "bg-accent/15 text-accent" : "text-muted hover:text-foreground",
                )}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {filter === "pending" ? (
          <p className="mt-3 text-sm text-muted">Switch to <em>granted</em> or <em>denied</em> to see past decisions. Pending is the live queue above.</p>
        ) : historyFiltered.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No {filter} decisions on record yet.</p>
        ) : (
          <ul className="mt-3 space-y-1.5">
            {historyFiltered.map((h) => (
              <li key={h.approval_id} className="flex items-center gap-2 rounded-md border border-border/40 bg-card/30 px-3 py-1.5 text-sm">
                {h.status === "granted" ? (
                  <ShieldCheck className="size-3.5 shrink-0 text-good" />
                ) : (
                  <X className="size-3.5 shrink-0 text-bad" />
                )}
                <span className="min-w-0 flex-1 truncate text-foreground/90">
                  {approvalHistoryLabel(h)}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted">{h.status}</span>
                <ArrowRight className="size-3 text-muted" />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
