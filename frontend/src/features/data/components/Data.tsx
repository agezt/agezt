// Data.tsx — the public surface of the data feature.
//
// V2-3f-3 moved the rules and the wire views UP to `lib/data.ts` (R2 — the V2
// layer may not import a feature), the date helpers to `lib/datalakedate.ts`,
// and the record editor to `components/v2/knowledge/data-dialogs.tsx` — the
// shared Radix dialog the V2 Data row opens too. This barrel keeps the
// feature's import path stable for the legacy console (nav.tsx lazy-imports the
// page) and for the legacy tests, which read the same rules the V2 layer reads.

export { Data } from "./page";
export {
  dataRecordWriter,
  dataLakeActorAgent,
  dataRecordAttribution,
  dataLakeAgents,
  filterDataRecordsByAgent,
} from "@/lib/data";
export { DataRecordDialog } from "@/components/v2/knowledge/data-dialogs";
export type { Collection, DataRecord } from "@/lib/data";
