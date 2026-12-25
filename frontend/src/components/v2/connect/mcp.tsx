// MCP servers: programs and services that give the agents more tools.
//
// Yours come first, each with one button that turns it on or off. Below is a list of known
// servers; choosing one opens the form filled in, so that a person adds only a key or a folder.
import * as React from "react";
import { Plus, RefreshCw } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Label, Switch } from "@/components/ui/v2/controls";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { McpRegisterDialog } from "./mcp-dialogs";
import {
  CATALOG,
  MCP_CATALOG_FILTER_LABEL,
  MCP_CATALOG_HINT,
  MCP_DESCRIPTION,
  filterCatalog,
  mcpAttachConfirm,
  mcpAttachToast,
  mcpCatalogCats,
  mcpCatalogEmpty,
  mcpCatalogPrefill,
  mcpCommandLine,
  mcpCreatedToast,
  mcpDetachConfirm,
  mcpDetachToast,
  mcpEnableToast,
  mcpRemoveConfirm,
  mcpRemoveToast,
  mcpToolsLabel,
  type CatalogCategory,
  type McpConfirm,
  type McpFormState,
  type MCPServer,
} from "@/lib/mcp";

type Act = (
  path: Parameters<typeof postAction>[0],
  params: Record<string, string>,
  ok: (res: unknown) => string,
  ask?: McpConfirm,
) => Promise<void>;

