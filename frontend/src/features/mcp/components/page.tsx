// page.tsx — mcp page + sub-components (extracted from Mcp.tsx). Day 23 god file split.
//
// V2-3g-4 moved the page's rules, view types, preset catalogue and register
// form UP into `lib/mcp.ts` and `components/v2/connect/mcp-dialogs.tsx` (R2:
// the V2 layer may not import a feature). Both shells read that one copy and
// open the same Radix dialog; this file is the legacy shell's markup.

import { useEffect, useState } from "react";
import { Plug, PlugZap, RefreshCw, Plus, X, Trash2, Power, PowerOff, Boxes, KeyRound } from "lucide-react";
import { getJSON, postAction, type WritePath, type NativeWritePath } from "@/app/api";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { useUI } from "@/components/ui/feedback";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import { Page } from "@/components/ui/page";
import { ErrorText } from "@/components/JsonView";
import { Disclosure } from "@/components/ui/disclosure";
import { Segmented } from "@/components/ui/segmented";
import { McpRegisterDialog } from "@/components/v2/connect/mcp-dialogs";
import {
  CATALOG,
  MCP_BADGE_AUTO_ATTACH,
  MCP_BADGE_LAZY,
  MCP_BADGE_LAZY_TITLE,
  MCP_BADGE_REGISTERED,
  MCP_CATALOG_ADDED_BADGE,
  MCP_CATALOG_BUTTON,
  MCP_CATALOG_FILTER_LABEL,
  MCP_CATALOG_HINT,
  MCP_CATALOG_NOTE,
  MCP_CATALOG_REMOTE_BADGE,
  MCP_CATALOG_SEARCH_LABEL,
  MCP_CATALOG_SEARCH_PLACEHOLDER,
  MCP_CATALOG_USE,
  MCP_DESCRIPTION,
  MCP_DETAILS_LABEL,
  MCP_EMPTY_HINT,
  MCP_EMPTY_TITLE,
  MCP_ENV_PREFIX,
  MCP_HEADERS_PREFIX,
  MCP_HOW_ATTACH,
  MCP_HOW_ATTACH_TITLE,
  MCP_NEEDS_PREFIX,
  MCP_REFRESH_LABEL,
  MCP_REGISTER_BUTTON,
  MCP_TOOLS_PREFIX,
  MCP_TOOLS_TITLE,
  filterCatalog,
  mcpAriaAttach,
  mcpAriaDetach,
  mcpAriaEnable,
  mcpAriaRemove,
  mcpAttachConfirm,
  mcpAttachToast,
  mcpAttachedBadge,
  mcpCatalogCats,
  mcpCatalogEmpty,
  mcpCatalogPrefill,
  mcpCensus,
  mcpCommandLine,
  mcpCreatedToast,
  mcpDetachConfirm,
  mcpDetachToast,
  mcpEnableTitle,
  mcpEnableToast,
  mcpRemoveConfirm,
  mcpRemoveToast,
  transportOf,
  type CatalogCategory,
  type CatalogEntry,
  type MCPServer,
  type McpConfirm,
  type McpFormState,
} from "@/lib/mcp";

const inputCls =
  "rounded-md border border-border bg-panel px-2 py-1 text-sm text-foreground outline-none focus-visible:border-accent";

