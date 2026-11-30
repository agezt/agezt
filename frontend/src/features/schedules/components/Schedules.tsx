// Schedules.tsx — re-exports the page + the shared schedule derivations.
//
// The Day 23 god-file split carved the original 1000+ satır file into
// types.ts + page.tsx + this re-export; the public surface is preserved so
// consumers (nav.tsx) don't change.
//
// V2-3c-2 moved the CREATE/EDIT FORM out of this package: it is now the V2
// form (`components/v2/automate/schedule-form.tsx`), written once and used
// by both the V2 Schedules table and this legacy page. The form's
// derivations live in `lib/schedules.ts` — the shared layer — so neither
// surface has to import the other (src/boundaries.test.ts, R2).

export { Schedules } from "./page";
export {
  scheduleSelectedAgentIssue,
  scheduleIntentFieldHint,
  schedulePayloadContract,
  scheduleFormCadenceLabel,
} from "@/lib/schedules";
export type { ScheduleTarget } from "@/lib/schedules";
