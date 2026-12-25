import { type ReactNode } from "react";
import { Disclosure } from "@/components/ui/v2/disclosure";
import {
  AgentDetailShellV2,
  type AgentDetailPanelContext,
} from "@/components/v2/fleet/agent-detail";
import { type AgentProfile } from "@/lib/agentshared";
import { type RunLite } from "@/lib/agentdetail";
import { EMPTY_BOARD_MESSAGES } from "@/lib/agentdetailshared";
import { type ApiOrder, type ApiSchedule, type FleetState, type FleetTrigger } from "@/lib/fleet";
import { LifecycleInterventionPanel } from "@/features/agents/components/agentdetail/LifecyclePanel";

// Mounts the agent's page and hands it the one form that still lives in this feature: how the
// agent ends (`agentdetail/LifecyclePanel.tsx`).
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

function renderLifecycle(c: AgentDetailPanelContext): ReactNode {
  return (
    <Disclosure summary="Change how it ends, retire or remove it" summaryClassName="-ml-1.5 w-fit">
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
    </Disclosure>
  );
}
