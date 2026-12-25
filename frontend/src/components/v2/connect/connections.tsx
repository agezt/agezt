// Connections: everything AGEZT is connected to, on one page, and a second tab that makes an
// AI provider ready.
//
// The first tab only tells and links: each kind of connection has its own page. It reads all
// four at once and shows them only when all four answered, so that a list that could not be
// read is never taken for an empty one.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { ViewTabPanel, ViewTabs } from "@/components/ui/v2/tabs";
import { goToView } from "@/lib/nav";
import { CustomProviderDialog, ProviderKeyDialog } from "./connections-dialogs";
import {
  CONNECTIONS_DESCRIPTION,
  connectionConnectedToast,
  connectionErrorToast,
  connectionFilter,
  connectionKeyedProviders,
  connectionKeylessPayload,
  connectionKeylessProviders,
  connectionNames,
  connectionOrder,
  connectionProblems,
  connectionSections,
  type ConnectionChannel,
  type ConnectionMcp,
  type ConnectionNode,
  type ConnectionProvider,
  type ConnectionSection,
} from "@/lib/connections";

const LIST = "divide-y divide-line-subtle border-y border-line-subtle";
/** How many providers stand there first, and how many each "Show more" adds. The list has
 *  more than three hundred; the ones with a key and the well-known ones come first. */
const FIRST = 12;
const MORE = 30;

export function ConnectionsV2() {
  const [tab, setTab] = React.useState("status");
  const [round, setRound] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  return (
    <Page
      title="Connections"
      description={CONNECTIONS_DESCRIPTION}
      actions={
        <Button variant="ghost" size="icon" onClick={() => setRound((n) => n + 1)} disabled={busy} title="Refresh" aria-label="Refresh">
          <RefreshCw className={busy ? "animate-spin motion-reduce:animate-none" : undefined} />
        </Button>
      }
    >
      <ViewTabs
        value={tab}
        items={[
          { id: "status", label: "Overview" },
          { id: "keys", label: "Add a provider" },
        ]}
        onValueChange={setTab}
        label="Connections"
      >
        <ViewTabPanel value="status">
          <Overview round={round} onBusy={setBusy} onAddProvider={() => setTab("keys")} />
        </ViewTabPanel>
        <ViewTabPanel value="keys">
          <Providers round={round} onBusy={setBusy} />
        </ViewTabPanel>
      </ViewTabs>
    </Page>
  );
}

interface TabProps {
  /** Changes when the person asks to read again. */
  round: number;
  onBusy: (busy: boolean) => void;
}

function Overview({ round, onBusy, onAddProvider }: TabProps & { onAddProvider: () => void }) {
  const [data, setData] = React.useState<{
    providers: ConnectionProvider[];
    channels: ConnectionChannel[];
    servers: ConnectionMcp[];
    nodes: ConnectionNode[];
  } | null>(null);
  const [err, setErr] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    onBusy(true);
    try {
      const [cat, ch, mcp, nodes] = await Promise.all([
        getJSON("/api/catalog"),
        getJSON("/api/channels"),
        getJSON("/api/mcp"),
        getJSON("/api/nodes"),
      ]);
      setData({
        providers: cat.providers || [],
        channels: ch.channels || [],
        servers: mcp.servers || [],
        nodes: nodes.nodes || [],
      });
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      onBusy(false);
    }
  }, [onBusy]);

  React.useEffect(() => {
    void load();
  }, [load, round]);

  if (err) return <ErrorState title="The connections could not be read" message={err} onRetry={() => void load()} />;
  if (!data) return <LoadingState label="Connections" />;
  return (
    <ul aria-label="Connections" className={LIST}>
      {connectionSections(data).map((s) => (
        <li key={s.id}>
          <Kind section={s} onAction={() => (s.target === "keys" ? onAddProvider() : goToView(s.target))} />
        </li>
      ))}
    </ul>
  );
}

function Kind({ section: s, onAction }: { section: ConnectionSection; onAction: () => void }) {
  return (
    <section aria-label={s.title} className="flex flex-wrap items-start gap-x-block gap-y-field-gap py-block">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="text-lg font-semibold text-ink-primary">
          {s.title}
          {s.connected > 0 && <span className="ml-field-gap font-normal tabular-nums text-ink-muted">{s.connected}</span>}
        </h2>
        <p className="max-w-prose break-words text-sm text-ink-secondary">{connectionNames(s.items) || s.emptyHint}</p>
        {connectionProblems(s.items).map((p) => (
          <p key={p.key} className="mt-1 max-w-prose break-words text-sm text-status-warn">
            {p.text}
          </p>
        ))}
      </div>
      <Button size="sm" onClick={onAction}>
        {s.actionLabel}
      </Button>
    </section>
  );
}

