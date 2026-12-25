// The model picker: a button that opens a searchable list of the models that can run.
// Every surface that chooses a model uses this one, because which models are offered is a
// rule: a model whose service has no key would fail, so it is not in the list.
//
// The catalog and the chains are read when the list opens, not when the button is drawn:
// a page may draw many of these, and a list read long ago may be wrong by now. Chains add
// to the models; when they cannot be read the models are still offered.
import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { getJSON } from "@/app/api";
import { Combobox, type ComboboxOption } from "@/components/ui/v2/combobox";
import { chainLabel, chainRef, isChainRef, type ChainRegistry } from "@/lib/chains";
import { flattenModels, type ModelOption } from "@/lib/models";

/**
 * The model picker.
 *
 * The catalog is read when the picker OPENS, not at mount: a surface that draws
 * several pickers (the Council's seat editor) must not fire one catalog read per
 * seat per render, and a stale list is worse than a fresh one.
 */
export function ModelPicker({
  value,
  onChange,
  activeModel,
  compact,
  allowChains = false,
  allowDefault = false,
  label = "Choose model",
}: {
  /** The chosen model id or `@chain` reference, or "" when nothing is chosen yet. */
  value: string;
  onChange: (v: string) => void;
  /** What the surface is currently running, shown when nothing is chosen. */
  activeModel?: string;
  /** The peek's narrow layout drops the visible label but keeps it readable. */
  compact?: boolean;
  /**
   * Offer the daemon's named fallback chains as choices, as `@name`
   * references. Off unless a surface's field can actually hold one.
   */
  allowChains?: boolean;
  /**
   * Offer "Daemon default" — the choice that CLEARS the override, so the
   * surface runs on whatever the daemon routes. Off unless a surface's field
   * can be empty: a composer that must run a model would otherwise be offered
   * "no model".
   */
  allowDefault?: boolean;
  /**
   * The accessible name, when "Choose model" is not specific enough — the seat
   * editor passes "Choose the model for Planner", so a screen reader walking a
   * row of seats hears which seat it is choosing for.
   */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ComboboxOption[]>([]);
  const [chains, setChains] = useState<ChainRegistry>({});

  useEffect(() => {
    if (!open) return;
    let live = true;
    getJSON("/api/catalog")
      .then((cat) => {
        if (!live) return;
        const models: ModelOption[] = flattenModels(cat);
        setOptions(
          models
            .filter((m) => m.credentialed)
            .map((m) => ({
              id: m.id,
              label: m.name || m.id,
              hint: m.providerName,
              group: m.providerName,
              keywords: `${m.id} ${m.providerId}`,
            })),
        );
      })
      .catch(() => setOptions([]));
    return () => {
      live = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !allowChains) return;
    let live = true;
    getJSON("/api/chains")
      .then((c) => {
        if (live) setChains(c.chains ?? {});
      })
      // Chains are an ADDITION to the catalog: a daemon that cannot answer
      // `/api/chains` must still offer every model it can run.
      .catch(() => {
        if (live) setChains({});
      });
    return () => {
      live = false;
    };
  }, [open, allowChains]);

  // Named chains lead the list, in name order, and are searchable by the model
  // ids they carry — so typing a model finds the chain that would run it.
  const chainOptions = useMemo<ComboboxOption[]>(
    () =>
      allowChains
        ? Object.entries(chains)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, models]) => {
              const listed = models ?? [];
              return {
                id: chainRef(name),
                label: name,
                hint: `${listed.length} model${listed.length === 1 ? "" : "s"}`,
                group: "Fallback chains",
                keywords: listed.join(" "),
              };
            })
        : [],
    [allowChains, chains],
  );

  const shown = isChainRef(value) ? chainLabel(value, chains) : value || activeModel || "default";

  // The choice that CLEARS the override. It leads the list and carries no
  // group, so it is the first thing an operator sees — and it is the only
  // option whose id is the empty string, which is exactly what "no override"
  // means on the wire.
  const defaultOptions: ComboboxOption[] = allowDefault
    ? [
        {
          id: "",
          label: "Daemon default",
          hint: activeModel ? `currently ${activeModel}` : "the daemon's configured model",
        },
      ]
    : [];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={label}
        aria-label={label}
        className="inline-flex h-8 max-w-[14rem] items-center gap-row-gap rounded-control border border-line-default bg-surface-raised px-row-gap text-sm text-ink-primary outline-none transition-colors hover:border-line-control hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <span className="truncate">{shown}</span>
        <ChevronDown className="size-3.5 shrink-0 text-ink-muted" />
      </button>
      <Combobox
        open={open}
        onOpenChange={setOpen}
        title={label}
        description="Search the catalog by model name, model id or provider."
        placeholder="Search models…"
        options={[...defaultOptions, ...chainOptions, ...options]}
        value={value}
        onChange={onChange}
        emptyLabel="no models in the catalog"
      />
      {compact && <span className="sr-only">{shown}</span>}
    </>
  );
}
