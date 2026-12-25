// Fallback chains: lists of models that stand in for each other, in order.
//
// The page is a draft of all chains together: nothing counts until Save, which sends the
// whole set. A model that cannot run is marked where it stands in the list.
import * as React from "react";
import { ArrowDown, ArrowUp, MoreHorizontal, Plus, RefreshCw, X } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/v2/dropdown-menu";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { ModelPicker } from "@/components/v2/model-picker";
import { DeleteChainDialog, RenameChainDialog } from "./chains-dialogs";
import {
  CHAINS_DESCRIPTION,
  CHAINS_EMPTY_CHAIN_HINT,
  CHAINS_EMPTY_HINT,
  CHAINS_EMPTY_TITLE,
  chainAgentsTitle,
  chainDuplicateModelToast,
  chainHasModel,
  chainHealth,
  chainHealthWarning,
  chainModelHealthLabel,
  chainModelHealthTitle,
  chainNames,
  chainRef,
  chainTasksTitle,
  chainToggleDefault,
  chainUsageFor,
  chainUsedBy,
  chainWithModel,
  chainsDangling,
  chainsDanglingSentence,
  chainsDirty,
  chainsSaveProblem,
  chainsSaveToast,
  chainsUsageMap,
  deleteChain,
  moveItem,
  newChainName,
  removeAt,
  renameChain,
  type ChainRegistry,
  type ChainUsage,
  type ChainUsageMap,
} from "@/lib/chains";
import { modelHealth, type ModelCatalog } from "@/lib/models";

