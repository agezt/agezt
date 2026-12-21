// V2 MCP Servers — Connect › Integrations › MCP Servers (V2-3g-4).
//
// WHY THIS EXISTS
//
// MCP Servers is the self-install Model Context Protocol console: the servers
// the daemon knows (attached or only registered), each with its transport and
// launch line, a details block (env / header names, the tool allowlist), the
// attach / detach / auto-attach / remove actions, a ~40-entry preset catalogue
// that prefills the register form, and the register form itself. The legacy
// page answered with glass cards, a hand-rolled `McpModal` + inline
// `NewServerForm`, a legacy `<Segmented>` filter and every rule copied inline.
//
// This is the same contract on the V2 layer:
//
//   - the census ("N server(s) · M attached") is the page subtitle;
//   - the servers are one TABLE — name, state badges (attached with its tool
//     count / registered, auto-attach, lazy), transport, launch line — with the
//     actions on the row and the details under it;
//   - the attach / detach / remove asks and the enable / disable toggle keep
//     their one confirm ask and their own toasts;
//   - the preset catalogue is a section of its own: category FilterChips with
//     counts, a search box, the cards with "added" / "remote" badges and Use;
//   - the register form is the shared Radix dialog `./mcp-dialogs`, written
//     ONCE and opened by BOTH this surface and the legacy page — the legacy
//     modal is gone;
//   - a failed read is an `ErrorState` with a retry, the first load is the
//     shared `LoadingState`, an empty registry is the shared `EmptyState`.
//
// The rules moved UP to `lib/mcp.ts` (R2) and the legacy page reads the same
// copy: the name / URL / args / tools / env / header rules, the preset
// catalogue and its filter, the census, the command line, the asks and the
// toasts.
import * as React from "react";
import {
  Boxes,
  ChevronDown,
  KeyRound,
  Plug,
  PlugZap,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON, postAction } from "@/app/api";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/v2/controls";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { McpRegisterDialog } from "./mcp-dialogs";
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
  MCP_LIST_LABEL,
  MCP_NEEDS_PREFIX,
  MCP_REFRESH_LABEL,
  MCP_REGISTER_BUTTON,
  MCP_TITLE,
  MCP_TOOLS_PREFIX,
  MCP_TOOLS_TITLE,
  MCP_TRANSPORT_STDIO,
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
  type McpFormState,
} from "@/lib/mcp";

const SEARCH_CLASS =
  "h-7 w-52 rounded-control border border-line-control bg-surface-inset px-field-gap text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

type McpActionPath = "/api/mcp/attach" | "/api/mcp/detach" | "/api/mcp/enable" | "/api/mcp/remove";

