// ConfigCenter.tsx — re-exports the page + the shared rules/types from this
// package's public surface.
//
// V2-3h moved the rules and view types UP to `@/lib/configcenter` and the
// field row to `@/components/v2/admin/configcenter-field` (one implementation,
// both shells). This barrel keeps every consumer's import path unchanged
// (`features/voice/components/VoiceSetup.tsx`, the legacy tests, nav.tsx).

export { ConfigCenter } from "./page";
export {
  reloadBoundariesFromSections,
  summarizeReloadBoundaries,
  agentConfigScopeLabel,
  summarizeAgentConfigEntries,
} from "@/lib/configcenter";
export { FieldRow } from "@/components/v2/admin/configcenter-field";
export type {
  Field,
  ValueEntry,
  FieldType,
  ApplyMode,
} from "@/lib/configcenter";
