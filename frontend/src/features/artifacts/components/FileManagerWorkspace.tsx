// FileManagerWorkspace.tsx — re-export barrel (V2-3f-4).
//
// The 3-pane file manager moved UP into the V2 layer
// (`components/v2/knowledge/artifacts-workspace.tsx`) so BOTH shells render
// ONE implementation: the V2 gallery (`components/v2/knowledge/artifacts.tsx`)
// and this feature's page. The preview-cap sentinel moved with the rules to
// `lib/artifacts.ts`. The public surface this module always exported is kept
// as re-exports so existing importers and tests do not change.
export { ArtifactsWorkspace as FileManagerWorkspace } from "@/components/v2/knowledge/artifacts-workspace";
export { tooLargeReason } from "@/lib/artifacts";
