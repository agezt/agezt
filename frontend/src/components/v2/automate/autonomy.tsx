// Autonomy: what the daemon did without being asked, and the heartbeat that makes it look.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { cn } from "@/app/utils";
import { DoctorIncidentTrees } from "@/components/DoctorIncidentTrees";
import { Face } from "@/components/Face";
import { Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { PulseControlV2 } from "@/components/v2/automate/pulse";
import { useAgents, useNow, type Agents } from "@/components/v2/observe/people";
import { moment, plural, sentence } from "@/components/v2/observe/words";
import {
  autonomyCategoryCounts,
  autonomyCategoryMeta,
  autonomyEventMatches,
  doctorIncidentTrees,
  groupConsecutive,
  groupDetail,
  type AutonomyGroup,
  type AutonomyItem,
} from "@/lib/autonomy";
import { openIncident } from "@/lib/incidentnav";
import { repairDetail, repairStep } from "@/lib/repair";
import { Machine } from "./parts";

type Feed = {
  items?: AutonomyItem[] | null;
  count?: number;
};

const CATEGORIES: Record<string, string> = {
  schedule: "Schedules",
  standing: "Standing orders",
  assure: "Checked work",
  skill: "Skills",
  pulse: "Messages to you",
  board: "Agents' board",
  doctor: "Repairs",
  delegation: "Handed over",
};

export function AutonomyV2() {
  const { subscribe } = useEvents();
  const agents = useAgents();
  const now = useNow();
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

  // An event that belongs here reads the list again; a burst of them reads it once.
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
      title="Autonomy"
      description="What happened without anybody asking for it."
      width="wide"
      actions={
        <Button size="icon" variant="ghost" onClick={() => void reload()} disabled={loading} title="Refresh" aria-label="Refresh">
          <RefreshCw className={cn(loading && "animate-spin")} />
        </Button>
      }
    >
      <div className="grid gap-section pt-field-gap lg:grid-cols-[minmax(0,1.7fr)_minmax(18rem,1fr)]">
        <Section title="What it did">
          {cats.length > 0 && (
            <FilterChips
              items={[
                { id: "all", label: "All", count: feed?.count ?? feed?.items?.length ?? 0 },
                ...cats.map((c) => ({ id: c.id, label: CATEGORIES[c.id] ?? sentence(c.label), count: c.count })),
              ]}
              value={cat}
              onChange={setCat}
              ariaLabel="Filter by kind"
            />
          )}
          {doctorIncidents.length > 0 && (cat === "all" || cat === "doctor") && (
            <Disclosure summary={`How the repairs went (${doctorIncidents.length})`}>
              <DoctorIncidentTrees trees={doctorIncidents} agents={agents} now={now} onOpenIncident={openIncident} />
            </Disclosure>
          )}
          {err && feed && (
            <p role="alert" className="text-sm text-status-bad">
              This could not be read again ({err}). It is the list from the last time.
            </p>
          )}
          {err && !feed ? (
            <ErrorState title="What it did could not be read" message={err} onRetry={() => void reload()} />
          ) : !feed ? (
            <LoadingState label="what it did" />
          ) : rows.length === 0 ? (
            <EmptyState
              title="Nothing yet"
              description="Schedules and standing orders that ran, skills it learned and repairs it made are listed here."
              action={
                <a href="#schedules" className="text-sm font-medium text-accent hover:underline">
                  Plan something
                </a>
              }
            />
          ) : (
            <ul aria-label="What it did" className="divide-y divide-line-subtle">
              {rows.map((g) => (
                <Deed key={g.head.seq} group={g} agents={agents} now={now} />
              ))}
            </ul>
          )}
        </Section>
        <PulseControlV2 />
      </div>
    </Page>
  );
}

function Deed({ group: g, agents, now }: { group: AutonomyGroup; agents: Agents; now: number }) {
  const it = g.head;
  const many = g.items.length > 1;
  const detail = many ? groupDetail(g) : it.category === "doctor" ? repairDetail(it) : it.detail;
  const who = it.agent ? agents.name(it.agent) : "";
  return (
    <li className="flex items-start gap-inline py-row-gap">
      {it.agent ? <Face slug={it.agent} size={32} /> : <Machine icon={autonomyCategoryMeta(it.category).icon} />}
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium text-ink-primary">
          {it.category === "doctor" && it.phase ? repairStep(it, agents.name) : sentence(it.title)}
          {many && <span className="font-normal text-ink-muted">, {plural(g.items.length, "time")}</span>}
        </p>
        {detail && <p className="line-clamp-2 break-words text-sm text-ink-muted">{detail}</p>}
        <p className="break-words text-xs text-ink-muted">
          {[who, moment(it.ts_unix_ms, now)].filter(Boolean).join(", ")}
        </p>
      </div>
      {it.incident_id ? (
        <Button size="sm" variant="ghost" onClick={() => openIncident(it.incident_id!)}>
          Open the repair
        </Button>
      ) : (
        !many &&
        it.correlation_id?.startsWith("run-") && (
          <a href={`#runs/${encodeURIComponent(it.correlation_id)}`} className="shrink-0 py-1 text-sm font-medium text-accent hover:underline">
            Open the run
          </a>
        )
      )}
    </li>
  );
}
