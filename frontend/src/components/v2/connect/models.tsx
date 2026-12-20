// V2 Models & Keys — Connect › Providers & Models (V2-3g-1), the first cut of
// the Connect section.
//
// WHY THIS EXISTS
//
// Models & Keys is the catalog browser: the providers and models the daemon
// knows (synced from models.dev), whether each provider is keyed, the keys
// stored per provider env var (store many, pick active), and the one-click
// Sync that refreshes the catalog. The legacy page answered with a stack of
// glass cards, a collapsed `<button>` per provider that expanded into a
// hand-styled native `<table>`, the shared `ApiKeyField` inside a hand-rolled
// `ModelsModal`, and a `SkeletonList` / `ErrorText` pair — none of which the
// V2 layer may reuse.
//
// This is the same contract on the V2 layer:
//
//   - the catalog census ("N providers · M models · synced … from models.dev")
//     is the page subtitle, NOT a tile row: a sync timestamp in the 2xl tile
//     face wrapped onto three lines and became the loudest thing on a page
//     about providers (the legacy page made the same call);
//   - the providers are one TABLE — name and id, the keyed/no-key badge, and
//     the model count — keyed providers first, each row expanding its own API
//     keys and its own model table (Context, In/Out $/M, Caps);
//   - the keys for one env var are the shared `KeyListItem` rows; adding a key
//     opens the shared Radix dialog (`./models-dialogs`), which the legacy
//     page opens too — the hand-rolled modal is gone;
//   - the ChatGPT sign-in card is the shared `ChatGPTSignInCard` (one
//     implementation, both shells);
//   - a failed read is an `ErrorState` with a retry, the first load is the
//     shared `LoadingState`, an empty catalog or an empty search is the shared
//     `EmptyState`.
//
// The rules moved UP to `lib/models.ts` (R2) and the legacy page reads the
// same copy: the ordering (keyed first, then by name), the filter (a provider
// matching by id/name stays whole, otherwise only its matching models), the
// counts, the census sentence, the sync toasts, the empty-state copy and the
// add-key payload.
import * as React from "react";
import {
  Brain,
  ChevronDown,
  DownloadCloud,
  KeyRound,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Zap,
} from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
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
import {
  ChatGPTSignInCard,
  KeyListItem,
  useApiKeySubmit,
  type KeyInfo,
} from "@/components/apikeys/index";
import { AddKeyDialog } from "./models-dialogs";
import {
  MODELS_DESCRIPTION_UNSYNCED,
  MODELS_TITLE,
  modelsCensus,
  modelsContextLabel,
  modelsCostLabel,
  modelsEmptyCopy,
  modelsFilterProviders,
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

const SEARCH_CLASS =
  "h-7 w-40 rounded-full border border-line-control bg-surface-inset pl-7 pr-3 text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-52";

export function ModelsV2() {
  const { toast } = useUI();
  const [data, setData] = React.useState<ModelsCatalog | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState<Record<string, boolean>>({});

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

  const providers = React.useMemo(
    () => modelsSortProviders(data?.providers || []),
    [data],
  );
  const totalModels = React.useMemo(() => modelsTotalCount(providers), [providers]);
  const syncedAt = modelsSyncedMs(data?.api_synced_at);
  const q = query.trim().toLowerCase();
  const filtered = React.useMemo(
    () => modelsFilterProviders(providers, query),
    [providers, query],
  );
  const empty = modelsEmptyCopy(query);

  return (
    <Page
      icon={Layers}
      title={MODELS_TITLE}
      description={
        data
          ? modelsCensus(providers.length, totalModels, syncedAt)
          : MODELS_DESCRIPTION_UNSYNCED
      }
      width="wide"
      mode="scroll"
      actions={
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models…"
              className={SEARCH_CLASS}
              aria-label="Search models"
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void sync()}
            disabled={syncing}
            title="Pull the latest models from models.dev"
          >
            {syncing ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <DownloadCloud className="size-3.5" />
            )}{" "}
            Sync
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void reload()}
            disabled={loading}
            title="Reload"
            aria-label="Reload"
          >
            <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
          </Button>
        </>
      }
    >
      <ChatGPTSignInCard onChanged={reload} />

      {err ? (
        <ErrorState message={err} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingState label="Models" />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Layers} title={empty.title} description={empty.description} />
      ) : (
        <Table caption="The providers and models the catalog knows">
          <TableHead>
            <TableHeaderRow>
              <TableHeaderCell className="w-[26rem]">Provider</TableHeaderCell>
              <TableHeaderCell className="w-40">Key</TableHeaderCell>
              <TableHeaderCell className="w-28" align="right">
                Models
              </TableHeaderCell>
            </TableHeaderRow>
          </TableHead>
          <TableBody>
            {filtered.map((p) => (
              <ProviderRows
                key={p.id}
                provider={p}
                expanded={!!open[p.id] || !!q}
                onToggle={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))}
                onChanged={reload}
              />
            ))}
          </TableBody>
        </Table>
      )}
    </Page>
  );
}