function Providers({ round, onBusy }: TabProps) {
  const { toast } = useUI();
  const [providers, setProviders] = React.useState<ConnectionProvider[] | null>(null);
  const [err, setErr] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [limit, setLimit] = React.useState(FIRST);
  const [connecting, setConnecting] = React.useState("");
  const [form, setForm] = React.useState<ConnectionProvider | "custom" | null>(null);

  const load = React.useCallback(async () => {
    onBusy(true);
    try {
      const r = await getJSON("/api/catalog");
      setProviders(r.providers || []);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      onBusy(false);
    }
  }, [onBusy]);

  React.useEffect(() => {
    void load();
  }, [load, round]);

  async function connect(p: ConnectionProvider) {
    const name = p.name || p.id;
    setConnecting(p.id);
    try {
      await postJSON("/api/provider/connect", connectionKeylessPayload(p));
      toast(connectionConnectedToast(name, false), "success");
      await load();
    } catch (e) {
      toast(connectionErrorToast(name, (e as Error).message), "error");
    } finally {
      setConnecting("");
    }
  }

  const found = React.useMemo(() => connectionFilter(providers, query), [providers, query]);
  const local = connectionKeylessProviders(found);
  const keyed = React.useMemo(() => connectionOrder(connectionKeyedProviders(found)), [found]);

  if (err) return <ErrorState title="The providers could not be read" message={err} onRetry={() => void load()} />;
  if (!providers) return <LoadingState label="Providers" />;
  return (
    <div className="flex flex-col gap-section pt-field-gap">
      <SearchInput
        label="Search providers"
        placeholder={`Search ${providers.length} providers`}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(FIRST);
        }}
      />
      {found.length === 0 && (
        <p className="text-sm text-ink-muted">
          {query.trim() ? `No provider matches “${query.trim()}”.` : "The list of providers is empty."}
        </p>
      )}
      {keyed.length > 0 && (
        <Section title="Services that need a key">
          <ul aria-label="Services that need a key" className={LIST}>
            {keyed.slice(0, limit).map((p) => (
              <Provider key={p.id} provider={p} fact={p.credentialed ? "Has a key" : undefined}>
                <Button size="sm" onClick={() => setForm(p)} aria-label={`${p.credentialed ? "Replace the key of" : "Add a key for"} ${p.name || p.id}`}>
                  {p.credentialed ? "Replace key" : "Add key"}
                </Button>
              </Provider>
            ))}
          </ul>
          {keyed.length > limit && (
            <Button className="w-fit" onClick={() => setLimit(limit + MORE)}>
              Show more of the {keyed.length - limit} others
            </Button>
          )}
        </Section>
      )}
      {local.length > 0 && (
        <Section title="Services that need no key">
          <ul aria-label="Services that need no key" className={LIST}>
            {local.map((p) => (
              <Provider key={p.id} provider={p} fact={p.api || undefined}>
                <Button
                  size="sm"
                  disabled={connecting === p.id}
                  onClick={() => void connect(p)}
                  aria-label={`${p.credentialed ? "Connect again to" : "Connect to"} ${p.name || p.id}`}
                >
                  {p.credentialed ? "Connect again" : "Connect"}
                </Button>
              </Provider>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Not in the list">
        <p className="-mt-field-gap max-w-prose text-sm text-ink-muted">Any service that speaks like OpenAI or Anthropic works too.</p>
        <Button className="w-fit" onClick={() => setForm("custom")}>
          Add another service
        </Button>
      </Section>

      {form === "custom" ? (
        <CustomProviderDialog onClose={() => setForm(null)} onSaved={() => void load()} />
      ) : (
        form && <ProviderKeyDialog key={form.id} provider={form} onClose={() => setForm(null)} onSaved={() => void load()} />
      )}
    </div>
  );
}

function Provider({ provider: p, fact, children }: { provider: ConnectionProvider; fact?: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-inline py-row-gap">
      <div className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink-primary">{p.name || p.id}</span>
        {fact && <span className="block truncate text-xs text-ink-muted">{fact}</span>}
      </div>
      {children}
    </li>
  );
}
