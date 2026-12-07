// ExecutionProfiles.tsx — the feature's public surface, kept stable.
//
// The Day 23 god-file split carved the original 1000+ line file into types.ts +
// page.tsx + this re-export, so consumers (nav.tsx) did not change. V2-3e-2b
// moved the rules and the types up to `lib/executionprofiles.ts`, which is the
// only home the V2 layer is allowed to reach (R2) — so this file re-exports
// from there instead of from the feature. The public surface is unchanged.

export { ExecutionProfiles } from "./page";
export {
  profileStatusTone,
  checkStatusTone,
  checksByProfileID,
  executionProfileRollup,
  executionProfilePolicyFromConfigValues,
  executionProfileBackendFromConfigValues,
} from "@/lib/executionprofiles";
export type {
  ExecutionProfile,
  ExecutionProfileInventory,
  ExecutionProfileCheck,
  ExecutionProfileHealthReport,
  ConfigValueEntry,
  ExecutionProfilePolicyValues,
  ExecutionProfileBackendValues,
} from "@/lib/executionprofiles";
