// Mcp.tsx — re-exports the page, the rules and the types from this package's
// helpers + sub-components. Day 23 god file split carved the original
// 1000+ satır file into types.ts + page.tsx + this re-export; V2-3g-4 moved
// the rules and the types UP into `lib/mcp.ts`, so the barrel points there.

export { Mcp } from "./page";
export {
  CATEGORY_LABELS,
  CATALOG,
  serverNameOk,
  splitArgs,
  splitTools,
  parseEnv,
  parseHeaders,
  urlOk,
  transportOf,
  filterCatalog,
  mcpCatalogCats,
  mcpCatalogEmpty,
  mcpCensus,
  mcpAttachedBadge,
  mcpCommandLine,
  mcpAttachConfirm,
  mcpDetachConfirm,
  mcpRemoveConfirm,
  mcpAttachToast,
  mcpDetachToast,
  mcpRemoveToast,
  mcpEnableToast,
  mcpCreatedToast,
  mcpCatalogPrefill,
  mcpRegisterPayload,
} from "@/lib/mcp";
export type {
  MCPServer,
  CatalogCategory,
  CatalogEntry,
  McpConfirm,
  McpFormState,
} from "@/lib/mcp";
