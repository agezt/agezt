// The approvals bell: what waits for a yes, reachable from every page.
//
// It reads the same queue as the Approvals page, so the two never disagree. A yes may
// only be given here when the whole request fits on the card (`approvableAtAGlance`);
// anything else is judged on the page.
import * as React from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { postAction } from "@/app/api";
import { cn } from "@/app/utils";
import { Face } from "@/components/Face";
import { Button, ButtonLink } from "@/components/ui/v2/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/v2/controls";
import {
  APPROVAL_GLANCE,
  approvableAtAGlance,
  approvalCountLabel,
  approvalLabel,
  approvalToolLine,
  useApprovalsQueue,
  type ApprovalDecision,
} from "@/lib/approvals";

export function ApprovalsBellV2() {
  const { pending, error, reload } = useApprovalsQueue();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);

  const n = pending.length;
  const has = n > 0;
  const close = () => setOpen(false);

  async function decide(id: string, decision: ApprovalDecision) {
    setBusy(id);
    setFailed(null);
    try {
      await postAction("/api/decide", { id, decision });
    } catch (e) {
      setFailed((e as Error).message);
    } finally {
      setBusy(null);
      // Whatever happened, the list shows what the daemon holds now.
      void reload();
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={has ? `${n} waiting for your yes` : "Approvals"}
          // Not only "Approvals": the navigation has a tab of that name.
          aria-label={has ? `Approvals, ${n} waiting for you` : error ? "Approvals, could not be read" : "Approvals, nothing is waiting"}
          className={cn(
            "relative inline-flex size-9 items-center justify-center rounded-control transition-colors hover:bg-surface-inset",
            "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
            has ? "text-ink-primary" : "text-ink-muted hover:text-ink-primary",
          )}
        >
          {has ? <ShieldAlert className="size-[1.125rem]" /> : <ShieldCheck className="size-[1.125rem]" />}
          {has && (
            <span className="absolute right-0 top-0 inline-flex min-w-4 items-center justify-center rounded-full bg-signal px-1 text-xs font-semibold tabular-nums text-signal-ink">
              {approvalCountLabel(n)}
            </span>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" aria-label="Approvals" className="w-96 max-w-[calc(100vw-1.5rem)] p-inline">
        <div className="flex items-center justify-between gap-inline">
          <h2 className="text-base font-semibold text-ink-primary">{has ? "Needs you" : "Approvals"}</h2>
          <a href="#approvals" onClick={close} className="text-sm font-medium text-accent hover:underline">
            Open the page
          </a>
        </div>

        {error && <p className="mt-field-gap text-sm text-status-bad">The requests could not be read: {error}</p>}
        {failed && (
          <p role="alert" className="mt-field-gap text-sm text-status-bad">
            {failed}
          </p>
        )}

        {has ? (
          <ul className="mt-field-gap max-h-[60vh] divide-y divide-line-subtle overflow-auto">
            {pending.map((a, i) => {
              const label = approvalLabel(a);
              const tool = approvalToolLine(a);
              return (
                <li key={a.id || i} className="flex items-start gap-inline py-inline">
                  <Face slug="agezt" mood="asking" size={32} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-ink-primary">{label}</p>
                    {a.input && (
                      <pre className="mt-1 whitespace-pre-wrap break-all rounded-md bg-surface-sunken px-2.5 py-2 font-mono text-xs text-ink-primary">
                        {a.input.length > APPROVAL_GLANCE ? `${a.input.slice(0, APPROVAL_GLANCE)}…` : a.input}
                      </pre>
                    )}
                    {(a.actor || tool) && (
                      <p className="mt-1 break-words text-xs text-ink-muted">
                        {[a.actor && `Asked by ${a.actor}`, tool && `${a.actor ? "with" : "With"} the tool ${tool}`].filter(Boolean).join(" ")}
                      </p>
                    )}
                    {a.id && (
                      <div className="mt-field-gap flex gap-field-gap">
                        {approvableAtAGlance(a) ? (
                          <Button size="sm" variant="primary" disabled={busy === a.id} onClick={() => void decide(a.id!, "grant")} aria-label={`Approve ${label}`}>
                            Approve
                          </Button>
                        ) : (
                          <ButtonLink size="sm" variant="primary" href="#approvals" onClick={close} aria-label={`Review ${label}`}>
                            Review
                          </ButtonLink>
                        )}
                        <Button size="sm" disabled={busy === a.id} onClick={() => void decide(a.id!, "deny")} aria-label={`Deny ${label}`}>
                          Deny
                        </Button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          !error && <p className="mt-field-gap text-sm text-ink-muted">Nothing waits for you.</p>
        )}
      </PopoverContent>
    </Popover>
  );
}
