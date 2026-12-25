// The Alerts page: what went wrong in the last week, and where to act on it.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import type { AlertFeed } from "@/app/alerts";
import { cn } from "@/app/utils";
import { Button, ButtonLink } from "@/components/ui/v2/button";
import { EmptyState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { alertLink, type AlertGroup } from "@/lib/alertfeed";
import { useNow } from "./people";
import { moment, plural, sentence } from "./words";

export function AlertsV2({ feed }: { feed: AlertFeed }) {
  const { groups, markSeen } = feed;
  const now = useNow();
  // What was new when the page opened stays under "New" while it is read.
  const [seenAtOpen] = React.useState(feed.seenMs);
  React.useEffect(markSeen, [markSeen]);

  const fresh = groups.filter((g) => (g.tsMs ?? 0) > seenAtOpen);
  const known = groups.filter((g) => (g.tsMs ?? 0) <= seenAtOpen);

  return (
    <Page
      title="Alerts"
      description="What went wrong in the last 7 days."
      className="gap-section"
      actions={
        <Button size="icon" variant="ghost" onClick={feed.reload} title="Refresh" aria-label="Refresh">
          <RefreshCw className={cn(feed.loading && "animate-spin")} />
        </Button>
      }
    >
      {feed.error && (
        <p role="alert" className="rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
          The alerts of the last days could not be read ({feed.error}). Only those since this page was opened are listed.
        </p>
      )}
      {groups.length === 0 ? (
        feed.loading ? (
          <LoadingState label="alerts" />
        ) : feed.error ? null : (
          <EmptyState
            title="No alerts"
            description="Nothing went wrong in the last 7 days. Failed runs, a used-up budget and connections that stop working are listed here."
            action={
              <ButtonLink href="#health" variant="secondary">
                Check the health of everything
              </ButtonLink>
            }
          />
        )
      ) : (
        <>
          {fresh.length > 0 && (
            <Section title="New">
              <AlertList alerts={fresh} now={now} />
            </Section>
          )}
          {known.length > 0 && (
            <Section title="Seen before">
              <AlertList alerts={known} now={now} />
            </Section>
          )}
        </>
      )}
      {feed.more && (
        <p className="text-sm text-ink-muted">
          There were more than these. The{" "}
          <a href="#runs" className="font-medium text-accent hover:underline">
            runs
          </a>{" "}
          hold the rest.
        </p>
      )}
    </Page>
  );
}

function AlertList({ alerts, now }: { alerts: AlertGroup[]; now: number }) {
  return (
    <ul className="divide-y divide-line-subtle">
      {alerts.map((a) => {
        const link = alertLink(a);
        const critical = a.level === "critical";
        return (
          <li key={a.id} className="flex flex-wrap items-start gap-x-inline gap-y-field-gap py-inline sm:flex-nowrap">
            <span
              className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", critical ? "bg-status-bad" : "bg-status-warn")}
              role="img"
              aria-label={critical ? "Critical" : "Warning"}
            />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium text-ink-primary">{sentence(a.title)}</p>
              {a.detail && <p className="line-clamp-3 break-words text-sm text-ink-secondary">{a.detail}</p>}
              <p className="text-xs text-ink-muted">
                {a.count > 1
                  ? `${plural(a.count, "time")} since ${moment(a.firstMs, now)}, last ${moment(a.tsMs, now)}`
                  : moment(a.tsMs, now)}
              </p>
            </div>
            {link && (
              <ButtonLink href={link.href} variant="secondary" size="sm" className="ml-[1.375rem] sm:ml-0">
                {link.label}
              </ButtonLink>
            )}
          </li>
        );
      })}
    </ul>
  );
}
