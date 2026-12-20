// V2 Fallback Chains — Connect › Routing (V2-3g-2), the second slice of the
// Connect section.
//
// WHY THIS EXISTS
//
// Routing is the named fallback ladder editor: a chain is an ordered list of
// model ids, anywhere a model is chosen a `@<name>` reference expands to the
// list at run time, one chain may be the default, and the daemon reports who
// still references each chain (agents, task types) plus any dangling names. The
// legacy page answered with a stack of glass cards, hand-rolled `prompt()` /
// `confirm()` asks through the old UI provider, a hand-styled list and local
// rule copies.
//
// This is the same contract on the V2 layer:
//
//   - the page heads with its title and description; the actions are New chain,
//     Save (enabled only when the draft differs from the saved set) and Reload;
//   - a dangling-reference notice names every `@name` some agent or task type
//     still points at but no chain defines;
//   - every chain is a section: its `@name`, the default badge, its model
//     count, the agent/task usage badges (titled with who references it), and
//     its three actions (make/unset default, rename, delete);
//   - the ladder is a TABLE — primary first, then 1..n, each model with its
//     catalog health badge when it cannot run — whose rows move up/down and
//     remove; a chain with no models shows the warning it cannot be saved that
//     way; a chain whose primary (or every model) has no keyed provider shows
//     the health warning;
//   - adding a model is the shared V2 `ModelPicker` (only runnable models are
//     offered; no chain-of-chains here);
//   - the rename and delete asks are the shared Radix dialogs in
//     `./chains-dialogs`, written once and opened by the legacy page too.
//
// The rules moved UP to `lib/chains.ts` (R2) and the legacy page reads the
// same copy: usage normalisation and readers, the ordering, the dirty test,
// the free new name, the default toggle, the save validation and its toast
// sentences, the add/duplicate rule, the health verdict and every sentence.
import * as React from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Pencil,
  Plus,
  RefreshCw,
  Route,
  Save,
  Star,
  Trash2,
  Users,
  Waypoints,
  X,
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
  chainModelCountLabel,
  chainModelHealthLabel,
  chainModelHealthTitle,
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

  // The catalog drives the per-model health badges; a missing catalog hides
  // them rather than inventing them.
  React.useEffect(() => {
    getJSON("/api/catalog")
      .then(setCat)
      .catch(() => {
        /* health is best-effort — a missing catalog just hides the badges */
      });
  }, []);

  const names = React.useMemo(() => chainNames(chains), [chains]);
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
      icon={Waypoints}
      title="Fallback Chains"
      description={CHAINS_DESCRIPTION}
      width="wide"
      mode="scroll"
      actions={
        <>
          <Button
            variant="secondary"
            size="sm"
            onClick={addChain}
            title="Create a new fallback chain"
          >
            <Plus className="size-3.5" /> New chain
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void save()}
            disabled={!dirty || saving}
            title="Save chains"
          >
            {saving ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}{" "}
            Save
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
      {dangling.length > 0 && (
        <div className="flex items-start gap-row-gap rounded-control border border-status-warn/40 bg-status-warn/10 px-inline py-row-gap text-xs text-status-warn">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{chainsDanglingSentence(dangling)}</span>
        </div>
      )}

      {err ? (
        <ErrorState message={err} onRetry={() => void reload()} />
      ) : !loaded ? (
        <LoadingState label="Fallback chains" />
      ) : names.length === 0 ? (
        <EmptyState
          icon={Waypoints}
          title={CHAINS_EMPTY_TITLE}
          description={CHAINS_EMPTY_HINT}
          action={
            <Button variant="secondary" size="sm" onClick={addChain}>
              <Plus className="size-3.5" /> Create a chain
            </Button>
          }
        />
      ) : (
        <div className="space-y-block">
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

/** One chain: its heading, its ladder table, its warnings and its add-model row. */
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
  const health = chainHealth(cat, models);
  const warning = chainHealthWarning(health);

  return (
    <section
      aria-label={`@${name}`}
      className="rounded-control border border-line-subtle bg-surface-raised"
    >
      <header className="flex flex-wrap items-center gap-row-gap border-b border-line-subtle px-inline py-row-gap">
        <h2 className="font-mono text-sm font-semibold text-ink-primary">@{name}</h2>
        {isDefault && (
          <Badge tone="accent">
            <Star className="size-2.5" /> default
          </Badge>
        )}
        <span className="text-[11px] text-ink-muted">{chainModelCountLabel(models)}</span>
        {agents.length > 0 && (
          <span title={chainAgentsTitle(agents)}>
            <Badge tone="neutral">
              <Users className="size-2.5" /> {chainUsageLabel(agents.length, "agent")}
            </Badge>
          </span>
        )}
        {tasks.length > 0 && (
          <span title={chainTasksTitle(tasks)}>
            <Badge tone="neutral">
              <Route className="size-2.5" /> {chainUsageLabel(tasks.length, "task")}
            </Badge>
          </span>
        )}
        <div className="ml-auto flex items-center gap-row-gap">
          <Button
            variant="ghost"
            size="sm"
            onClick={onMakeDefault}
            title={isDefault ? "Unset as default chain" : "Use as the default chain"}
          >
            <Star className={isDefault ? "size-3.5 fill-accent text-accent" : "size-3.5"} />
          </Button>
          <Button variant="ghost" size="sm" onClick={onRename} title="Rename chain">
            <Pencil className="size-3.5" />
          </Button>
          <Button variant="ghost" size="sm" onClick={onDelete} title="Delete chain">
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </header>

      {models.length > 0 ? (
        <Table caption={`The ordered fallback ladder for @${name}`}>
          <TableHead>
            <TableHeaderRow>
              <TableHeaderCell className="w-28">Order</TableHeaderCell>
              <TableHeaderCell>Model</TableHeaderCell>
              <TableHeaderCell className="w-36" align="right">
                Actions
              </TableHeaderCell>
            </TableHeaderRow>
          </TableHead>
          <TableBody>
            {models.map((m, i) => {
              const status = cat ? modelHealth(cat, m) : null;
              const label = status ? chainModelHealthLabel(status) : null;
              return (
                <TableRow key={`${m}-${i}`}>
                  <TableCell>
                    {i === 0 ? (
                      <Badge tone="accent">
                        <Zap className="size-2.5" /> primary
                      </Badge>
                    ) : (
                      <Badge tone="neutral">
                        <ArrowDown className="size-2.5" /> {i}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex min-w-0 flex-wrap items-center gap-row-gap">
                      <span className="font-mono text-xs text-ink-primary">{m}</span>
                      {status && label && (
                        <span title={chainModelHealthTitle(status)}>
                          <Badge tone={status === "nokey" ? "warn" : "bad"}>{label}</Badge>
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell align="right">
                    <div className="flex items-center justify-end gap-row-gap">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onMove(i, -1)}
                        disabled={i === 0}
                        title="Move up"
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onMove(i, 1)}
                        disabled={i === models.length - 1}
                        title="Move down"
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onRemove(i)}
                        title="Remove"
                      >
                        <X className="size-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        <p className="px-inline py-row-gap text-xs text-status-warn">
          {CHAINS_EMPTY_CHAIN_HINT}
        </p>
      )}

      {warning && (
        <div
          className={
            health === "all"
              ? "mx-inline my-row-gap flex items-start gap-row-gap rounded-control border border-status-bad/40 bg-status-bad/10 px-inline py-row-gap text-xs text-status-bad"
              : "mx-inline my-row-gap flex items-start gap-row-gap rounded-control border border-status-warn/40 bg-status-warn/10 px-inline py-row-gap text-xs text-status-warn"
          }
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{warning}</span>
        </div>
      )}

      <div className="flex items-center gap-row-gap border-t border-line-subtle px-inline py-row-gap text-[11px] text-ink-muted">
        <Plus className="size-3" />
        <ModelPicker
          value=""
          activeModel={models.length ? "add a fallback model" : "add the primary model"}
          onChange={onAdd}
          allowChains={false}
          label={`Add a model to @${name}`}
        />
      </div>
    </section>
  );
}