/** One provider: its row, and — when expanded — its keys and model table. */
function ProviderRows({
  provider,
  expanded,
  onToggle,
  onChanged,
}: {
  provider: Provider;
  expanded: boolean;
  onToggle: () => void;
  onChanged: () => void;
}) {
  const name = provider.name || provider.id;
  return (
    <>
      <TableRow>
        <TableCell>
          <div className="flex min-w-0 flex-wrap items-center gap-row-gap">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={onToggle}
              title={`Show ${name}`}
              className="inline-flex items-center gap-field-gap font-medium text-ink-primary outline-none transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              {name}
              <ChevronDown className={expanded ? "size-3.5 rotate-180" : "size-3.5"} />
            </button>
            <span className="font-mono text-xs text-ink-muted">{provider.id}</span>
          </div>
        </TableCell>
        <TableCell>
          {provider.credentialed ? (
            <Badge tone="good">
              <KeyRound className="size-2.5" /> keyed
            </Badge>
          ) : (
            <Badge tone="neutral">
              <KeyRound className="size-2.5" /> no key
            </Badge>
          )}
        </TableCell>
        <TableCell align="right" className="tabular-nums">
          <span className="text-xs text-ink-muted">{modelsProviderCountLabel(provider)}</span>
        </TableCell>
      </TableRow>
      {expanded && (
        <TableRow>
          <TableCell colSpan={3}>
            <ProviderDetails provider={provider} onChanged={onChanged} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/** What a provider row opens: the keyring for its env var and its models. */
function ProviderDetails({
  provider,
  onChanged,
}: {
  provider: Provider;
  onChanged: () => void;
}) {
  const keyEnv = modelsProviderKeyEnv(provider);
  const models = provider.models || [];
  const name = provider.name || provider.id;
  return (
    <div className="space-y-block">
      {keyEnv && <KeyManager env={keyEnv} onChanged={onChanged} />}
      {models.length > 0 && (
        <Table caption={`The models ${name} serves in the catalog`}>
          <TableHead>
            <TableHeaderRow>
              <TableHeaderCell className="w-[40%]">Model</TableHeaderCell>
              <TableHeaderCell className="w-24" align="right">
                Context
              </TableHeaderCell>
              <TableHeaderCell className="w-24" align="right">
                In $/M
              </TableHeaderCell>
              <TableHeaderCell className="w-24" align="right">
                Out $/M
              </TableHeaderCell>
              <TableHeaderCell className="w-28" align="right">
                Caps
              </TableHeaderCell>
            </TableHeaderRow>
          </TableHead>
          <TableBody>
            {models.map((m) => (
              <TableRow key={m.id}>
                <TableCell mono>{m.id}</TableCell>
                <TableCell align="right" className="tabular-nums">
                  {modelsContextLabel(m.context)}
                </TableCell>
                <TableCell align="right" className="tabular-nums">
                  {modelsCostLabel(m.cost_input_usd_per_mtok)}
                </TableCell>
                <TableCell align="right" className="tabular-nums">
                  {modelsCostLabel(m.cost_output_usd_per_mtok)}
                </TableCell>
                <TableCell align="right">
                  <div className="flex items-center justify-end gap-row-gap">
                    {m.tool_call && (
                      <Badge tone="accent">
                        <Zap className="size-2.5" />tools
                      </Badge>
                    )}
                    {m.reasoning && (
                      <Badge tone="warn">
                        <Brain className="size-2.5" />reason
                      </Badge>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

/**
 * The keyring for one provider env var: the stored keys (label + last-4, never
 * the value), "store many, pick active", and the shared add-key dialog.
 */
function KeyManager({ env, onChanged }: { env: string; onChanged: () => void }) {
  const [keys, setKeys] = React.useState<KeyInfo[] | null>(null);
  const [adding, setAdding] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const r = await getJSON("/api/provider/keys", { env });
      setKeys(r.keys || []);
    } catch {
      setKeys([]);
    }
  }, [env]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const { add, activate, remove, busy } = useApiKeySubmit({
    provider: undefined,
    onSuccess: async () => {
      await load();
      onChanged();
    },
  });

  return (
    <div className="space-y-field-gap">
      <div className="flex flex-wrap items-center gap-field-gap">
        <KeyRound className="size-3.5 text-ink-muted" />
        <h3 className="text-xs font-semibold text-ink-primary">API keys</h3>
        <code className="rounded-control border border-line-subtle bg-surface-sunken px-field-gap py-0.5 font-mono text-[11px] text-ink-secondary">
          {env}
        </code>
      </div>

      {keys === null ? (
        <p className="text-xs text-ink-muted">Loading…</p>
      ) : keys.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-row-gap rounded-control border border-line-subtle bg-surface-sunken px-inline py-row-gap">
          <p className="text-xs text-ink-muted">No keys saved in the local keyring.</p>
          <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" /> Add key
          </Button>
        </div>
      ) : (
        <div className="space-y-field-gap">
          <ul className="space-y-field-gap">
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
          <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" /> Add key
          </Button>
        </div>
      )}

      <AddKeyDialog
        open={adding}
        onOpenChange={setAdding}
        env={env}
        busy={busy}
        onSubmit={(payload) =>
          add({
            env,
            label: payload.label,
            value: payload.value,
            active: payload.active,
          })
        }
      />
    </div>
  );
}
