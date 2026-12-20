// V2-3g-2 moved the page's RULES to `lib/chains.ts` (the usage readers, the
// ordering, the dirty test, the free new name, the default toggle, the save
// validation and its toast sentences, the add/duplicate rule, the health
// verdict and the copy) — the V2 Routing row (`components/v2/connect/
// chains.tsx`) reads the same rules — and moved the rename and delete asks to
// the shared Radix dialogs (`components/v2/connect/chains-dialogs.tsx`), which
// the legacy page now opens instead of the old `prompt()`/`confirm()` pair.
// The legacy surface keeps its own shell, swap-out primitives and visuals until
// the V2 flag is on for everyone.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Waypoints, RefreshCw, Save, ArrowUp, ArrowDown, X, Plus, Zap, Star, Pencil, Trash2, Users, Route, AlertTriangle } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { ErrorText } from "@/components/JsonView";
import { SkeletonList } from "@/components/ui/skeleton";
import { useUI } from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import { ModelPicker } from "@/components/ModelPicker";
import { ModelChip } from "@/components/ModelChip";
import { DeleteChainDialog, RenameChainDialog } from "@/components/v2/connect/chains-dialogs";
import {
  CHAINS_DESCRIPTION,
  CHAINS_EMPTY_CHAIN_HINT,
  CHAINS_EMPTY_HINT,
  CHAINS_EMPTY_TITLE,
  CHAINS_TITLE,
  chainAgentsTitle,
  chainDuplicateModelToast,
  chainHasModel,
  chainHealth,
  chainHealthWarning,
  chainModelCountLabel,
  chainNames,
  chainTasksTitle,
  chainToggleDefault,
  chainUsageFor,
  chainUsageLabel,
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
import { type ModelCatalog } from "@/lib/models";

// Chains is the registry of named, reusable fallback ladders (M963). A chain is
// an ordered model list; anywhere a model is picked (agent, routing, chat) you
// can select "@<chain>" instead of a single model, and the governor expands it
// to the chain's models at run time. Edit a chain here once → every reference
// picks up the change. One chain can be marked the DEFAULT, used by any run that
// resolves to no chain of its own — so even a bare agent gets a fallback ladder.

export function Chains() {
  const { toast } = useUI();
  const [chains, setChains] = useState<ChainRegistry>({});
  const [savedChains, setSavedChains] = useState<ChainRegistry>({});
  const [def, setDef] = useState("");
  const [savedDef, setSavedDef] = useState("");
  const [usage, setUsage] = useState<ChainUsageMap>({});
  const [cat, setCat] = useState<ModelCatalog | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const r = await getJSON("/api/chains");
      setChains(r.chains ?? {});
      setSavedChains(r.chains ?? {});
      setDef(r.default || "");
      setSavedDef(r.default || "");
      setUsage(chainsUsageMap(r.usage));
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

  // The catalog drives per-model health dots (does a keyed provider serve it?).
  useEffect(() => {
    getJSON("/api/catalog")
      .then(setCat)
      .catch(() => {
        /* health is best-effort — a missing catalog just hides the dots */
      });
  }, []);

  const names = useMemo(() => chainNames(chains), [chains]);
  const dangling = useMemo(() => chainsDangling(usage), [usage]);
  const dirty = useMemo(
    () => chainsDirty(chains, savedChains, def, savedDef),
    [chains, savedChains, def, savedDef],
  );

  function setChainModels(name: string, models: string[]) {
    setChains((c) => ({ ...c, [name]: models }));
  }
  const addModel = (name: string, id: string) => {
    if (!id) return;
    if (chainHasModel(chains, name, id)) {
      toast(chainDuplicateModelToast(name, id), "info");
      return;
    }
    setChains((c) => chainWithModel(c, name, id));
  };

  function addChain() {
    setChains((c) => ({ ...c, [newChainName(c)]: [] }));
  }

  async function save() {
    // Validate every name and that no chain is empty before sending.
    const bad = chainsSaveProblem(chains);
    if (bad) {
      toast(bad, "error");
      return;
    }
    setSaving(true);
    try {
      const r = await postJSON("/api/chains/set", {
        chains,
        default: def,
      });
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
      icon={Waypoints}
      title={CHAINS_TITLE}
      description={CHAINS_DESCRIPTION}
      width="readable"
      mode="scroll"
      actions={
          <>
            <Button variant="ghost" size="sm" onClick={addChain} title="Create a new fallback chain">
              <Plus className="size-3.5" /> New chain
            </Button>
            <Button variant="accent" size="sm" onClick={save} disabled={!dirty || saving} title="Save chains">
              {saving ? <RefreshCw className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Save
            </Button>
            <Button variant="ghost" size="sm" onClick={reload} disabled={loading} title="Reload">
              <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            </Button>
          </>
        }
    >
      {dangling.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-xs text-warn">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{chainsDanglingSentence(dangling)}</span>
        </div>
      )}

      {err ? (
        <ErrorText>{err}</ErrorText>
      ) : loading && !names.length ? (
        <SkeletonList count={3} lines={3} />
      ) : names.length === 0 ? (
        <EmptyState
          icon={Waypoints}
          title={CHAINS_EMPTY_TITLE}
          hint={CHAINS_EMPTY_HINT}
          action={
            <Button variant="ghost" size="sm" onClick={addChain}>
              <Plus className="size-3.5" /> Create a chain
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {names.map((name) => (
            <ChainCard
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

function ChainCard({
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
  cat?: ModelCatalog | null; // null until the catalog loads (hides health dots)
  onAdd: (id: string) => void;
  onRemove: (i: number) => void;
  onMove: (i: number, dir: -1 | 1) => void;
  onRename: () => void;
  onDelete: () => void;
  onMakeDefault: () => void;
}) {
  const agents = usage.agents ?? [];
  const tasks = usage.tasks ?? [];
  const agentN = agents.length;
  const taskN = tasks.length;
  // Health is best-effort: a missing catalog hides the dots and the warnings.
  const health = cat ? chainHealth(cat, models) : "ok";
  const warning = chainHealthWarning(health);
  return (
    <div className={cn("glass rounded-xl p-3", isDefault && "glow-accent")}>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="font-mono text-sm font-semibold text-foreground">@{name}</h3>
        {isDefault && (
          <span className="inline-flex items-center gap-0.5 rounded bg-accent/15 px-1.5 py-0.5 text-[9px] font-medium uppercase text-accent">
            <Star className="size-2.5" /> default
          </span>
        )}
        <span className="text-[11px] text-muted">{chainModelCountLabel(models)}</span>
        {agentN > 0 && (
          <span
            className="inline-flex items-center gap-1 rounded bg-panel px-1.5 py-0.5 text-xs text-muted"
            title={chainAgentsTitle(agents)}
          >
            <Users className="size-2.5" /> {chainUsageLabel(agentN, "agent")}
          </span>
        )}
        {taskN > 0 && (
          <span
            className="inline-flex items-center gap-1 rounded bg-panel px-1.5 py-0.5 text-xs text-muted"
            title={chainTasksTitle(tasks)}
          >
            <Route className="size-2.5" /> {chainUsageLabel(taskN, "task")}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={onMakeDefault}
            className={cn("rounded p-1 transition-colors", isDefault ? "text-accent" : "text-muted hover:text-foreground")}
            title={isDefault ? "Unset as default chain" : "Use as the default chain"}
          >
            <Star className={cn("size-3.5", isDefault && "fill-accent")} />
          </button>
          <button onClick={onRename} className="rounded p-1 text-muted transition-colors hover:text-foreground" title="Rename chain">
            <Pencil className="size-3.5" />
          </button>
          <button onClick={onDelete} className="rounded p-1 text-muted transition-colors hover:text-bad" title="Delete chain">
            <Trash2 className="size-3.5" />
          </button>
        </div>
      </div>

      {models.length > 0 ? (
        <ol className="mb-2 space-y-1">
          {models.map((m, i) => (
            <li key={`${m}-${i}`} className="flex items-center gap-2 rounded-md border border-border/60 bg-panel/40 px-2 py-1 text-xs">
              {i === 0 ? (
                <Badge variant="accent">
                  <Zap className="mr-1 size-3" />
                  primary
                </Badge>
              ) : (
                <Badge variant="default">
                  <ArrowDown className="mr-1 size-3" />
                  {i}
                </Badge>
              )}
              <span className="min-w-0 flex-1 truncate">
                <ModelChip id={m} cat={cat} />
              </span>
              <button onClick={() => onMove(i, -1)} disabled={i === 0} className="text-muted transition-colors hover:text-foreground disabled:opacity-30" title="Move up">
                <ArrowUp className="size-3.5" />
              </button>
              <button onClick={() => onMove(i, 1)} disabled={i === models.length - 1} className="text-muted transition-colors hover:text-foreground disabled:opacity-30" title="Move down">
                <ArrowDown className="size-3.5" />
              </button>
              <button onClick={() => onRemove(i)} className="text-muted transition-colors hover:text-bad" title="Remove">
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <div className="mb-2 rounded-md border border-dashed border-warn/40 bg-warn/5 px-2 py-1 text-[11px] text-warn">
          {CHAINS_EMPTY_CHAIN_HINT}
        </div>
      )}

      {warning && (
        <div
          className={cn(
            "mb-2 flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]",
            health === "all" ? "border-bad/40 bg-bad/5 text-bad" : "border-warn/40 bg-warn/5 text-warn",
          )}
        >
          <AlertTriangle className="size-3 shrink-0" /> {warning}
        </div>
      )}

      <div className="flex items-center gap-1.5 text-[11px] text-muted">
        <Plus className="size-3" />
        <ModelPicker
          value=""
          activeModel={models.length ? "add a fallback model" : "add the primary model"}
          onChange={onAdd}
          allowChains={false}
        />
      </div>
    </div>
  );
}