// Mcp is the MCP self-install console (M797): register a Model Context
// Protocol server, attach it at runtime (its tools go live for every run as
// mcp_<name>_<tool> — no restart), detach (kill switch), flip auto-attach,
// remove. Every transition is journaled (mcp.*).
export function Mcp() {
  const ui = useUI();
  const [servers, setServers] = useState<MCPServer[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  // Pre-fill values for the register form when a catalog entry is picked (M897).
  const [prefill, setPrefill] = useState<McpFormState | undefined>(undefined);
  // Gallery filters (M912): category chip + free-text search over name/description.
  const [catFilter, setCatFilter] = useState<CatalogCategory | "all">("all");
  const [catQuery, setCatQuery] = useState("");
  const registered = new Set((servers || []).map((s) => s.name));

  function useCatalogEntry(e: CatalogEntry) {
    setPrefill(mcpCatalogPrefill(e));
    setShowCatalog(false);
    setShowForm(true);
  }

  async function reload() {
    setLoading(true);
    try {
      const d = await getJSON("/api/mcp");
      setServers(d.servers || []);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
    const t = setInterval(reload, 8000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(
    ref: string,
    path: WritePath | NativeWritePath,
    params?: Record<string, string>,
    opts?: { confirm?: McpConfirm; success?: (res: any) => string },
  ) {
    if (opts?.confirm && !(await ui.confirm(opts.confirm))) return;
    setBusy(ref);
    try {
      const res = await postAction(path, { ref, ...params });
      if (opts?.success) ui.toast(opts.success(res), "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const shown = filterCatalog(CATALOG, catFilter, catQuery);

  return (
    <Page
      icon={Plug}
      title={
        <span className="inline-flex items-center gap-2">
          MCP servers
          {servers && (
            <span className="text-xs font-normal text-muted">
              {mcpCensus(servers)}
            </span>
          )}
        </span>
      }
      description={MCP_DESCRIPTION}
      width="wide"
      mode="scroll"
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={reload} disabled={loading} aria-label={MCP_REFRESH_LABEL}>
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </Button>
          <Button
            size="sm"
            variant={showCatalog ? "default" : "ghost"}
            onClick={() => {
              setShowCatalog((v) => !v);
              setShowForm(false);
            }}
          >
            <Boxes className="h-3.5 w-3.5" /> {MCP_CATALOG_BUTTON}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setPrefill(undefined);
              setShowForm(true);
              setShowCatalog(false);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            {MCP_REGISTER_BUTTON}
          </Button>
        </>
      }
    >
      <Disclosure summary={<span className="text-xs font-medium text-muted">{MCP_HOW_ATTACH_TITLE}</span>}>
        <p className="px-2 text-xs text-muted">{MCP_HOW_ATTACH}</p>
      </Disclosure>

      {showCatalog && (
        <div className="rounded-lg border border-accent/30 bg-card p-3">
          <div className="mb-2 flex items-center gap-2 text-xs text-muted">
            <Boxes className="h-3.5 w-3.5 text-accent" />
            {MCP_CATALOG_HINT}
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <Segmented
              ariaLabel={MCP_CATALOG_FILTER_LABEL}
              className="flex-wrap gap-1.5"
              value={catFilter}
              onChange={setCatFilter}
              options={mcpCatalogCats(CATALOG).map((c) => ({
                value: c.id,
                label: c.label,
                count: c.id === "all" ? c.count : undefined,
              }))}
            />
            <input
              value={catQuery}
              onChange={(e) => setCatQuery(e.target.value)}
              placeholder={MCP_CATALOG_SEARCH_PLACEHOLDER}
              aria-label={MCP_CATALOG_SEARCH_LABEL}
              className={cn(inputCls, "ml-auto w-44 text-xs")}
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((e) => {
              const already = registered.has(e.name);
              return (
                <div key={e.name} className="flex flex-col rounded-md border border-border bg-panel/40 p-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm text-foreground">{e.name}</span>
                    {transportOf(e) === "http" && <Badge variant="default">{MCP_CATALOG_REMOTE_BADGE}</Badge>}
                    {already && <Badge variant="good">{MCP_CATALOG_ADDED_BADGE}</Badge>}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      disabled={already}
                      aria-label={`${MCP_CATALOG_USE} ${e.name}`}
                      onClick={() => useCatalogEntry(e)}
                    >
                      <Plus className="h-3.5 w-3.5" /> {MCP_CATALOG_USE}
                    </Button>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted" title={e.description}>{e.description}</p>
                  <p
                    className="mt-1 truncate font-mono text-xs text-muted/80"
                    title={e.url || `${e.command} ${e.args}`}
                  >
                    {e.url || `${e.command} ${e.args}`}
                  </p>
                  {e.needs && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-warn/90">
                      <KeyRound className="h-3 w-3" /> {MCP_NEEDS_PREFIX}{e.needs}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          {shown.length === 0 && (
            <p className="py-3 text-center text-xs text-muted">{mcpCatalogEmpty(catQuery)}</p>
          )}
          <p className="mt-2 text-xs text-muted/80">{MCP_CATALOG_NOTE}</p>
        </div>
      )}

      {showForm && (
        <McpRegisterDialog
          key={prefill?.name || "blank"}
          open
          onOpenChange={(next) => {
            if (!next) {
              setShowForm(false);
              setPrefill(undefined);
            }
          }}
          initial={prefill}
          onCreated={(name) => {
            setShowForm(false);
            setPrefill(undefined);
            ui.toast(mcpCreatedToast(name), "success");
            reload();
          }}
          onError={(msg) => ui.toast(msg, "error")}
        />
      )}

      {err && <ErrorText>{err}</ErrorText>}
      {!servers && !err && <SkeletonList count={3} />}
      {servers && servers.length === 0 && !showForm && (
        <EmptyState
          icon={Plug}
          title={MCP_EMPTY_TITLE}
          hint={MCP_EMPTY_HINT}
        />
      )}

      <ul className="space-y-2">
        {(servers || []).map((s) => (
          <li key={s.id} className={cn("glass rounded-xl border-l-2 p-3", s.attached ? "border-good/40" : "border-border")}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("shrink-0", s.attached ? "text-good" : "text-muted")}>
                {s.attached ? <PlugZap className="h-4 w-4" /> : <Plug className="h-4 w-4" />}
              </span>
              <span className="font-mono text-sm text-foreground">{s.name}</span>
              {s.transport === "http" && <Badge variant="default">{MCP_CATALOG_REMOTE_BADGE}</Badge>}
              {s.attached ? (
                <Badge variant="good">{mcpAttachedBadge(s.tool_count)}</Badge>
              ) : (
                <Badge variant="default">{MCP_BADGE_REGISTERED}</Badge>
              )}
              {s.enabled && <Badge variant="default">{MCP_BADGE_AUTO_ATTACH}</Badge>}
              {s.lazy && (
                <Badge variant="default" title={MCP_BADGE_LAZY_TITLE}>
                  {MCP_BADGE_LAZY}
                </Badge>
              )}
              <span className="ml-auto flex items-center gap-1">
                {!s.attached && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === s.name}
                    aria-label={mcpAriaAttach(s.name)}
                    onClick={() =>
                      act(s.name, "/api/mcp/attach", undefined, {
                        confirm: mcpAttachConfirm(s),
                        success: (res) => mcpAttachToast(s.name, res),
                      })
                    }
                  >
                    <PlugZap className="h-3.5 w-3.5" />
                  </Button>
                )}
                {s.attached && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === s.name}
                    aria-label={mcpAriaDetach(s.name)}
                    onClick={() =>
                      act(s.name, "/api/mcp/detach", undefined, {
                        confirm: mcpDetachConfirm(s.name),
                        success: () => mcpDetachToast(s.name),
                      })
                    }
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === s.name}
                  aria-label={mcpAriaEnable(s.name, s.enabled)}
                  title={mcpEnableTitle(s.enabled)}
                  onClick={() =>
                    act(s.name, "/api/mcp/enable", { enabled: s.enabled ? "false" : "true" }, {
                      success: () => mcpEnableToast(s.name, !s.enabled),
                    })
                  }
                >
                  {s.enabled ? <Power className="h-3.5 w-3.5" /> : <PowerOff className="h-3.5 w-3.5" />}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === s.name}
                  aria-label={mcpAriaRemove(s.name)}
                  onClick={() =>
                    act(s.name, "/api/mcp/remove", undefined, {
                      confirm: mcpRemoveConfirm(s.name),
                      success: () => mcpRemoveToast(s.name),
                    })
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </span>
            </div>
            <Disclosure
              className="mt-1"
              summary={<span className="text-[11px] font-medium text-muted">{MCP_DETAILS_LABEL}</span>}
            >
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                <span className="font-mono">{mcpCommandLine(s)}</span>
                {(s.env_keys || []).length > 0 && (
                  <span className="flex items-center gap-1 text-[11px]">
                    <KeyRound className="h-3 w-3" /> {MCP_ENV_PREFIX}{(s.env_keys || []).join(", ")}
                  </span>
                )}
                {(s.header_keys || []).length > 0 && (
                  <span className="flex items-center gap-1 text-[11px]">
                    <KeyRound className="h-3 w-3" /> {MCP_HEADERS_PREFIX}{(s.header_keys || []).join(", ")}
                  </span>
                )}
                {(s.tool_allow || []).length > 0 && (
                  <span className="text-xs" title={MCP_TOOLS_TITLE}>
                    {MCP_TOOLS_PREFIX}{(s.tool_allow || []).join(", ")}
                  </span>
                )}
              </div>
              {s.description && <div className="mt-1 text-xs text-muted">{s.description}</div>}
            </Disclosure>
          </li>
        ))}
      </ul>
    </Page>
  );
}
