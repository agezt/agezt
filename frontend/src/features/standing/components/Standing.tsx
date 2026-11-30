// Standing.tsx — the public surface of this package.
//
// The view stays here; the DERIVATIONS moved up to `lib/standing.ts` in
// V2-3c-3, because the V2 layer may not import a feature
// (src/boundaries.test.ts, R2) and both surfaces must read the SAME
// derivations — one copy, no drift.
//
// The FORMS moved to `components/v2/automate/standing-form.tsx`, for the same
// reason: the legacy console page and the V2 table open that one form.

export { Standing } from "./page";

export {
  INITIATIVE_MODES,
  STANDING_COOLDOWN_GUARD_SEC,
  STANDING_ORDER_WINDOW,
  filterStandingOrders,
  formatCooldown,
  initiativeEnforcement,
  kindLabel,
  parseStandingJSON,
  standingAgentBadge,
  standingAgentManaged,
  standingAttentionCount,
  standingAttentionReasons,
  standingCounts,
  standingFrequencyIssue,
  standingInitiativeMode,
  standingNeedsAttention,
  standingOrderName,
  standingResumeIssue,
  standingTriggerLabel,
  type StandingAgent,
  type StandingFilter,
  type StandingOrder,
  type StandingTrigger,
  type StandingTriggerType,
  type StandingWhyEvent,
} from "@/lib/standing";
