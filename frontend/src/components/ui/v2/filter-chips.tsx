// V2 filter chips — the count-carrying filter row.
//
// WHY THIS EXISTS
//
// The console filtered its lists in three different ways, and each way wrote
// its own chips: the legacy `Segmented` control (a 127-line hand-rolled
// radiogroup), the Runs table's own row of `<button aria-pressed>` chips, and
// the Schedules page's filter bar.
//
// The Runs chips were the honest one — a pressed/unpressed button per bucket
// with the count beside the label — so they are what this file generalises.
// The count is the point: a filter that says "Attention" without saying "3"
// makes the operator open every bucket to find out.
//
// THE MARKUP IS THE CONTRACT
//
// This component renders exactly the markup the Runs table rendered before
// it: a `role="group"` with an accessible name, one `<button>` per filter
// with `aria-pressed` telling the toggle state, and the count in a
// `tabular-nums` span so a changing count does not make the row jitter.
//
// It is a TOGGLE, not a radio group: a radio group says "exactly one of these
// is selected", which is true of a filter set only until the operator wants
// to go back to "All". `aria-pressed` says the true thing — this bucket is
// on, or it is not.
import * as React from "react";
import { cn } from "@/app/utils";

/** One filter: the value it selects, the word it shows, the number it counts. */
export type FilterChip<T extends string> = {
  id: T;
  label: string;
  count?: number;
};

/**
 * The filter row.
 *
 * The count is optional because a filter may have no number to report (a
 * free-text search, a "clear" chip); when it is absent, nothing is printed.
 */
export function FilterChips<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  items: FilterChip<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("flex flex-wrap items-center gap-field-gap", className)}
    >
      {items.map((item) => {
        const on = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(item.id)}
            className={cn(
              "inline-flex h-7 items-center gap-field-gap rounded-control border px-row-gap text-xs transition-colors",
              "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
              on
                ? "border-accent bg-accent/10 font-semibold text-accent"
                : "border-line-default text-ink-muted hover:border-line-control hover:text-ink-primary",
            )}
          >
            {item.label}
            {item.count !== undefined && (
              <span className="tabular-nums opacity-70">{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
