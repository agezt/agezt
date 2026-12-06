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
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { getJSON } from "@/app/api";
import { Combobox, type ComboboxOption } from "@/components/ui/v2/combobox";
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
  label = "Choose model",
}: {
  /** The chosen model id, or "" when nothing is chosen yet. */
  value: string;
  onChange: (v: string) => void;
  /** What the surface is currently running, shown when nothing is chosen. */
  activeModel?: string;
  /** The peek's narrow layout drops the visible label but keeps it readable. */
  compact?: boolean;
  /**
   * The accessible name, when "Choose model" is not specific enough — the seat
   * editor passes "Choose the model for Planner", so a screen reader walking a
   * row of seats hears which seat it is choosing for.
   */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ComboboxOption[]>([]);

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

  const shown = value || activeModel || "default";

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
        options={options}
        value={value}
        onChange={onChange}
        emptyLabel="no models in the catalog"
      />
      {compact && <span className="sr-only">{shown}</span>}
    </>
  );
}
