// Memory.tsx — the public surface of the memory feature.
//
// V2-3f-5 moved the rules UP to `lib/memory.ts` (R2 — the V2 layer may not
// import a feature) and the two write forms to
// `components/v2/knowledge/memory-dialogs.tsx` — the shared Radix dialogs the
// V2 Memory row opens too. This barrel keeps the feature's import path stable
// for the legacy console (nav.tsx lazy-imports the page) and for the legacy
// tests, which read the same rules the V2 layer reads.

export { Memory } from "./page";
export {
  parseMemoryJSON,
  memoryForgetConfirm,
  memoryPromoteConfirm,
  memoryBulkForgetConfirm,
  memoryPruneConfirm,
  memoryTidyConfirm,
  memoryCleanConfirm,
  memoryTeachPayload,
  memorySupersedePayload,
  memoryVisibleRecords,
  memoryScopes,
  memoryByType,
  memoryProfile,
  memoryBrandNew,
} from "@/lib/memory";
export { TeachFactForm, ReviseFactForm } from "@/components/v2/knowledge/memory-dialogs";
export type { MemRecord, MemoryAudit } from "@/lib/memory";
