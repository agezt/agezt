// The Health page: the daemon's own checks, what needs someone first.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON } from "@/app/api";
import type { HealthCheckResponseChecksItem } from "@/app/api/types.generated";
import { cn, fmtClock } from "@/app/utils";
import { Badge, Button, ButtonLink } from "@/components/ui/v2/button";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { healthLabel, healthLink, sortHealth } from "@/lib/health";
import { sentence } from "./words";

export function HealthV2() {
  const [checks, setChecks] = React.useState<HealthCheckResponseChecksItem[] | null>(null);
  const [checkedAt, setCheckedAt] = React.useState(0);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(() => {
    setLoading(true);
    getJSON("/api/health")
      .then((r) => {
        setChecks(r.checks ?? []);
        setCheckedAt(Date.now());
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
      title="Health"
      description={checks ? `Checked at ${fmtClock(checkedAt)}.` : undefined}
      className="gap-section"
      actions={
        <Button onClick={load} disabled={loading}>
          <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          Check again
        </Button>
      }
    >
      {error ? (
        <ErrorState title="The checks could not be made" message={error} onRetry={load} />
      ) : checks === null ? (
        <LoadingState label="checks" />
      ) : checks.length === 0 ? (
        <EmptyState title="Nothing was checked" description="The daemon answered without any checks, so this says nothing about how it is doing." />
      ) : (
        <>
          {problems.length > 0 && (
            <Section title="Needs attention">
              <ul className="divide-y divide-line-subtle" aria-label="Needs attention">
                {problems.map((c) => (
                  <Problem key={c.name} check={c} />
                ))}
              </ul>
            </Section>
          )}
          {passed.length > 0 && (
            <Section title={problems.length === 0 ? "All is well" : "Fine"} aside={`${passed.length} of ${checks.length} checks`}>
              <ul className="grid gap-x-section sm:grid-cols-2" aria-label="Fine">
                {passed.map((c) => (
                  <li key={c.name} className="min-w-0 border-b border-line-subtle py-row-gap">
                    <p className="text-sm font-medium text-ink-primary">{healthLabel(c.name)}</p>
                    <p className="break-words text-sm text-ink-muted">{sentence(c.detail)}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </Page>
  );
}

function Problem({ check: c }: { check: HealthCheckResponseChecksItem }) {
  const link = healthLink(c.name);
  const failed = c.status === "FAIL";
  return (
    <li className="flex flex-wrap items-start justify-between gap-inline py-inline">
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex flex-wrap items-center gap-field-gap text-base font-medium text-ink-primary">
          {healthLabel(c.name)}
          <Badge tone={failed ? "bad" : "warn"}>{failed ? "Broken" : "Worth a look"}</Badge>
        </p>
        <p className="mt-0.5 break-words text-sm text-ink-primary">{sentence(c.detail)}</p>
        {c.hint && <p className="mt-0.5 break-words text-sm text-ink-muted">{sentence(c.hint)}</p>}
      </div>
      {link && (
        <ButtonLink href={link.href} variant="secondary" size="sm">
          {link.label}
        </ButtonLink>
      )}
    </li>
  );
}
