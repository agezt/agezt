// page.tsx — models page + sub-components (extracted from Models.tsx). Day 23
// god file split.
//
// V2-3g-1 moved the page's RULES to `lib/models.ts` (the ordering, the filter,
// the counts, the census sentence, the sync toasts, the empty-state copy and
// the add-key payload) — the V2 Models & Keys row (`components/v2/connect/
// models.tsx`) reads the same rules — and moved the add-key form to the shared
// Radix dialog (`components/v2/connect/models-dialogs.tsx`). The legacy
// surface keeps its own shell, swap-out primitives and visuals until the V2
// flag is on for everyone.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Layers, RefreshCw, DownloadCloud, KeyRound, ChevronRight, Search, Zap, Brain, Plus } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty";
import { ErrorText } from "@/components/JsonView";
import { SkeletonList } from "@/components/ui/skeleton";
import { useUI } from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { ChatGPTSignInCard, KeyListItem, useApiKeySubmit, type KeyInfo } from "@/components/apikeys/index";
import { AddKeyDialog } from "@/components/v2/connect/models-dialogs";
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

// Models is the LLM model catalog — the providers and models the daemon knows
// about, synced from models.dev/api.json (the same source as `agt catalog sync`).
// It's the "what models can I use, and is this provider keyed?" view, with a
// one-click Sync to refresh from models.dev. Provider/model SELECTION and
// multi-key management are separate follow-on areas.

export function Models() {
  const { toast } = useUI();
  const [data, setData] = useState<ModelsCatalog | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const reload = useCallback(async () => {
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

  useEffect(() => {
    reload();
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

  // Keyed providers first: the one or two providers you can actually USE
  // shouldn't be buried alphabetically among ~180 unkeyed catalog entries.
  const providers = useMemo(() => modelsSortProviders(data?.providers || []), [data]);
  const totalModels = useMemo(() => modelsTotalCount(providers), [providers]);
  const syncedAt = modelsSyncedMs(data?.api_synced_at);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => modelsFilterProviders(providers, query), [providers, query]);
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
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search models…"
                className="h-8 w-40 pl-7 sm:w-52"
                aria-label="Search models"
              />
            </div>
            <Button size="sm" onClick={sync} disabled={syncing} title="Pull the latest models from models.dev">
              {syncing ? <RefreshCw className="size-3.5 animate-spin" /> : <DownloadCloud className="size-3.5" />} Sync
            </Button>
            <Button variant="ghost" size="sm" onClick={reload} disabled={loading} title="Reload">
              <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            </Button>
          </>
        }
    >
      {/* These three read as a sentence, not as scoreboard tiles — and the
          sync timestamp in particular was a full locale datetime set in the
          2xl tile face, where it wrapped onto three lines and became the
          loudest thing on a page about providers. */}

      <ChatGPTSignInCard onChanged={reload} />

      {err ? (
        <ErrorText>{err}</ErrorText>
      ) : !data ? (
        <SkeletonList count={5} lines={1} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Layers} title={empty.title} hint={empty.description} />
      ) : (
        <div className="space-y-2">
          {filtered.map((p) => (
            <ProviderCard
              key={p.id}
              provider={p}
              open={!!open[p.id] || !!q}
              onToggle={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))}
              onChanged={reload}
            />
          ))}
        </div>
      )}
    </Page>
  );
}

function ProviderCard({
  provider,
  open,
  onToggle,
  onChanged,
}: {
  provider: Provider;
  open: boolean;
  onToggle: () => void;
  onChanged: () => void;
}) {
  const models = provider.models || [];
  const keyEnv = modelsProviderKeyEnv(provider);
  return (
    <div className="glass rounded-xl">
      <button onClick={onToggle} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
        <ChevronRight className={cn("size-3.5 shrink-0 text-muted transition-transform", open && "rotate-90")} />
        <span className="text-sm font-semibold">{provider.name || provider.id}</span>
        <span className="font-mono text-xs text-muted">{provider.id}</span>
        {provider.credentialed ? (
          <Badge variant="good">
              <KeyRound className="size-2.5 mr-1" /> keyed
            </Badge>
        ) : (
          <Badge variant="default">
              <KeyRound className="size-2.5 mr-1" /> no key
            </Badge>
        )}
        <span className="ml-auto text-xs tabular-nums text-muted">
          {modelsProviderCountLabel(provider)}
        </span>
      </button>
      {open && keyEnv && (
        <div className="border-t border-border/60 p-3">
          <KeyManager env={keyEnv} onChanged={onChanged} />
        </div>
      )}
      {open && models.length > 0 && (
        <div className="border-t border-border/60">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border/40 text-xs text-muted">
                <th className="px-3 py-1.5 text-left">Model</th>
                <th className="px-2 py-1.5 text-right">Context</th>
                <th className="px-2 py-1.5 text-right">In $/M</th>
                <th className="px-2 py-1.5 text-right">Out $/M</th>
                <th className="px-3 py-1.5 text-right">Caps</th>
              </tr>
            </thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.id} className="border-b border-border/30 last:border-0">
                  <td className="px-3 py-1.5">
                    <span className="font-mono text-foreground/90">{m.id}</span>
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-muted">{modelsContextLabel(m.context)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-muted">{modelsCostLabel(m.cost_input_usd_per_mtok)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-muted">{modelsCostLabel(m.cost_output_usd_per_mtok)}</td>
                  <td className="px-3 py-1.5">
                    <div className="flex items-center justify-end gap-1">
                      {m.tool_call && (
                        <Badge variant="accent"><Zap className="size-2.5 mr-0.5" />tools</Badge>
                      )}
                      {m.reasoning && (
                        <Badge variant="warn"><Brain className="size-2.5 mr-0.5" />reason</Badge>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ChatGPTSignInCard lives in @/components/apikeys — same OAuth card as the
// Setup wizard now uses. Keeping one implementation means login UX stays
// consistent.

// KeyManager lists the keys stored for one provider env var and lets the operator
// add another, switch the active one, or remove one — "store many, pick active".
// Values are write-only: existing keys show only a last-4 fingerprint; the add
// form is the shared dialog and its value input is a password input.
// Lazy-loads when its provider card is expanded.
function KeyManager({ env, onChanged }: { env: string; onChanged: () => void }) {
  const [keys, setKeys] = useState<KeyInfo[] | null>(null);
  const [adding, setAdding] = useState(false);

  const { add, activate, remove, busy } = useApiKeySubmit({
    provider: undefined,
    onSuccess: async () => {
      await load();
      onChanged();
    },
  });

  const load = useCallback(async () => {
    try {
      const r = await getJSON("/api/provider/keys", { env });
      setKeys(r.keys || []);
    } catch {
      setKeys([]);
    }
  }, [env]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
        <KeyRound className="size-3" /> API keys
        <code className="rounded bg-panel px-1 font-mono text-xs normal-case tracking-normal text-foreground/70">{env}</code>
      </div>

      {keys === null ? (
        <p className="text-[11px] text-muted">Loading…</p>
      ) : keys.length === 0 ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-panel/40 px-2 py-1.5">
          <p className="text-[11px] text-muted">No keys saved in the local keyring.</p>
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" /> Add key
          </Button>
        </div>
      ) : (
        <div className="space-y-1">
          <ul className="space-y-1">
            {keys.map((k) => (
              <KeyListItem
                key={k.label}
                keyInfo={k}
                busy={busy}
                onActivate={() => activate(env, k.label)}
                onRemove={() => remove(env, k.label)}
              />
            ))}
          </ul>
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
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