export function McpV2() {
  const { toast, confirm } = useUI();
  const [servers, setServers] = React.useState<MCPServer[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [openName, setOpenName] = React.useState("");
  const [form, setForm] = React.useState<{ initial?: McpFormState } | null>(null);

  const reload = React.useCallback(async () => {
    setLoading(true);
    try {
      const r = await getJSON("/api/mcp");
      setServers(r.servers || []);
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

  const act: Act = async (path, params, ok, ask) => {
    if (ask && !(await confirm(ask))) return;
    try {
      const res = await postAction(path, params);
      toast(ok(res), "success");
      void reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <Page
      title="MCP Servers"
      description={MCP_DESCRIPTION}
      className="gap-section"
      actions={
        <>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void reload()}
            disabled={loading}
            title="Refresh"
            aria-label="Refresh"
          >
            <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
          </Button>
          <Button variant="primary" onClick={() => setForm({})}>
            <Plus className="size-4" /> Add your own
          </Button>
        </>
      }
    >
      {err ? (
        <ErrorState title="The MCP servers could not be read" message={err} onRetry={() => void reload()} />
      ) : servers === null ? (
        <LoadingState label="MCP Servers" />
      ) : (
        <>
          {servers.length > 0 && (
            <Section title="Your servers">
              <ul aria-label="Your servers" className="divide-y divide-line-subtle border-y border-line-subtle">
                {servers.map((s) => (
                  <li key={s.id}>
                    <Server
                      server={s}
                      open={openName === s.name}
                      onToggle={() => setOpenName(openName === s.name ? "" : s.name)}
                      act={act}
                    />
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Known
            title={servers.length > 0 ? "Add another" : "Choose a server to start with"}
            added={new Set(servers.map((s) => s.name))}
            onChoose={(initial) => setForm({ initial })}
          />
        </>
      )}

      {form && (
        <McpRegisterDialog
          key={form.initial?.name ?? "new"}
          open
          onOpenChange={(next) => {
            if (!next) setForm(null);
          }}
          initial={form.initial}
          onCreated={(name) => {
            setForm(null);
            toast(mcpCreatedToast(name), "success");
            void reload();
          }}
          onError={(message) => toast(message, "error")}
        />
      )}
    </Page>
  );
}

/** One server: its name, how many tools it gives, the switch, and its settings when opened. */
function Server({
  server: s,
  open,
  onToggle,
  act,
}: {
  server: MCPServer;
  open: boolean;
  onToggle: () => void;
  act: Act;
}) {
  const tools = mcpToolsLabel(s);
  const line = mcpCommandLine(s);
  const switchId = `mcp-start-${s.id}`;
  return (
    <section aria-label={s.name} className="py-inline">
      <div className="flex flex-wrap items-start gap-x-inline gap-y-field-gap">
        <div className="min-w-0 flex-1 basis-60">
          <div className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
            <h3 className="break-words text-base font-semibold text-ink-primary">{s.name}</h3>
            {s.attached ? tools && <span className="text-sm text-ink-muted">{tools}</span> : <Badge>Off</Badge>}
          </div>
          <p className="break-words text-sm text-ink-muted">{s.description || line}</p>
        </div>
        <div className="flex items-center gap-field-gap">
          {s.attached ? (
            <Button
              size="sm"
              aria-label={`Turn off ${s.name}`}
              onClick={() =>
                void act("/api/mcp/detach", { ref: s.name }, () => mcpDetachToast(s.name), mcpDetachConfirm(s.name))
              }
            >
              Turn off
            </Button>
          ) : (
            <Button
              size="sm"
              aria-label={`Turn on ${s.name}`}
              onClick={() =>
                void act("/api/mcp/attach", { ref: s.name }, (r) => mcpAttachToast(s.name, r), mcpAttachConfirm(s))
              }
            >
              Turn on
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onToggle} aria-expanded={open} aria-label={`Settings of ${s.name}`}>
            {open ? "Close" : "Settings"}
          </Button>
        </div>
      </div>
      {open && (
        <div className="mt-inline flex flex-col gap-inline rounded-xl bg-surface-sunken p-block">
          <div className="flex items-center gap-row-gap">
            <Switch
              id={switchId}
              checked={!!s.enabled}
              onCheckedChange={(next) =>
                void act("/api/mcp/enable", { ref: s.name, enabled: next ? "true" : "false" }, () =>
                  mcpEnableToast(s.name, next),
                )
              }
            />
            <Label htmlFor={switchId}>Turn on when AGEZT starts</Label>
          </div>
          <dl className="grid gap-x-block gap-y-field-gap text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
            <Fact label={s.transport === "http" ? "Address" : "Command"} code>
              {line}
            </Fact>
            {(s.env_keys?.length ?? 0) > 0 && (
              <Fact label="Settings it was given" code>
                {s.env_keys!.join(", ")}
              </Fact>
            )}
            {(s.header_keys?.length ?? 0) > 0 && (
              <Fact label="Headers sent to it" code>
                {s.header_keys!.join(", ")}
              </Fact>
            )}
            {(s.tool_allow?.length ?? 0) > 0 && (
              <Fact label="Only these tools" code>
                {s.tool_allow!.join(", ")}
              </Fact>
            )}
            {s.lazy && <Fact label="Tools">Offered to agents as one tool, to keep their list short</Fact>}
          </dl>
          <div>
            <Button
              variant="danger"
              size="sm"
              aria-label={`Remove ${s.name}`}
              onClick={() =>
                void act("/api/mcp/remove", { ref: s.name }, () => mcpRemoveToast(s.name), mcpRemoveConfirm(s.name))
              }
            >
              Remove
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function Fact({ label, code, children }: { label: string; code?: boolean; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className={code ? "break-all font-mono text-xs leading-5 text-ink-secondary" : "text-ink-secondary"}>{children}</dd>
    </>
  );
}

/** Known servers to choose from. */
function Known({
  title,
  added,
  onChoose,
}: {
  title: string;
  added: Set<string>;
  onChoose: (initial: McpFormState) => void;
}) {
  const [cat, setCat] = React.useState<CatalogCategory | "all">("all");
  const [query, setQuery] = React.useState("");
  const cats = React.useMemo(() => mcpCatalogCats(CATALOG), []);
  const shown = filterCatalog(CATALOG, cat, query);
  return (
    <Section
      title={title}
      aside={
        <SearchInput
          label="Search servers"
          placeholder={`Search ${CATALOG.length} servers`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      }
    >
      <FilterChips items={cats} value={cat} onChange={setCat} ariaLabel={MCP_CATALOG_FILTER_LABEL} />
      {shown.length === 0 ? (
        <p className="text-sm text-ink-muted">{mcpCatalogEmpty(query)}</p>
      ) : (
        <ul aria-label="Known servers" className="grid gap-field-gap sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((e) => {
            const have = added.has(e.name);
            return (
              <li key={e.name}>
                <button
                  type="button"
                  disabled={have}
                  onClick={() => onChoose(mcpCatalogPrefill(e))}
                  aria-label={`Add ${e.name}`}
                  className="flex h-full w-full flex-col gap-1 rounded-xl border border-line-subtle bg-surface-raised px-inline py-row-gap text-left outline-none transition-colors enabled:hover:border-line-control focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-default disabled:bg-transparent"
                >
                  <span className="flex w-full items-baseline justify-between gap-row-gap">
                    <span className="text-sm font-medium text-ink-primary">{e.name}</span>
                    {have && <span className="text-xs text-ink-muted">Added</span>}
                  </span>
                  <span className="text-xs text-ink-muted">
                    {e.description}
                    {e.needs && !have && <span className="block text-ink-secondary">Needs {e.needs}.</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="max-w-prose text-xs text-ink-muted">{MCP_CATALOG_HINT}</p>
    </Section>
  );
}