export function ChainsV2() {
  const { toast } = useUI();
  const [chains, setChains] = React.useState<ChainRegistry>({});
  const [savedChains, setSavedChains] = React.useState<ChainRegistry>({});
  const [def, setDef] = React.useState("");
  const [savedDef, setSavedDef] = React.useState("");
  const [usage, setUsage] = React.useState<ChainUsageMap>({});
  const [cat, setCat] = React.useState<ModelCatalog | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState<string | null>(null);

  const reload = React.useCallback(async () => {
    setLoading(true);
    try {
      const r = await getJSON("/api/chains");
      setChains(r.chains ?? {});
      setSavedChains(r.chains ?? {});
      setDef(r.default || "");
      setSavedDef(r.default || "");
      setUsage(chainsUsageMap(r.usage));
      setLoaded(true);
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

  // The catalog says which models can run. Without it nothing is marked: a mark that was
  // not checked would be a guess.
  React.useEffect(() => {
    getJSON("/api/catalog")
      .then(setCat)
      .catch(() => {});
  }, []);

  // The default as it was saved leads: a click on "Use as the default" must not move the card.
  const names = React.useMemo(
    () => chainNames(chains).sort((a, b) => Number(b === savedDef) - Number(a === savedDef)),
    [chains, savedDef],
  );
  const dangling = React.useMemo(() => chainsDangling(usage), [usage]);
  const dirty = React.useMemo(
    () => chainsDirty(chains, savedChains, def, savedDef),
    [chains, savedChains, def, savedDef],
  );

  function setChainModels(name: string, models: string[]) {
    setChains((c) => ({ ...c, [name]: models }));
  }

  function addChain() {
    setChains((c) => ({ ...c, [newChainName(c)]: [] }));
  }

  function addModel(name: string, id: string) {
    if (!id) return;
    if (chainHasModel(chains, name, id)) {
      toast(chainDuplicateModelToast(name, id), "info");
      return;
    }
    setChains((c) => chainWithModel(c, name, id));
  }

  async function save() {
    const bad = chainsSaveProblem(chains);
    if (bad) {
      toast(bad, "error");
      return;
    }
    setSaving(true);
    try {
      const r = await postJSON("/api/chains/set", { chains, default: def });
      setSavedChains(chains);
      setSavedDef(def);
      const t = chainsSaveToast(r);
      toast(t.message, t.kind);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page
      title="Fallback Chains"
      description={CHAINS_DESCRIPTION}
      className="gap-section"
      actions={
        <>
          {dirty ? (
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => {
                setChains(savedChains);
                setDef(savedDef);
              }}
            >
              Undo changes
            </Button>
          ) : (
            // Reading again would drop a draft, so it is offered only when there is none.
            <Button variant="ghost" size="icon" onClick={() => void reload()} disabled={loading} title="Refresh" aria-label="Refresh">
              <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
            </Button>
          )}
          <Button onClick={addChain} disabled={!loaded}>
            <Plus className="size-4" /> New chain
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={!dirty || saving}>
            {saving && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Save changes
          </Button>
        </>
      }
    >
      {dangling.length > 0 && (
        <p role="alert" className="max-w-prose text-sm text-status-warn">
          {chainsDanglingSentence(dangling)}
        </p>
      )}

      {err ? (
        <ErrorState title="The chains could not be read" message={err} onRetry={() => void reload()} />
      ) : !loaded ? (
        <LoadingState label="Fallback chains" />
      ) : names.length === 0 ? (
        <EmptyState
          title={CHAINS_EMPTY_TITLE}
          description={CHAINS_EMPTY_HINT}
          action={<Button onClick={addChain}>Create a chain</Button>}
        />
      ) : (
        <div className="grid items-start gap-block lg:grid-cols-2">
          {names.map((name) => (
            <Chain
              key={name}
              name={name}
              models={chains[name] || []}
              isDefault={def === name}
              usage={chainUsageFor(usage, name)}
              cat={cat}
              onAdd={(id) => addModel(name, id)}
              onRemove={(i) => setChainModels(name, removeAt(chains[name] || [], i))}
              onMove={(i, d) => setChainModels(name, moveItem(chains[name] || [], i, d))}
              onRename={() => setRenaming(name)}
              onDelete={() => setDeleting(name)}
              onMakeDefault={() => setDef((d) => chainToggleDefault(d, name))}
            />
          ))}
        </div>
      )}

      {renaming !== null && (
        <RenameChainDialog
          key={renaming}
          open
          from={renaming}
          chains={chains}
          onRename={(to) => {
            setChains((c) => renameChain(c, renaming, to));
            if (def === renaming) setDef(to);
          }}
          onOpenChange={(next) => {
            if (!next) setRenaming(null);
          }}
        />
      )}

      {deleting !== null && (
        <DeleteChainDialog
          key={deleting}
          open
          name={deleting}
          usage={chainUsageFor(usage, deleting)}
          onDelete={() => {
            setChains((c) => deleteChain(c, deleting));
            if (def === deleting) setDef("");
          }}
          onOpenChange={(next) => {
            if (!next) setDeleting(null);
          }}
        />
      )}
    </Page>
  );
}

/** One chain: who works with it, its models in order, and where the next one is added. */
function Chain({
  name,
  models,
  isDefault,
  usage,
  cat,
  onAdd,
  onRemove,
  onMove,
  onRename,
  onDelete,
  onMakeDefault,
}: {
  name: string;
  models: string[];
  isDefault: boolean;
  usage: ChainUsage;
  cat: ModelCatalog | null;
  onAdd: (id: string) => void;
  onRemove: (i: number) => void;
  onMove: (i: number, dir: -1 | 1) => void;
  onRename: () => void;
  onDelete: () => void;
  onMakeDefault: () => void;
}) {
  const agents = usage.agents ?? [];
  const tasks = usage.tasks ?? [];
  const warning = chainHealthWarning(chainHealth(cat, models));
  const who = [agents.length > 0 && chainAgentsTitle(agents), tasks.length > 0 && chainTasksTitle(tasks)]
    .filter(Boolean)
    .join(". ");

  return (
    <section
      aria-label={name}
      className="flex min-w-0 flex-col gap-inline rounded-xl border border-line-subtle bg-surface-raised p-block"
    >
      <div className="flex items-start gap-inline">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-row-gap">
            <h2 className="min-w-0 break-words text-lg font-semibold text-ink-primary">{name}</h2>
            {isDefault && <Badge tone="accent">Default</Badge>}
          </div>
          <p className="text-sm text-ink-muted" title={who || undefined}>
            {chainUsedBy(usage)}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`More for ${name}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onMakeDefault}>
              {isDefault ? "Do not use as the default" : "Use as the default"}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRename}>Rename</DropdownMenuItem>
            <DropdownMenuItem tone="danger" onSelect={onDelete}>
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {models.length === 0 ? (
        <p className="text-sm text-status-warn">{CHAINS_EMPTY_CHAIN_HINT}</p>
      ) : (
        <ol aria-label={`Models of ${name}, in order`} className="divide-y divide-line-subtle">
          {models.map((m, i) => {
            const health = cat ? modelHealth(cat, m) : null;
            const label = health ? chainModelHealthLabel(health) : null;
            return (
              <li key={`${m}-${i}`} className="flex items-center gap-row-gap py-field-gap">
                <span className="w-5 shrink-0 text-right text-sm tabular-nums text-ink-muted">{i + 1}</span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-row-gap">
                  <span className="min-w-0 break-all text-sm text-ink-primary">{m}</span>
                  {health && label && (
                    <Badge tone={health === "nokey" ? "warn" : "bad"} title={chainModelHealthTitle(health)}>
                      {label}
                    </Badge>
                  )}
                </span>
                <span className="flex shrink-0 items-center">
                  <Button variant="ghost" size="icon" className="size-8" onClick={() => onMove(i, -1)} disabled={i === 0} title="Move up" aria-label={`Move ${m} up`}>
                    <ArrowUp />
                  </Button>
                  <Button variant="ghost" size="icon" className="size-8" onClick={() => onMove(i, 1)} disabled={i === models.length - 1} title="Move down" aria-label={`Move ${m} down`}>
                    <ArrowDown />
                  </Button>
                  <Button variant="ghost" size="icon" className="size-8" onClick={() => onRemove(i)} title="Remove" aria-label={`Remove ${m}`}>
                    <X />
                  </Button>
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {warning && <p className="text-sm text-status-warn">{warning}</p>}

      <div className="flex flex-wrap items-center justify-between gap-x-block gap-y-field-gap">
        <ModelPicker
          value=""
          activeModel={models.length ? "Add a stand-in" : "Add the first model"}
          onChange={onAdd}
          allowChains={false}
          label={`Add a model to ${name}`}
        />
        {/* How a chain is written where only text can be typed, such as a setting. */}
        <code className="break-all font-mono text-xs text-ink-muted">{chainRef(name)}</code>
      </div>
    </section>
  );
}
