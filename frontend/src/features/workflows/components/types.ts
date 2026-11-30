// types.ts — the workflow types, re-exported from the shared layer.
//
// WHY THEY MOVED (V2-3c-5)
//
// These types used to live here, inside the feature. The V2 Workflows table
// needs the same vocabulary, and the V2 layer may not import a feature
// (src/boundaries.test.ts, R2) — so the types moved **up** to
// `src/lib/workflows.ts`, with the list's derivations.
//
// This file stays as the feature's view of them, so every existing import
// (`./types`, the `Workflows.tsx` barrel, the canvas) keeps working.
//
// The React Flow helpers — `toFlow`, `fromFlow`, `portsForNode`, `summarize`
// — stay in `page.tsx`: they belong to the canvas, and the canvas is V2-3c-6.
export type {
  WfNode,
  WfSettings,
  WfEdge,
  Wf,
  WorkflowChainKind,
  WfTemplate,
  WfRunNodeEvent,
  WfRun,
} from "@/lib/workflows";
