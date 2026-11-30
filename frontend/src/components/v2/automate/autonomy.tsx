// V2 Autonomy — the daemon's own diary, as a table you can scan.
//
// WHY THIS EXISTS
//
// Autonomy is the "living organism" pane: a curated, newest-first timeline of
// everything the daemon did ON ITS OWN — schedules and standing orders
// firing, skills learned and promoted, do-it-for-sure completion checks,
// pulse briefings.
//
// The legacy view rendered that timeline as a stack of glass CARDS, one per
// event, each with its own icon, its own badge and its own inline detail
// line. A card per event is fine when there are three events a day. It stops
// being fine when a batch of sixteen skills is promoted at boot: the wall of
// identical cards buries the one singleton event the operator actually wanted.
//
// So this is a TABLE:
//
//   - one row per event, with the columns an operator scans (what kind of
//     thing it was, what happened, what it said, when it happened, and who it
//     belongs to);
//   - the counts on the FILTER CHIPS, so "doctor 2" is visible before the
//     operator opens the bucket;
//   - a BURST of identical consecutive events folds into one row with a
//     "×16" badge — the legacy folding rule, kept exactly.
//
// THE PULSE CONSOLE
//
// The heartbeat console above the feed moved to
// `components/v2/automate/pulse.tsx` — Radix dialogs for its three forms, and
// real radio groups for the dial and the cadence. The legacy console page
// renders THAT console, so there is one implementation of the pulse rules and
// the hand-rolled `role="dialog"` modal is gone from the tree.
//
// THE SHARED DERIVATIONS
//
// The category icons and tones, the counts, the folding and the doctor
// incident trees all come from `lib/autonomy.ts` — the SAME functions the
// legacy view used, moved up out of `features/` so that the V2 layer can
// reach them without importing a feature (src/boundaries.test.ts, R2).
import * as React from "react";
import { RefreshCw, Waves } from "lucide-react";
import { getJSON } from "@/app/api";
import { fmtWhen } from "@/app/utils";
import { useEvents } from "@/app/events";
import { DoctorIncidentTrees } from "@/components/DoctorIncidentTrees";
import { openIncident } from "@/lib/incidentnav";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { PulseControlV2 } from "@/components/v2/automate/pulse";
import {
  autonomyCategoryCounts,
  autonomyCategoryMeta,
  doctorIncidentLabel,
  doctorIncidentTrees,
  groupConsecutive,
  groupDetail,
  autonomyEventMatches,
  type AutonomyItem,
  type AutonomyTone,
} from "@/lib/autonomy";

/** The feed's shape, as the daemon sends it. */
type Feed = {
  items?: AutonomyItem[] | null;
  count?: number;
};

/** The tone vocabulary of the V2 layer, applied to a category's tone key. */
const TONE_CLASS: Record<AutonomyTone, BadgeTone> = {
  accent: "accent",
  good: "good",
  warn: "warn",
  muted: "neutral",
};

export function AutonomyV2() {
  const { subscribe } = useEvents();
  const [feed, setFeed] = React.useState<Feed | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [cat, setCat] = React.useState<string>("all");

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

  React.useEffect(() => {
    reload();
    const id = setInterval(reload, 6000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The live tail: a matching event pulls the feed again, debounced so a
  // burst of events is one refresh.
  React.useEffect(() => {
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]);

  const cats = React.useMemo(() => autonomyCategoryCounts(feed?.items), [feed]);
  const rows = React.useMemo(() => {
    const items = (feed?.items || []).filter((it) => cat === "all" || it.category === cat);
    return groupConsecutive(items);
  }, [feed, cat]);
  const doctorIncidents = React.useMemo(
    () => doctorIncidentTrees(feed?.items, 8),
    [feed],
  );

  return (
    <Page
      icon={Waves}
      title="Autonomy"
      description="A live timeline of everything the daemon did on its own - schedules, standing orders, learned skills, pulse briefings."
      width="full"
      actions={
        <>
          <span className="text-xs text-ink-muted">
            {feed ? `${feed.count ?? 0} self-directed event${feed.count === 1 ? "" : "s"}` : ""}
          </span>
          <Button variant="ghost" onClick={reload} disabled={loading} title="Reload">
            <RefreshCw className={loading ? "animate-spin" : undefined} />
          </Button>
        </>
      }
    >
      <PulseControlV2 />

      {cats.length > 0 && (
        <FilterChips
          items={[
            { id: "all", label: "All", count: feed?.count ?? feed?.items?.length ?? 0 },
            ...cats.map((c) => ({ id: c.id, label: c.label, count: c.count })),
          ]}
          value={cat}
          onChange={setCat}
          ariaLabel="Filter the autonomous events by category"
        />
      )}

      {doctorIncidents.length > 0 && (cat === "all" || cat === "doctor") && (
        <div className="rounded-control border border-line-default bg-surface-raised px-block py-block">
          <div className="mb-field-gap text-sm font-medium text-ink-primary">
            Repair incident trees
          </div>
          <DoctorIncidentTrees trees={doctorIncidents} compact onOpenIncident={openIncident} />
        </div>
      )}

      {err ? (
        <ErrorState message={err} onRetry={reload} />
      ) : !feed ? (
        <LoadingState label="Autonomy" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Waves}
          title="Nothing autonomous yet"
          description="When a schedule or standing order fires, a skill is learned, or a do-it-for-sure check runs, it shows here. The system is quiet, not asleep."
        />
      ) : (
        <Table caption="The self-directed events the daemon recorded">
          <TableHead>
            <TableHeaderRow>
              <TableHeaderCell className="w-40">Category</TableHeaderCell>
              <TableHeaderCell className="w-64">Event</TableHeaderCell>
              <TableHeaderCell>Detail</TableHeaderCell>
              <TableHeaderCell className="w-32">When</TableHeaderCell>
              <TableHeaderCell className="w-56">Lineage</TableHeaderCell>
              <TableHeaderCell className="w-28" align="right">
                Actions
              </TableHeaderCell>
            </TableHeaderRow>
          </TableHead>
          <TableBody>
            {rows.map((g) => {
              const it = g.head;
              const meta = autonomyCategoryMeta(it.category);
              const Icon = meta.icon;
              const burst = g.items.length > 1;
              const detail = burst ? groupDetail(g) : it.detail;
              const lineage = doctorIncidentLabel(it);
              return (
                <TableRow key={it.seq}>
                  <TableCell>
                    <span className="inline-flex items-center gap-field-gap">
                      <Icon className="size-4 shrink-0 text-ink-muted" />
                      <Badge tone={TONE_CLASS[meta.tone]}>{it.category}</Badge>
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-field-gap">
                      <span className="truncate font-medium text-ink-primary">{it.title}</span>
                      {burst && (
                        <span
                          className="rounded-control bg-accent/10 px-field-gap py-0.5 text-xs font-semibold tabular-nums text-accent"
                          title={`${g.items.length} consecutive “${it.title}” events folded together`}
                        >
                          ×{g.items.length}
                        </span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="truncate text-ink-secondary" >
                    <span title={detail}>{detail}</span>
                  </TableCell>
                  <TableCell mono>{fmtWhen(it.ts_unix_ms)}</TableCell>
                  <TableCell className="truncate text-xs text-ink-muted">
                    <span title={lineage}>{lineage}</span>
                  </TableCell>
                  <TableCell align="right">
                    {it.incident_id && (
                      <Button
                        variant="ghost"
                        onClick={() => openIncident(it.incident_id!)}
                        title="Open this incident"
                      >
                        Open
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Page>
  );
}
