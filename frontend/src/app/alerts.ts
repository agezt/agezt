// useAlertFeed holds the alerts for the whole console: App reads it once and hands
// it to the bell, the section badge and the Alerts page.
import { useCallback, useEffect, useMemo, useState } from "react";
import { getJSON } from "@/app/api";
import { useEvents, type AgentEvent } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import { isAlert } from "@/lib/alerts";
import { groupAlerts, loadSeen, mergeEvents, saveSeen, unseen, type AlertGroup } from "@/lib/alertfeed";

export interface AlertFeed {
  groups: AlertGroup[];
  /** Newer than this is new to the person. */
  seenMs: number;
  unseen: { warning: number; critical: number };
  loading: boolean;
  error: string;
  /** The daemon had older ones than it sent. */
  more: boolean;
  reload: () => void;
  markSeen: () => void;
}

/** name gives the name of an agent for its slug. */
export function useAlertFeed(name: (slug: string) => string): AlertFeed {
  const { subscribe } = useEvents();
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [seenMs, setSeenMs] = useState(loadSeen);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);

  const reload = useCallback(() => {
    setLoading(true);
    getJSON("/api/alerts")
      .then((r) => {
        setEvents((have) => mergeEvents((r.events ?? []) as AgentEvent[], have));
        setMore(!!r.more);
        setError("");
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(reload, [reload]);
  useCaughtUp(reload);
  useEffect(
    () => subscribe((e) => {
      if (isAlert(e)) setEvents((have) => mergeEvents([e], have));
    }),
    [subscribe],
  );

  const groups = useMemo(() => groupAlerts(events, Date.now(), name), [events, name]);
  const latest = groups[0]?.tsMs ?? 0;
  const markSeen = useCallback(() => {
    if (latest <= loadSeen()) return;
    saveSeen(latest);
    setSeenMs(latest);
  }, [latest]);

  return { groups, seenMs, unseen: unseen(groups, seenMs), loading, error, more, reload, markSeen };
}
