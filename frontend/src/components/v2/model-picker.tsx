// The V2 model picker — ONE implementation, every surface that chooses a model.
//
// WHY THIS EXISTS
//
// V2-3a wrote this picker inside `components/v2/talk/composer.tsx` as a local
// function, because the composer was the only surface that needed one. The
// Council's seat editor needs the same thing (V2-3d-4): a searchable listbox over
// the daemon's catalog, listing only the models that can actually run.
//
// A second copy would be a second rule about which models are offered — and the
// one that matters is not cosmetic: a model whose provider has no key cannot
// run, so offering it is a trap. So the picker moved here, and the composer
// imports it. The legacy console keeps its own `components/ModelPicker.tsx`
// (a hand-rolled modal, still on the `ds.v2` ledger) until the surfaces that use
// it are migrated; this file does not replace it.
//
// WHY IT IS A TRIGGER + A COMBOBOX, NOT A `<select>`
//
// A native select cannot be searched, cannot group by provider and cannot show a
// model's id beside its name — and the console's catalog is hundreds of rows.
// `Combobox` is the V2 primitive for exactly that (a searchable listbox in a
// dialog), so the picker owns nothing but the catalog read and the label.
//
// `allowChains` IS OPTIONAL AND OFF BY DEFAULT
//
// V2-3e-6b is the first surface that needs a NAMED FALLBACK CHAIN (a `@name`
// reference) rather than a model id: the roster form's model field accepts one,
// and the legacy picker offered chains. That is an ADDITIVE prop, not a change
// of behaviour — the composer and the Council's seat editor choose a model id,
// and a chain offered to them would be a value their surface never meant to
// carry. Off by default, so neither of them changes.
//
// `allowDefault` IS OPTIONAL AND OFF BY DEFAULT, FOR THE SAME REASON
//
// The legacy picker led its list with a "Daemon default" row that CLEARS the
// override, so a surface whose field may be empty could put an agent back on
// the daemon's routing. A composer cannot: "no model" is not a value it can
// run. V2-3e-7c needs it (the AgentDetail model card is the surface's ONLY
// model editor now), so it is an additive prop — off by default, so the
// composer and the seat editor are offered exactly what they were.
//
// THE CHAINS ARE READ WHEN THE PICKER OPENS, LIKE THE CATALOG
//
// The legacy picker read `/api/chains` as soon as the value was a chain
// reference, so its trigger could print the chain's model count. That read
// happens here too — but on OPEN, for the same reason the catalog does: a
// surface that draws one picker per row must not fire one read per row per
// render. The trigger prints `⛓ name` until the first open, and the count
// after it. A chains read that fails leaves the model list alone: chains are
// an addition to the catalog, never a precondition for it.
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
        className="inline-flex h-7 max-w-[14rem] items-center gap-row-gap rounded-control border border-line-default bg-surface-sunken px-row-gap text-xs text-ink-primary transition-colors hover:border-accent"
      >
        <span className="truncate">{shown}</span>
        <ChevronDown className="size-3 shrink-0 text-ink-muted" />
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
