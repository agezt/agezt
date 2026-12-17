// World.tsx — the public surface of the world feature.
//
// V2-3f-2 moved the rules and the wire views UP to `lib/world.ts` (R2 — the V2
// layer may not import a feature) and the three write forms to
// `components/v2/knowledge/world-dialogs.tsx` — the shared Radix dialogs the
// V2 World row opens too. This barrel keeps the feature's import path stable
// for the legacy console (nav.tsx lazy-imports the page) and for the legacy
// tests, which read the same rules the V2 layer reads.

export { World } from "./page";
export { kindBreakdown, filterEntities, parseWorldJSON, entityMatches } from "@/lib/world";
export {
  WorldEditForm,
  WorldAddForm,
  WorldRelateForm,
} from "@/components/v2/knowledge/world-dialogs";
export type { WorldEntity } from "@/lib/world";
