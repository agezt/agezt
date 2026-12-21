// Setup.tsx — re-exports the page + types from this package's
// helpers + sub-components. The rules and view types live in `@/lib/setup`
// (V2-3h); this barrel keeps every consumer's import path unchanged.

export {
  Setup,
} from "./page";
export {
  anyCredentialed,
  defaultSetupFallbacks,
  mergeSetupTaskRouting,
  providerKeyEnv,
  rankProviders,
  setupFallbackCandidates,
  setupModelChain,
  setupTaskSelection,
  uniqueSetupChainName,
  type SetupCatalog,
  type SetupFallbackCandidate,
  type SetupModel,
  type SetupProvider,
} from "@/lib/setup";
