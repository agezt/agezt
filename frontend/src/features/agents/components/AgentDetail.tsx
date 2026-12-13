import { type ReactNode } from "react";
import { AgentActivity } from "@/features/agents/components/AgentActivity";
import { AgentRepair } from "@/components/AgentRepair";
import {
  AgentDetailShellV2,
  type AgentDetailPanelContext,
} from "@/components/v2/fleet/agent-detail";
import { type AgentProfile } from "@/features/agents/components/Roster";
import { type RunLite } from "@/lib/agentdetail";
import { EMPTY_BOARD_MESSAGES, type DetailTab } from "@/lib/agentdetailshared";
import { type ApiOrder, type ApiSchedule, type FleetState, type FleetTrigger } from "@/lib/fleet";
import { CommsTab } from "@/features/agents/components/agentdetail/comms";
import { DiagTab } from "@/features/agents/components/agentdetail/DiagTab";
import { MindTab } from "@/features/agents/components/agentdetail/MindTab";
import { ModelTab } from "@/features/agents/components/agentdetail/ModelTab";
import { Overview } from "@/features/agents/components/agentdetail/Overview";
import { TriggersTab } from "@/features/agents/components/agentdetail/TriggersTab";

// AgentDetail (M953) — the per-agent Command Center: one screen that answers
// "what is this agent, how is it triggered, what has it done, what does it know,
// what is it allowed to do, and what went wrong". Declutter law: a glance layer
// of tiles in the header, actions inline, six grouped tabs, and the
// Diagnostics tab as the single raw escape hatch.
//
// V2-3e-7b: the SHELL — the header, the glance layer, the model card, the Now
// panel, the tab strip, the fifteen reads and the writes — moved to
// `components/v2/fleet/agent-detail.tsx`. What is left here is the adapter
// both consoles reach through: it renders that shell and fills its six panel
// slots. Each panel slice (V2-3e-7c…7h) moves one panel into the V2 layer and
// removes one slot; when the last slot is gone this file is gone with it, and
// the strangler retires the surface in V2-4.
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
      renderPanel={renderPanel}
    />
  );
}

/**
 * The six panels, drawn from what the shell read.
 *
 * The shell owns the reads, so a panel is handed the fold (`c`) rather than
 * reading its own feed — that is what keeps a tab badge and the list under it
 * the same answer. The panel props are the ones the surface always passed.
 */
function renderPanel(tab: DetailTab, c: AgentDetailPanelContext): ReactNode {
  switch (tab) {
    case "overview":
      return (
        <Overview
          slug={c.slug}
          profile={c.profile}
          triggers={c.triggers}
          fail={c.fail}
          health={c.health}
          repair={c.repair}
          repairStatus={c.repairStatus}
          escalation={c.escalation}
          escalationTasks={c.activeEscalationTasks}
          todaySpentMc={c.todaySpentMc}
          memory={c.myMemory}
          skills={c.mySkills}
          schedules={c.mySchedules}
          mailboxMessages={c.myComms || EMPTY_BOARD_MESSAGES}
          busy={c.busy}
          onLifecycleChanged={c.refreshed}
          onManage={c.onManage}
          onView={c.setTab}
          onFocusRun={c.setActivityFocusRun}
        />
      );

    case "activity":
      return (
        <AgentActivity
          slug={c.slug}
          initialOpenRun={c.activityFocusRun}
          initialTab="activity"
        />
      );

    case "wiring":
      return (
        <div className="space-y-3">
          <TriggersTab
            slug={c.slug}
            profile={c.profile}
            wakeAccess={c.wakeAccess}
            orders={c.myOrders}
            schedules={c.mySchedules}
            triggers={c.triggers}
            busy={c.busy}
            onAction={c.action}
            onCreateMailboxWake={c.createMailboxWake}
            onManage={c.onManage}
          />
          <CommsTab
            slug={c.slug}
            messages={c.myComms}
            escalations={c.escalations}
            wokeMessages={c.profile.status?.mailbox_wakes}
            onFocusRun={(correlationId) => {
              c.setActivityFocusRun(correlationId);
              c.setTab("activity");
            }}
            onManage={c.onManage}
            onChanged={c.refreshed}
          />
        </div>
      );

    case "mind":
      return (
        <MindTab
          slug={c.slug}
          profile={c.profile}
          overrides={c.overrides}
          memory={c.myMemory}
          skills={c.mySkills}
          busy={c.busy}
          taskBusy={c.taskBusy}
          onSaveExecProfile={c.saveExecProfile}
          onMutateTask={c.mutateTask}
          onAddTask={c.addTask}
          onAction={c.action}
          onChanged={c.refreshed}
          onManage={c.onManage}
        />
      );

    case "model":
      return (
        <ModelTab
          slug={c.slug}
          profile={c.profile}
          routing={c.routing}
          provLog={c.myProvLog}
          onManage={c.onManage}
          onChanged={c.refreshed}
        />
      );

    case "diag":
      return (
        <div className="space-y-3">
          <DiagTab
            slug={c.slug}
            profile={c.profile}
            posture={c.posture}
            askPolicy={c.askPolicy}
            edictLevels={c.edictLevels}
            toolCatalog={c.toolCatalog}
            agentPermissions={c.agentPermissions}
            wakePolicy={c.wakePolicy}
            denials={c.myDenials}
            approvals={c.myApprovals}
            toolErrors={c.myToolErrors}
            fail={c.fail}
            health={c.health}
            overrides={c.overrides}
            repair={c.repair}
            repairStatus={c.repairStatus}
            busy={c.busy}
            onChanged={c.refreshed}
          />
          <AgentRepair
            slug={c.slug}
            profile={c.profile}
            fail={c.fail}
            denials={c.myDenials}
            toolErrors={c.myToolErrors}
            runs={c.summary.runs}
            configIssues={c.health.configIssues}
            taskModelChain={c.repairTaskChain ?? undefined}
            onApplied={c.refreshed}
          />
        </div>
      );
  }
}
