// V2 Approvals bell — the header's pending-approval indicator, on a Radix
// Popover.
//
// WHY THIS EXISTS
//
// The bell is the only approvals surface visible from EVERY view: a request
// gated by the ask-policy could otherwise sit unseen on the Approvals tab. It
// was a hand-positioned panel (`absolute right-0 z-50 mt-2 w-80`) with its own
// outside-click listener, no `aria-haspopup`, no `aria-expanded`, no Escape and
// no focus restore — one of the console's 32 hand-positioned dropdowns.
//
// It is ALSO a widget BOTH shells render (`components/AppNav.tsx` and
// `components/v2/shell.tsx`), so it is written ONCE here and both shells import
// it: a second bell would be a second implementation of the decision rules.
//
// THE QUEUE IS ONE READER
//
// The pending rows come from `useApprovalsQueue` (lib/approvals.ts) — the same
// reader the full page uses, so the bell's count and the page's count cannot
// disagree about what is waiting.
//
// TWO THINGS THE LEGACY BELL DID NOT DO
//
//   1. It swallowed every failure. A decision that failed left the row in place
//      and said nothing, and a queue that could not be read looked exactly like
//      an empty one. Both are printed inside the panel now.
//   2. An EMPTY bell navigated to the Approvals page instead of opening. The
//      trigger now always opens the panel, which answers the question the
//      operator actually asked — "is anything waiting on me?" — without
//      leaving the page they were reading.
import * as React from "react";
import { ArrowRight, Check, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { postAction } from "@/app/api";
import { cn } from "@/app/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/v2/controls";
import { Button } from "@/components/ui/v2/button";
import {
  approvalCountLabel,
  approvalLabel,
  approvalToolLine,
  useApprovalsQueue,
  type ApprovalDecision,
} from "@/lib/approvals";

/** The Approvals view's own address — the bell is a shortcut to it. */
const APPROVALS_HASH = "approvals";

export function ApprovalsBellV2() {
  const { pending, error, reload } = useApprovalsQueue();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);

  const n = pending.length;
  const has = n > 0;

  async function decide(id: string, decision: ApprovalDecision) {
    setBusy(id);
    setFailed(null);
    try {
      await postAction("/api/decide", { id, decision });
    } catch (e) {
      // The row stays: a decision that did not land is not a decision. The
      // re-read below reconciles whatever the daemon actually holds.
      setFailed((e as Error).message);
    } finally {
      setBusy(null);
      void reload();
    }
  }

  function openApprovals() {
    setOpen(false);
    location.hash = APPROVALS_HASH;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={has ? `${n} awaiting approval` : "Approvals"}
          // The name says what the bell IS, not only what it is called: the nav
          // already has a row called "Approvals", and a trigger that shares its
          // name announces the same thing twice.
          aria-label={
            has
              ? `${n} request${n === 1 ? "" : "s"} awaiting approval`
              : "Approvals — nothing is waiting"
          }
          className={cn(
            "relative inline-flex size-8 items-center justify-center rounded-control border transition-colors",
            "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
            has
              ? "border-line-default text-ink-primary hover:border-accent"
              : "border-line-default text-ink-muted hover:text-ink-primary",
          )}
        >
          {has ? (
            <ShieldAlert className="size-4 animate-pulse text-status-warn" />
          ) : (
            <ShieldCheck className="size-4" />
          )}
          {has && (
            <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-status-warn px-1 text-xs font-semibold tabular-nums text-ink-inverted">
              {approvalCountLabel(n)}
            </span>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80 p-2">
        <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-normal text-ink-muted">
          <span>{has ? `${n} awaiting approval` : "Approvals"}</span>
          <button
            type="button"
            onClick={openApprovals}
            className="inline-flex items-center gap-0.5 text-accent hover:underline"
          >
            Open <ArrowRight className="size-3" />
          </button>
        </div>

        {error && (
          <p className="px-1 pb-1.5 text-xs text-status-warn">
            The queue could not be read: {error}
          </p>
        )}
        {failed && (
          <p role="alert" className="px-1 pb-1.5 text-xs text-status-bad">
            {failed}
          </p>
        )}

        {has ? (
          <ul className="max-h-80 space-y-1 overflow-auto">
            {pending.map((a, i) => {
              const tool = approvalToolLine(a);
              const label = approvalLabel(a);
              return (
                <li
                  key={a.id || i}
                  className="rounded-control border border-line-default bg-surface-sunken p-2"
                >
                  <div className="text-xs text-ink-primary">{label}</div>
                  {tool && (
                    <div className="mt-0.5 font-mono text-[11px] text-ink-muted">tool: {tool}</div>
                  )}
                  {a.id && (
                    <div className="mt-1.5 flex gap-1.5">
                      <Button
                        size="sm"
                        variant="primary"
                        className="flex-1"
                        onClick={() => void decide(a.id!, "grant")}
                        disabled={busy === a.id}
                        aria-label={`Approve ${label}`}
                      >
                        <Check className="size-3" /> Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        className="flex-1"
                        onClick={() => void decide(a.id!, "deny")}
                        disabled={busy === a.id}
                        aria-label={`Deny ${label}`}
                      >
                        <X className="size-3" /> Deny
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-1 py-2 text-xs text-ink-muted">
            Nothing is waiting on you. The policy engine is auto-deciding.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
