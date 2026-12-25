// Models & Keys: the AI services the agents can use.
//
// First the ones that have a key, then a search over the several hundred others. A service
// opens to its keys and its models; both are read and drawn only then.
import * as React from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { ChatGPTSignInCard, KeyListItem, useApiKeySubmit, type KeyInfo } from "@/components/apikeys/index";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { AddKeyDialog } from "./models-dialogs";
import {
  MODELS_DESCRIPTION,
  modelsCensus,
  modelsContextLabel,
  modelsCostLabel,
  modelsEmptyCopy,
  modelsFilterProviders,
  modelsOfferCount,
  modelsOfferOrder,
  modelsProviderCountLabel,
  modelsProviderKeyEnv,
  modelsSortProviders,
  modelsSyncedMs,
  modelsSyncedToast,
  modelsSyncFailedToast,
  modelsTotalCount,
  type ModelsCatalog,
  type Provider,
} from "@/lib/models";

/** The most rows of one list that are drawn at a time. */
const WINDOW = 60;
/** A search that leaves this few services opens them: the answer is the models. */
const OPEN_HITS = 3;

const LIST = "divide-y divide-line-subtle border-y border-line-subtle";

export function ModelsV2() {
  const { toast } = useUI();
  const [data, setData] = React.useState<ModelsCatalog | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState<Record<string, boolean>>({});
  // 0 is the list as it is first shown.
  const [limit, setLimit] = React.useState(0);

  const reload = React.useCallback(async () => {
    setLoading(true);
    try {
      const d = await getJSON("/api/catalog");
      setData(d);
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

  async function sync() {
    setSyncing(true);
    try {
      const r = await postJSON("/api/catalog/sync", {});
      toast(modelsSyncedToast(r.provider_count, r.model_count), "success");
      await reload();
    } catch (e) {
      toast(modelsSyncFailedToast((e as Error).message), "error");
    } finally {
      setSyncing(false);
    }
  }

  const providers = React.useMemo(() => modelsSortProviders(data?.providers || []), [data]);
  const totalModels = React.useMemo(() => modelsTotalCount(providers), [providers]);
  const q = query.trim();
  const found = React.useMemo(() => modelsFilterProviders(providers, query), [providers, query]);
  const ready = providers.filter((p) => p.credentialed);
  const offers = React.useMemo(() => modelsOfferOrder(providers), [providers]);
  const listed = q ? found : offers;
  const shown = listed.slice(0, limit || (q ? WINDOW : modelsOfferCount(offers)));

  const updateButton = (
    <Button onClick={() => void sync()} disabled={syncing}>
      {syncing && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
      {syncing ? "Updating the list…" : "Update the list"}
    </Button>
  );

  // A service can stand in both lists while somebody searches; each opens by itself.
  const row = (list: "ready" | "others") => (p: Provider) => (
    <ProviderRow
      key={p.id}
      provider={p}
      open={open[`${list} ${p.id}`] ?? (list === "others" && q !== "" && found.length <= OPEN_HITS)}
      onToggle={(next) => setOpen((o) => ({ ...o, [`${list} ${p.id}`]: next }))}
      onChanged={() => void reload()}
    />
  );

  return (
    <Page
      title="Models & Keys"
      description={MODELS_DESCRIPTION}
      className="gap-section"
      actions={
        <Button variant="ghost" size="icon" onClick={() => void reload()} disabled={loading} title="Refresh" aria-label="Refresh">
          <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
        </Button>
      }
    >
      {err ? (
        <ErrorState title="The services could not be read" message={err} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingState label="Models" />
      ) : providers.length === 0 ? (
        <EmptyState {...modelsEmptyCopy("")} action={updateButton} />
      ) : (
        <>
          <Section title="Ready to use">
            {ready.length > 0 ? (
              <ul aria-label="Services with a key" className={LIST}>
                {ready.map(row("ready"))}
              </ul>
            ) : (
              <p className="max-w-prose text-sm text-ink-muted">
                None yet, so your agents cannot think. Add the key of a service below, or sign in with ChatGPT.
              </p>
            )}
            <div className="mt-field-gap">
              <ChatGPTSignInCard onChanged={() => void reload()} />
            </div>
          </Section>

          <Section
            title={q ? "Found" : ready.length > 0 ? "Add another service" : "Add a service"}
            aside={
              <SearchInput
                label="Search services and models"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setOpen({});
                  setLimit(0);
                }}
              />
            }
          >
            {listed.length === 0 ? (
              q ? (
                <EmptyState {...modelsEmptyCopy(query)} />
              ) : (
                <p className="text-sm text-ink-muted">Every service in the list has a key.</p>
              )
            ) : (
              <ul aria-label={q ? "Found services" : "Services without a key"} className={LIST}>
                {shown.map(row("others"))}
              </ul>
            )}
            {listed.length > shown.length && (
              <Button className="w-fit" onClick={() => setLimit(shown.length + WINDOW)}>
                Show more of the {listed.length - shown.length} others
              </Button>
            )}
          </Section>

          <div className="flex flex-wrap items-center gap-x-block gap-y-field-gap text-sm text-ink-muted">
            <p className="min-w-0 flex-1 basis-72">
              {modelsCensus(providers.length, totalModels, modelsSyncedMs(data.api_synced_at))}
            </p>
            {updateButton}
          </div>
        </>
      )}
    </Page>
  );
}

/** One service: its name and what it holds, and when it is open its keys and models. */
function ProviderRow({
  provider,
  open,
  onToggle,
  onChanged,
}: {
  provider: Provider;
  open: boolean;
  onToggle: (open: boolean) => void;
  onChanged: () => void;
}) {
  const [adding, setAdding] = React.useState(false);
  const name = provider.name || provider.id;
  const env = modelsProviderKeyEnv(provider);
  return (
    <li>
      <div className="flex items-center gap-inline">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onToggle(!open)}
          className="flex min-w-0 flex-1 items-center gap-field-gap rounded-control py-inline text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <ChevronRight
            className={cn("size-4 shrink-0 text-ink-muted transition-transform motion-reduce:transition-none", open && "rotate-90")}
            aria-hidden
          />
          <span className="min-w-0 truncate text-sm font-medium text-ink-primary">{name}</span>
          <span className="ml-auto shrink-0 pl-inline text-sm text-ink-muted">{modelsProviderCountLabel(provider)}</span>
        </button>
        {!provider.credentialed && env && (
          <Button size="sm" onClick={() => setAdding(true)} aria-label={`Add a key for ${name}`}>
            Add key
          </Button>
        )}
      </div>
      {open && <ProviderDetails provider={provider} onChanged={onChanged} />}
      {env && !provider.credentialed && adding && (
        <NewKey provider={name} env={env} first onClose={() => setAdding(false)} onChanged={onChanged} />
      )}
    </li>
  );
}

function ProviderDetails({ provider, onChanged }: { provider: Provider; onChanged: () => void }) {
  const env = modelsProviderKeyEnv(provider);
  const all = provider.models || [];
  const name = provider.name || provider.id;
  const [limit, setLimit] = React.useState(WINDOW);
  const models = all.slice(0, limit);
  return (
    <div className="flex flex-col gap-block pb-block pl-6">
      <p className="text-sm text-ink-muted">
        In settings it is called <code className="font-mono text-xs text-ink-secondary">{provider.id}</code>
        {provider.doc && /^https?:/.test(provider.doc) && (
          <>
            .{" "}
            <a href={provider.doc} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
              What {name} says about its models
            </a>
          </>
        )}
      </p>
      {env && <Keys provider={name} env={env} onChanged={onChanged} />}
      {models.length > 0 && (
        <div>
          <h3 className="mb-field-gap text-base font-semibold text-ink-primary">Models</h3>
          <Table caption={`The models of ${name}`}>
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell>Model</TableHeaderCell>
                <TableHeaderCell className="hidden w-40 lg:table-cell">Can also</TableHeaderCell>
                <TableHeaderCell className="hidden w-24 sm:table-cell" align="right">
                  Context
                </TableHeaderCell>
                <TableHeaderCell className="w-24" align="right">
                  Price in
                </TableHeaderCell>
                <TableHeaderCell className="w-24" align="right">
                  Price out
                </TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {models.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    {m.name && m.name !== m.id && <span className="block truncate text-ink-primary">{m.name}</span>}
                    <span className="block truncate font-mono text-xs text-ink-muted" title={m.id}>
                      {m.id}
                    </span>
                  </TableCell>
                  <TableCell className="hidden text-xs text-ink-muted lg:table-cell">
                    {[m.tool_call && "use tools", m.reasoning && "reason"].filter(Boolean).join(", ")}
                  </TableCell>
                  <TableCell align="right" className="hidden tabular-nums sm:table-cell">
                    {modelsContextLabel(m.context)}
                  </TableCell>
                  <TableCell align="right" className="tabular-nums">
                    {modelsCostLabel(m.cost_input_usd_per_mtok)}
                  </TableCell>
                  <TableCell align="right" className="tabular-nums">
                    {modelsCostLabel(m.cost_output_usd_per_mtok)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-field-gap text-xs text-ink-muted">Prices are for a million tokens. A dash means that none is known.</p>
          {all.length > models.length && (
            <Button size="sm" className="mt-field-gap" onClick={() => setLimit(limit + WINDOW)}>
              Show more of the {all.length - models.length} others
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The keys of one service. Several can be stored, and one of them is in use. */
function Keys({ provider, env, onChanged }: { provider: string; env: string; onChanged: () => void }) {
  const [keys, setKeys] = React.useState<KeyInfo[] | null>(null);
  const [err, setErr] = React.useState("");
  const [adding, setAdding] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const r = await getJSON("/api/provider/keys", { env });
      setKeys(r.keys || []);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [env]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const { activate, remove, busy } = useApiKeySubmit({
    provider: undefined,
    onSuccess: async () => {
      await load();
      onChanged();
    },
  });

  return (
    <div>
      <h3 className="text-base font-semibold text-ink-primary">Keys</h3>
      {err ? (
        <div className="mt-field-gap flex flex-wrap items-center gap-inline text-sm text-status-bad" role="alert">
          <span>The keys could not be read: {err}</span>
          <Button size="sm" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : keys === null ? (
        <p className="mt-field-gap text-sm text-ink-muted">Loading…</p>
      ) : keys.length === 0 ? (
        <p className="mt-field-gap text-sm text-ink-muted">No key is stored for {provider}.</p>
      ) : (
        <ul aria-label={`Keys of ${provider}`} className="divide-y divide-line-subtle">
          {keys.map((k) => (
            <KeyListItem
              key={k.label}
              keyInfo={k}
              busy={busy}
              onActivate={() => void activate(env, k.label)}
              onRemove={() => void remove(env, k.label)}
            />
          ))}
        </ul>
      )}
      {!err && keys !== null && (
        <Button size="sm" className="mt-field-gap" onClick={() => setAdding(true)}>
          {keys.length === 0 ? "Store a key" : "Store another key"}
        </Button>
      )}
      {adding && (
        <NewKey
          provider={provider}
          env={env}
          first={keys?.length === 0}
          onClose={() => setAdding(false)}
          onChanged={() => {
            void load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function NewKey({
  provider,
  env,
  first,
  onClose,
  onChanged,
}: {
  provider: string;
  env: string;
  first: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { add, busy } = useApiKeySubmit({ provider: undefined, onSuccess: onChanged });
  return (
    <AddKeyDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      provider={provider}
      env={env}
      first={first}
      busy={busy}
      onSubmit={(p) => add({ env, label: p.label, value: p.value, active: p.active })}
    />
  );
}
