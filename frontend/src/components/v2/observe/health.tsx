// The Health page: the daemon's own checks, what needs someone first.
import * as React from "react";
import { CheckCircle2, HeartPulse, RefreshCw } from "lucide-react";
import { getJSON } from "@/app/api";
import type { HealthCheckResponseChecksItem } from "@/app/api/types.generated";
import { cn } from "@/app/utils";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Button } from "@/components/ui/v2/button";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { healthLabel, healthLink, sortHealth } from "@/lib/health";

export function HealthV2() {
  const [checks, setChecks] = React.useState<HealthCheckResponseChecksItem[] | null>(null);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(() => {
    setLoading(true);
    getJSON("/api/health")
      .then((r) => {
        setChecks(r.checks ?? []);
        setError("");
      })
      .catch((e: unknown) => {
        setChecks(null);
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => setLoading(false));
  }, []);
  React.useEffect(load, [load]);

  const { problems, passed } = sortHealth(checks ?? []);
  return (
    <Page
      icon={HeartPulse}
      title="Health"
      description="the daemon's own checks, the same as agt doctor"
      actions={
        <Button size="icon" onClick={load} disabled={loading} title="Check again" aria-label="Check again">
          <RefreshCw className={cn("size-4", loading && "animate-spin")} />
        </Button>
      }
    >
      {error ? (
        <ErrorState title="The checks could not be made" message={error} onRetry={load} />
      ) : checks === null ? (
        <LoadingState label="checks" />
      ) : (
        <>
          {problems.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="All is well" description={`${passed.length} checks passed.`} />
          ) : (
            <ul className="flex flex-col gap-field-gap" aria-label="Needs attention">
              {problems.map((c) => (
                <CheckRow key={c.name} check={c} />
              ))}
            </ul>
          )}
          <Disclosure summary={`Passed (${passed.length})`}>
            <ul className="flex flex-col gap-1" aria-label="Passed">
              {passed.map((c) => (
                <li key={c.name} className="flex flex-wrap gap-field-gap text-xs">
                  <span className="w-36 shrink-0 font-medium text-ink-primary">{healthLabel(c.name)}</span>
                  <span className="min-w-0 flex-1 break-words text-ink-secondary">{c.detail}</span>
                </li>
              ))}
            </ul>
          </Disclosure>
        </>
      )}
    </Page>
  );
}

function CheckRow({ check: c }: { check: HealthCheckResponseChecksItem }) {
  const link = healthLink(c.name);
  const bad = c.status === "FAIL";
  return (
    <li className="flex items-start gap-row-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
      <span
        className={cn("mt-1.5 size-2 shrink-0 rounded-full", bad ? "bg-status-bad" : "bg-status-warn")}
        role="img"
        aria-label={bad ? "failed" : "warning"}
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-primary">{healthLabel(c.name)}</p>
        <p className="mt-0.5 break-words text-xs text-ink-secondary">{c.detail}</p>
        {c.hint && <p className="mt-0.5 break-words text-xs text-ink-muted">{c.hint}</p>}
      </div>
      {link && (
        <a
          href={link.href}
          className="shrink-0 rounded-control text-xs font-medium text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          {link.label}
        </a>
      )}
    </li>
  );
}
