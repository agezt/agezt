// page.tsx — the legacy Autonomy page: its own list, and the V2 pulse console.
//
// WHY THE PULSE CONSOLE IS NOT HERE ANYMORE (V2-3c-4)
//
// This page used to carry the whole proactive-heartbeat console: the dial,
// the cadence, the observer set, the three forms (a disk watch, a command
// probe, quiet hours) and a hand-rolled `role="dialog"` modal around each
// form.
//
// The console moved to `components/v2/automate/pulse.tsx`, on the Radix
// primitives — three real Dialogs, real radio groups for the dial and the
// cadence, and a `Field` for every input — and the derivations both consoles
// share moved up to `lib/autonomy.ts`.
//
// What stays here is the LIST: the legacy console still has its own Autonomy
// row, and the strangler retires a surface when every surface that uses it
// has migrated (V2-4). What this page renders for the heartbeat is the SAME
// console the V2 surface renders — one implementation of the pulse rules, so
// the two surfaces cannot drift.
//
// The hand-rolled modal is gone with the forms, so the `ds.v2` ledger entry
// for this file is paid in the same slice that removed the debt.

import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Waves } from "lucide-react";
import { getJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { cn, fmtWhen } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { Muted, ErrorText } from "@/components/JsonView";
import { SkeletonList } from "@/components/ui/skeleton";
import { Page } from "@/components/ui/page";
import { DoctorIncidentTrees } from "@/components/DoctorIncidentTrees";
import { IncidentBadges } from "@/components/IncidentBadges";
import { openIncident } from "@/lib/incidentnav";
import { Segmented } from "@/components/ui/segmented";
import { PulseControlV2 } from "@/components/v2/automate/pulse";
import {
  autonomyCategoryCounts,
  autonomyCategoryMeta,
  autonomyEventMatches,
  doctorIncidentTrees,
  groupConsecutive,
  groupDetail,
  type AutonomyTone,
} from "@/lib/autonomy";
import type { AutonomyFeedResponse } from "@/app/api/types.generated";

type Feed = {
  items?: AutonomyFeedResponse["items"];
  count?: AutonomyFeedResponse["count"];
};

// The LEGACY colour vocabulary. The shared layer holds the tone KEY; the old
// flat tokens are this console's words for it.
const TONE_CLASS: Record<AutonomyTone, string> = {
  accent: "text-accent",
  good: "text-good",
  warn: "text-warn",
  muted: "text-muted",
};

// Autonomy is the "living organism" pane: a curated, newest-first timeline of
// everything the daemon did ON ITS OWN - schedules and standing orders firing,
// skills learned/promoted, do-it-for-sure completion checks, pulse briefings.
// Unlike the raw Live Stream it keeps only self-directed milestones, so the
// operator can see their Jarvis acting unprompted. Read-only; polls live.
export function Autonomy() {
  const { subscribe } = useEvents();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cat, setCat] = useState<string | null>(null);

  async function reload() {
    setLoading(true);
    try {
      const d = await getJSON("/api/autonomy", { limit: "150" });
      setFeed(d);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    reload();
    const id = setInterval(reload, 6000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe((e) => {
      if (!autonomyEventMatches(e)) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => void reload(), 700);
    });
    return () => {
      if (t) clearTimeout(t);
      off();
    };
  }, [subscribe]);

  const cats = useMemo(() => autonomyCategoryCounts(feed?.items), [feed]);
  const items = useMemo(
    () => (feed?.items || []).filter((it) => !cat || it.category === cat),
    [feed, cat],
  );
  const doctorIncidents = useMemo(
    () => doctorIncidentTrees(feed?.items, 8),
    [feed],
  );

  return (
    <Page
      icon={Waves}
      title="Autonomy"
      description="A live timeline of everything the daemon did on its own - schedules, standing orders, learned skills, pulse briefings."
      actions={
        <>
          <span className="text-xs text-muted">
            {feed
              ? `${feed.count ?? 0} self-directed event${feed.count === 1 ? "" : "s"}`
              : ""}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={reload}
            disabled={loading}
            title="Reload"
          >
            <RefreshCw
              className={cn("size-3.5", loading && "animate-spin")}
            />
          </Button>
        </>
      }
    >
      <PulseControlV2 />

      {cats.length > 0 && (
        <Segmented
          ariaLabel="Filter observations by category"
          className="flex-wrap gap-1.5"
          value={cat ?? "all"}
          onChange={(v) => setCat(v === "all" ? null : v)}
          options={[
            { value: "all", label: "all" },
            ...cats.map((c) => ({ value: c.id, label: c.label, count: c.count })),
          ]}
        />
      )}

      {doctorIncidents.length > 0 && (cat === null || cat === "doctor") && (
        <div className="glass rounded-xl p-2.5">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            Repair incident trees
          </div>
          <DoctorIncidentTrees
            trees={doctorIncidents}
            compact
            onOpenIncident={openIncident}
          />
        </div>
      )}

      {err ? (
        <ErrorText>{err}</ErrorText>
      ) : !feed ? (
        <SkeletonList count={4} lines={2} />
      ) : items.length === 0 ? (
        <Muted>
          nothing autonomous yet - when a schedule or standing order fires, a
          skill is learned, or a do-it-for-sure check runs, it shows here. The
          system is quiet, not asleep.
        </Muted>
      ) : (
        <ul className="space-y-1.5">
          {groupConsecutive(items).map((g) => {
              const it = g.head;
              const meta = autonomyCategoryMeta(it.category);
              const Icon = meta.icon;
              const burst = g.items.length > 1;
              const detail = burst ? groupDetail(g) : it.detail;
              return (
                <li
                  key={it.seq}
                  className="flex items-start gap-2.5 glass rounded-xl p-2.5"
                >
                  <Icon className={cn("mt-0.5 size-4 shrink-0", TONE_CLASS[meta.tone])} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{it.title}</span>
                      {burst && (
                        <span
                          className="rounded-full bg-accent/10 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-accent"
                          title={`${g.items.length} consecutive “${it.title}” events folded together`}
                        >
                          ×{g.items.length}
                        </span>
                      )}
                      <span className="rounded bg-panel px-1.5 py-0.5 text-xs uppercase tracking-normal text-muted">
                        {it.category}
                      </span>
                      {it.category === "doctor" && <IncidentBadges item={it} />}
                      <span className="ml-auto font-mono text-xs text-muted opacity-70">
                        {fmtWhen(it.ts_unix_ms)}
                      </span>
                    </div>
                    {detail && (
                      <p className="mt-0.5 truncate text-xs text-foreground/80" title={detail}>
                        {detail}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
        </ul>
      )}
    </Page>
  );
}
