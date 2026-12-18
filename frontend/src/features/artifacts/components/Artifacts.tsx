// Artifacts.tsx — the feature's public barrel (V2-3f-4).
//
// The legacy page (`page.tsx`) still serves the legacy console, while the
// gallery's RULES moved UP to `lib/artifacts.ts` (R2 — the V2 layer may not
// import a feature): the category table, the bucket fold, the search match,
// the `#files` deep-link parser and the path heuristic. The public surface
// this module always exported is preserved — the helpers are re-exported from
// the shared copy, and `Artifacts` from the page.
export {
  CATEGORY_META,
  fileManagerHash,
  groupByCategory,
  looksLikePath,
  matchesQuery,
} from "@/lib/artifacts";
export { Artifacts } from "./page";
