import { useEffect, useMemo, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { getJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Button } from "@/components/ui/v2/button";
import { AgentDetail } from "@/features/agents/components/AgentDetail";
import type { AgentProfile } from "@/lib/agentshared";
import {
  buildFleet,
  type ApiProfile,
  type ApiOrder,
  type ApiSchedule,
  type ApiWorkflow,
  type ApiPulse,
  type FleetState,
  type FleetTrigger,
} from "@/lib/fleet";
import type { RunLite } from "@/lib/agentdetail";

// The page of one agent (`#agent/<slug>`): reads what the header needs, and the way back.
export function AgentPage({ slug, onNavigate }: { slug: string; onNavigate: (view: string) => void }) {
  const { events } = useEvents();
  const [profiles, setProfiles] = useState<AgentProfile[] | null>(null);
  const [runs, setRuns] = useState<RunLite[]>([]);
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [schedules, setSchedules] = useState<ApiSchedule[]>([]);
  const [workflows, setWorkflows] = useState<ApiWorkflow[]>([]);
  const [pulse, setPulse] = useState<ApiPulse | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  async function loadRuns() {
    try {
      const d = await getJSON("/api/runs");
      setRuns(d.runs || []);
    } catch {
      /* keep prior runs on a transient failure */
    }
  }

  async function loadCatalog() {
    const [a, o, s, w, p] = await Promise.allSettled([
      getJSON("/api/agents"),
      getJSON("/api/standing"),
      getJSON("/api/schedules"),
      getJSON("/api/workflows"),
      getJSON("/api/pulse"),
    ]);
    if (a.status === "fulfilled") setProfiles(a.value.profiles || []);
    else setErr((a.reason as Error)?.message || "failed to load agents");
    if (o.status === "fulfilled") setOrders(o.value.orders || []);
    if (s.status === "fulfilled") setSchedules(s.value.schedules || []);
    if (w.status === "fulfilled") setWorkflows(w.value.workflows || []);
    if (p.status === "fulfilled") setPulse(p.value ?? undefined);
    setLoaded(true);
  }

  useEffect(() => {
    setLoaded(false);
    loadRuns();
    loadCatalog();
    const id = setInterval(loadRuns, 6000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  // Nudge runs on lifecycle events for this agent (live-ish without polling hard).
  const head = events[0]?.kind;
  useEffect(() => {
    if (head === "task.completed" || head === "task.failed" || head === "task.received" || head === "subagent.spawned") loadRuns();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [head, events[0]?.id]);

  const fleet = useMemo(
    () => buildFleet((profiles || []) as unknown as ApiProfile[], orders, schedules, workflows, runs, pulse),
    [profiles, orders, schedules, workflows, runs, pulse],
  );
  const entity = useMemo(() => fleet.find((e) => e.kind === "roster" && e.slug === slug), [fleet, slug]);
  const profile = useMemo(() => (profiles || []).find((p) => p.slug === slug), [profiles, slug]);

  const back = (
    <Button variant="ghost" size="sm" className="-ml-2 self-start" onClick={() => onNavigate("agents")}>
      <ChevronLeft className="size-4" /> All agents
    </Button>
  );
  const reload = () => {
    setErr(null);
    void loadCatalog();
  };

  // One frame for every state, so the page does not jump when the answer comes.
  return (
    <Page width="wide" className="gap-inline pt-inline">
      {back}
      {!loaded && !profiles ? (
        <LoadingState label="Agent" />
      ) : err && !profiles ? (
        <ErrorState title="This agent could not be read" message={err} onRetry={reload} />
      ) : !profile || !entity ? (
        <EmptyState
          title={`No agent "${slug}"`}
          description="It may have been removed or never existed."
          action={<Button onClick={() => onNavigate("roster")}>See the team</Button>}
        />
      ) : (
        <AgentDetail
          slug={slug}
          profile={profile}
          runs={runs}
          orders={orders}
          triggers={entity.triggers as FleetTrigger[]}
          state={entity.state as FleetState}
          schedules={schedules}
          page
          onClose={() => onNavigate("agents")}
          onManage={onNavigate}
        />
      )}
    </Page>
  );
}