export function McpV2() {
  const { toast, confirm } = useUI();
  const [servers, setServers] = React.useState<MCPServer[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [showCatalog, setShowCatalog] = React.useState(false);
  const [showForm, setShowForm] = React.useState(false);
  const [prefill, setPrefill] = React.useState<McpFormState | undefined>(undefined);
  const [catFilter, setCatFilter] = React.useState<CatalogCategory | "all">("all");
  const [catQuery, setCatQuery] = React.useState("");
  const [openDetails, setOpenDetails] = React.useState("");

  const reload = React.useCallback(async () => {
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
  }, []);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  async function act(
    ref: string,
    path: McpActionPath,
    params?: Record<string, string>,
    opts?: { confirm?: ReturnType<typeof mcpAttachConfirm>; success?: (res: unknown) => string },
  ) {
    if (opts?.confirm && !(await confirm(opts.confirm))) return;
    setBusy(ref);
    try {
      const res = await postAction(path, { ref, ...params });
      if (opts?.success) toast(opts.success(res), "success");
      await reload();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  function useCatalogEntry(e: CatalogEntry) {
    setPrefill(mcpCatalogPrefill(e));
    setShowCatalog(false);
    setShowForm(true);
  }

  function openBlank() {
    setPrefill(undefined);
    setShowCatalog(false);
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setPrefill(undefined);
  }

  const registered = new Set((servers || []).map((s) => s.name));
  const shown = filterCatalog(CATALOG, catFilter, catQuery);

  return (
    <Page
      icon={Plug}
      title="MCP Servers"
      description={servers ? mcpCensus(servers) : MCP_DESCRIPTION}
      width="wide"
      actions={
        <>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void reload()}
            disabled={loading}
            aria-label={MCP_REFRESH_LABEL}
            title={MCP_REFRESH_LABEL}
          >
            <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
          </Button>
          <Button
            variant={showCatalog ? "primary" : "secondary"}
            size="sm"
            onClick={() => {
              setShowCatalog((v) => !v);
              setShowForm(false);
            }}
          >
            <Boxes className="size-3.5" /> {MCP_CATALOG_BUTTON}
          </Button>
          <Button variant="primary" size="sm" onClick={openBlank}>
            <Plus className="size-3.5" /> {MCP_REGISTER_BUTTON}
          </Button>
        </>
      }
    >
      <Accordion
        type="single"
        collapsible
        className="rounded-control border border-line-subtle bg-surface-raised px-inline"
      >
        <AccordionItem value="how" className="border-b-0">
          <AccordionTrigger className="text-xs">{MCP_HOW_ATTACH_TITLE}</AccordionTrigger>
          <AccordionContent>
            <p className="text-xs text-ink-muted">{MCP_HOW_ATTACH}</p>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {showCatalog && (
        <section
          aria-label={MCP_CATALOG_BUTTON}
          className="flex flex-col gap-block rounded-control border border-accent/30 bg-surface-raised p-section"
        >
          <p className="text-xs text-ink-muted">{MCP_CATALOG_HINT}</p>
          <div className="flex flex-wrap items-center gap-row-gap">
            <FilterChips
              ariaLabel={MCP_CATALOG_FILTER_LABEL}
              value={catFilter}
              onChange={setCatFilter}
              items={mcpCatalogCats(CATALOG).map((c) => ({
                id: c.id,
                label: c.label,
                count: c.count,
              }))}
            />
            <input
              value={catQuery}
              onChange={(e) => setCatQuery(e.target.value)}
              placeholder={MCP_CATALOG_SEARCH_PLACEHOLDER}
              aria-label={MCP_CATALOG_SEARCH_LABEL}
              className={cn(SEARCH_CLASS, "ml-auto")}
            />
          </div>
          <ul aria-label={MCP_CATALOG_BUTTON} className="grid gap-row-gap sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((e) => {
              const already = registered.has(e.name);
              return (
                <li
                  key={e.name}
                  className="flex flex-col gap-field-gap rounded-control border border-line-subtle bg-surface-sunken p-row-gap"
                >
                  <div className="flex items-center gap-row-gap">
                    <span className="font-mono text-sm text-ink-primary">{e.name}</span>
                    {transportOf(e) === "http" && (
                      <Badge tone="accent">{MCP_CATALOG_REMOTE_BADGE}</Badge>
                    )}
                    {already && <Badge tone="good">{MCP_CATALOG_ADDED_BADGE}</Badge>}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-auto"
                      disabled={already}
                      aria-label={`${MCP_CATALOG_USE} ${e.name}`}
                      onClick={() => useCatalogEntry(e)}
                    >
                      <Plus className="size-3.5" /> {MCP_CATALOG_USE}
                    </Button>
                  </div>
                  <p className="line-clamp-2 text-xs text-ink-muted" title={e.description}>
                    {e.description}
                  </p>
                  <p
                    className="truncate font-mono text-xs text-ink-muted"
                    title={e.url || `${e.command} ${e.args}`}
                  >
                    {e.url || `${e.command} ${e.args}`}
                  </p>
                  {e.needs && (
                    <p className="flex items-center gap-field-gap text-xs text-status-warn">
                      <KeyRound className="size-3" /> {MCP_NEEDS_PREFIX}
                      {e.needs}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {shown.length === 0 && (
            <p className="py-block text-center text-xs text-ink-muted">
              {mcpCatalogEmpty(catQuery)}
            </p>
          )}
          <p className="text-xs text-ink-muted">{MCP_CATALOG_NOTE}</p>
        </section>
      )}

      {err ? (
        <ErrorState message={err} onRetry={() => void reload()} />
      ) : servers === null ? (
        <LoadingState label={MCP_TITLE} />
      ) : servers.length === 0 && !showForm ? (
        <EmptyState icon={Plug} title={MCP_EMPTY_TITLE} description={MCP_EMPTY_HINT} />
      ) : servers.length === 0 ? (
        <EmptyState icon={Plug} title={MCP_EMPTY_TITLE} description={MCP_EMPTY_HINT} />
      ) : (
        <Table caption={MCP_LIST_LABEL}>
          <TableHead>
            <TableHeaderRow>
              <TableHeaderCell className="w-[26%]">Server</TableHeaderCell>
              <TableHeaderCell className="w-[22%]">State</TableHeaderCell>
              <TableHeaderCell className="w-[12%]">Transport</TableHeaderCell>
              <TableHeaderCell className="w-[18%]">Command</TableHeaderCell>
              <TableHeaderCell align="right" className="w-[22%]">
                Actions
              </TableHeaderCell>
            </TableHeaderRow>
          </TableHead>
          <TableBody>
            {servers.map((s) => {
              const open = openDetails === s.id;
              return (
                <React.Fragment key={s.id}>
                  <TableRow>
                    <TableCell>
                      <div className="flex items-center gap-field-gap">
                        <span className={s.attached ? "text-status-good" : "text-ink-muted"}>
                          {s.attached ? (
                            <PlugZap className="size-4" />
                          ) : (
                            <Plug className="size-4" />
                          )}
                        </span>
                        <span className="truncate font-mono text-sm text-ink-primary">
                          {s.name}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-field-gap">
                        {s.attached ? (
                          <Badge tone="good">{mcpAttachedBadge(s.tool_count)}</Badge>
                        ) : (
                          <Badge>{MCP_BADGE_REGISTERED}</Badge>
                        )}
                        {s.enabled && <Badge>{MCP_BADGE_AUTO_ATTACH}</Badge>}
                        {s.lazy && (
                          <Badge title={MCP_BADGE_LAZY_TITLE}>{MCP_BADGE_LAZY}</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {s.transport === "http" ? (
                        <Badge tone="accent">{MCP_CATALOG_REMOTE_BADGE}</Badge>
                      ) : (
                        <span className="text-xs text-ink-muted">{MCP_TRANSPORT_STDIO}</span>
                      )}
                    </TableCell>
                    <TableCell mono>
                      <span className="block truncate" title={mcpCommandLine(s)}>
                        {mcpCommandLine(s)}
                      </span>
                    </TableCell>
                    <TableCell align="right">
                      <div className="flex items-center justify-end gap-field-gap">
                        {!s.attached && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy === s.name}
                            aria-label={mcpAriaAttach(s.name)}
                            onClick={() =>
                              void act(s.name, "/api/mcp/attach", undefined, {
                                confirm: mcpAttachConfirm(s),
                                success: (res) => mcpAttachToast(s.name, res),
                              })
                            }
                          >
                            <PlugZap className="size-3.5" />
                          </Button>
                        )}
                        {s.attached && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy === s.name}
                            aria-label={mcpAriaDetach(s.name)}
                            onClick={() =>
                              void act(s.name, "/api/mcp/detach", undefined, {
                                confirm: mcpDetachConfirm(s.name),
                                success: () => mcpDetachToast(s.name),
                              })
                            }
                          >
                            <X className="size-3.5" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy === s.name}
                          aria-label={mcpAriaEnable(s.name, s.enabled)}
                          title={mcpEnableTitle(s.enabled)}
                          onClick={() =>
                            void act(
                              s.name,
                              "/api/mcp/enable",
                              { enabled: s.enabled ? "false" : "true" },
                              { success: () => mcpEnableToast(s.name, !s.enabled) },
                            )
                          }
                        >
                          {s.enabled ? (
                            <Power className="size-3.5" />
                          ) : (
                            <PowerOff className="size-3.5" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy === s.name}
                          aria-label={mcpAriaRemove(s.name)}
                          onClick={() =>
                            void act(s.name, "/api/mcp/remove", undefined, {
                              confirm: mcpRemoveConfirm(s.name),
                              success: () => mcpRemoveToast(s.name),
                            })
                          }
                        >
                          <Trash2 className="size-3.5 text-status-bad" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={open}
                          aria-label={`${MCP_DETAILS_LABEL} ${s.name}`}
                          onClick={() => setOpenDetails(open ? "" : s.id)}
                        >
                          <ChevronDown
                            className={cn("size-3.5", open && "rotate-180")}
                          />{" "}
                          {MCP_DETAILS_LABEL}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  {open && (
                    <TableRow>
                      <TableCell colSpan={5}>
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap gap-x-block gap-y-1 text-xs text-ink-muted">
                            <span className="font-mono">{mcpCommandLine(s)}</span>
                            {(s.env_keys || []).length > 0 && (
                              <span className="flex items-center gap-field-gap text-[11px]">
                                <KeyRound className="size-3" /> {MCP_ENV_PREFIX}
                                {(s.env_keys || []).join(", ")}
                              </span>
                            )}
                            {(s.header_keys || []).length > 0 && (
                              <span className="flex items-center gap-field-gap text-[11px]">
                                <KeyRound className="size-3" /> {MCP_HEADERS_PREFIX}
                                {(s.header_keys || []).join(", ")}
                              </span>
                            )}
                            {(s.tool_allow || []).length > 0 && (
                              <span className="text-xs" title={MCP_TOOLS_TITLE}>
                                {MCP_TOOLS_PREFIX}
                                {(s.tool_allow || []).join(", ")}
                              </span>
                            )}
                          </div>
                          {s.description && (
                            <p className="text-xs text-ink-muted">{s.description}</p>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </React.Fragment>
              );
            })}
          </TableBody>
        </Table>
      )}

      {showForm && (
        <McpRegisterDialog
          key={prefill?.name || "blank"}
          open
          onOpenChange={(next) => {
            if (!next) closeForm();
          }}
          initial={prefill}
          onCreated={(name) => {
            closeForm();
            toast(mcpCreatedToast(name), "success");
            void reload();
          }}
          onError={(msg) => toast(msg, "error")}
        />
      )}
    </Page>
  );
}
