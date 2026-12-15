import { type ReactNode } from "react";
import { Advanced } from "@/components/ui/disclosure";
import {
  AgentDetailShellV2,
  type AgentDetailPanelContext,
} from "@/components/v2/fleet/agent-detail";
import { type AgentProfile } from "@/features/agents/components/Roster";
import { type RunLite } from "@/lib/agentdetail";
import { EMPTY_BOARD_MESSAGES } from "@/lib/agentdetailshared";
import { type ApiOrder, type ApiSchedule, type FleetState, type FleetTrigger } from "@/lib/fleet";
import { LifecycleInterventionPanel } from "@/features/agents/components/agentdetail/LifecyclePanel";

// AgentDetail (M953) — the per-agent Command Center: one screen that answers
// "what is this agent, how is it triggered, what has it done, what does it know,
// what is it allowed to do, and what went wrong". Declutter law: a glance layer
// of tiles in the header, actions inline, six grouped tabs, and the
// Diagnostics tab as the single raw escape hatch.
//
// V2-3e-7b: the SHELL — the header, the glance layer, the model card, the Now
// panel, the tab strip, the fifteen reads and the writes — moved to
// `components/v2/fleet/agent-detail.tsx`. What is left here is the adapter
// both consoles reach through: it renders that shell and fills the one fold
// the shell still borrows. Each panel slice (V2-3e-7c…7h) moved one panel
// into the V2 layer and closed its slot; V2-3e-7h closed the last one
// (`activity`), so all six panels are the shell's own now and this file is a
// mount point — the lifecycle intervention form is the only slot a caller
// still draws. When that fold's slice lands this file is gone with it, and the
// strangler retires the surface in V2-4.
export function AgentDetail({
  slug,
  profile,
  runs,
  orders,
  triggers,
  state,
  schedules = [],
  page = false,
  onClose,
  onManage,
  onLive,
  onChanged,
}: {
  slug: string;
  profile: AgentProfile;
  runs: RunLite[];
  orders: ApiOrder[];
  triggers: FleetTrigger[];
  state: FleetState;
  // Schedules that may run as this agent — used for the Triggers "upcoming
  // fires" forecast. Optional so the embedded Fleet panel works without it.
  schedules?: ApiSchedule[];
  // page mode (M960): rendered as the full-page AgentPage rather than the
  // embedded Fleet panel — hides the in-panel close X and the "open full page"
  // shortcut (you're already there).
  page?: boolean;
  onClose: () => void;
  onManage: (view: string) => void;
  onLive?: () => void;
  onChanged?: () => void;
}) {
  return (
    <AgentDetailShellV2
      slug={slug}
      profile={profile}
      runs={runs}
      orders={orders}
      triggers={triggers}
      state={state}
      schedules={schedules}
      page={page}
      onClose={onClose}
      onManage={onManage}
      onLive={onLive}
      onChanged={onChanged}
      renderLifecycle={renderLifecycle}
    />
  );
}

/**
 * The lifecycle fold the Overview panel still borrows.
 *
 * The panel moved up in V2-3e-7d; the destructive form inside it did not. It is
 * still the same `Advanced` disclosure wrapping the same
 * `LifecycleInterventionPanel`, built from the same fold, so the panel's last
 * section is byte-identical to the one this file drew before the move — and the
 * slice that moves the form (and its confirmations) takes this function away.
 */
function renderLifecycle(c: AgentDetailPanelContext): ReactNode {
  return (
    <Advanced label="Lifecycle intervention">
      <LifecycleInterventionPanel
        slug={c.slug}
        profile={c.profile}
        schedules={c.mySchedules}
        memory={c.myMemory}
        skills={c.mySkills}
        mailboxMessages={c.myComms || EMPTY_BOARD_MESSAGES}
        busy={c.busy}
        onChanged={c.refreshed}
      />
    </Advanced>
  );
}
