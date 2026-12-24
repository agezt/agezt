// The Alerts page: what went wrong in the last week, and where to act on it.
import * as React from "react";
import { Bell, CheckCircle2, RefreshCw } from "lucide-react";
import type { AlertFeed } from "@/app/alerts";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { EmptyState, LoadingState, Page } from "@/components/ui/v2/page";
import { alertLink, type AlertGroup } from "@/lib/alertfeed";

function when(ms?: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === new Date().toDateString()) return time;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

export function AlertsV2({ feed }: { feed: AlertFeed }) {
  const { groups, markSeen } = feed;
  // What was new when the page opened stays marked while it is read.
  const [seenAtOpen] = React.useState(feed.seenMs);
  React.useEffect(markSeen, [markSeen]);

  return (
    <Page
      icon={Bell}
      title="Alerts"
      description="what went wrong in the last 7 days, the latest first"
      actions={
        <Button size="icon" onClick={feed.reload} title="Refresh" aria-label="Refresh">
          <RefreshCw className={cn("size-4", feed.loading && "animate-spin")} />
        </Button>
      }
    >
      {feed.error && (
        <p
          role="alert"
          className="rounded-control border border-status-bad/40 bg-status-bad/10 px-inline py-field-gap text-xs text-status-bad"
        >
          The alerts of the last days could not be read ({feed.error}). Only those since this page
          was opened are listed.
        </p>
      )}
      {groups.length === 0 ? (
        feed.loading ? (
          <LoadingState label="alerts" />
        ) : feed.error ? null : (
          <EmptyState icon={CheckCircle2} title="No alerts" description="Nothing went wrong in the last 7 days." />
        )
      ) : (
        <ul className="flex flex-col gap-field-gap">
          {groups.map((g) => (
            <AlertRow key={g.id} alert={g} fresh={(g.tsMs ?? 0) > seenAtOpen} />
          ))}
        </ul>
      )}
      {feed.more && (
        <p className="text-xs text-ink-muted">
          There were more than these. The Timeline and Runs hold the rest.
        </p>
      )}
    </Page>
  );
}

function AlertRow({ alert: a, fresh }: { alert: AlertGroup; fresh: boolean }) {
  const link = alertLink(a);
  const bad = a.level === "critical";
  return (
    <li className="flex items-start gap-row-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
      <span
        className={cn("mt-1.5 size-2 shrink-0 rounded-full", bad ? "bg-status-bad" : "bg-status-warn")}
        role="img"
        aria-label={a.level}
      />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-field-gap text-sm font-medium text-ink-primary">
          <span className="first-letter:uppercase">{a.title}</span>
          {a.count > 1 && (
            <span className="text-xs font-normal text-ink-muted" title={`since ${when(a.firstMs)}`}>
              {a.count} times
            </span>
          )}
          {fresh && <span className="text-xs font-semibold text-accent">new</span>}
        </p>
        {a.detail && <p className="mt-0.5 line-clamp-3 break-words text-xs text-ink-secondary">{a.detail}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-field-gap">
        <time className="text-xs tabular-nums text-ink-muted">{when(a.tsMs)}</time>
        {link && (
          <a
            href={link.href}
            className="rounded-control text-xs font-medium text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {link.label}
          </a>
        )}
      </div>
    </li>
  );
}
