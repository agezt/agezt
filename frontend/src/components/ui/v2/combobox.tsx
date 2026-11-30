// V2 combobox — a searchable listbox in a dialog.
//
// WHY THIS EXISTS
//
// The console has two searchable pickers that each implemented the same
// behaviour by hand: the model picker (389 lines, its own modal, its own
// focus handling, its own ArrowUp/ArrowDown/Enter handling) and the agent
// picker (134 lines, the same again). The V2 plan (§3.2) lists Combobox among
// the primitives that were NOT installed in V2-1 and that land "with the
// surface that needs it" — V2-3a's pickers are that surface.
//
// Radix ships no combobox: there is no `@radix-ui/react-combobox`. So this
// file builds one on the two Radix pieces that DO carry the hard parts —
// Dialog (the focus trap, the scroll lock, the Escape handling, the focus
// restore) and the listbox markup below — and keeps the one thing the
// console already had right: the ranking, in `filterOptions`.
//
// THE PATTERN
//
// The input is the combobox and keeps the focus; the selection MOVES. That is
// the typeahead pattern a screen reader expects, and it is why this is
// `aria-activedescendant` rather than a roving `tabIndex` over the options:
// the operator types, and never loses the caret.
//
//   input  role="combobox" aria-expanded aria-controls aria-activedescendant
//   list   role="listbox"
//   group  role="group" aria-label="…"
//   item   role="option" aria-selected
import * as React from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { cn } from "@/app/utils";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/v2/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";

/** One row of the listbox. */
export interface ComboboxOption {
  /** The stable identity of the option — what `onChange` receives. */
  id: string;
  /** The visible label. */
  label: string;
  /** A secondary line: the model id, the agent's state, the profile's hint. */
  hint?: string;
  /** The group heading this option sits under. */
  group?: string;
  /** Extra words the search matches but the operator never sees. */
  keywords?: string;
}

/**
 * The ranking: a case-insensitive substring match over the label, the hint and
 * the keywords. The label match wins over the others, so typing the visible
 * name puts that option first.
 */
export function filterOptions(options: ComboboxOption[], query: string): ComboboxOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  const scored: { option: ComboboxOption; score: number }[] = [];
  for (const option of options) {
    const label = option.label.toLowerCase();
    let score = -1;
    if (label.startsWith(q)) score = 0;
    else if (label.includes(q)) score = 1;
    else if (option.hint?.toLowerCase().includes(q)) score = 2;
    else if (option.keywords?.toLowerCase().includes(q)) score = 3;
    if (score >= 0) scored.push({ option, score });
  }
  return scored.sort((a, b) => a.score - b.score).map((s) => s.option);
}

/**
 * The combobox.
 *
 * The caller owns the open state, so the trigger can live anywhere — a
 * composer row, a filter field, a page header.
 */
export function Combobox({
  open,
  onOpenChange,
  title,
  description,
  placeholder = "Search…",
  options,
  value,
  onChange,
  emptyLabel = "no matches",
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The dialog's accessible name — the visible trigger label is not enough. */
  title: string;
  /** The dialog's description, read after the title. */
  description?: string;
  placeholder?: string;
  options: ComboboxOption[];
  /** The currently selected option id. */
  value?: string;
  /** Called with the chosen option's id. */
  onChange: (id: string) => void;
  emptyLabel?: string;
  className?: string;
}) {
  const [q, setQ] = React.useState("");
  const [sel, setSel] = React.useState(0);
  const listRef = React.useRef<HTMLUListElement>(null);

  const results = React.useMemo(() => filterOptions(options, q), [options, q]);

  // A fresh search each time it opens — the previous query is not what the
  // operator asked for now.
  React.useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  // Clamp the selection as the result set changes under it.
  React.useEffect(() => {
    setSel((s) => Math.min(s, Math.max(0, results.length - 1)));
  }, [results.length]);

  // Keep the selected row in view. `scrollIntoView` is optional: jsdom has no
  // layout and therefore no scrolling, and a missing scroll helper must not
  // take the picker down.
  React.useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [sel]);

  function choose(i: number) {
    const option = results[i];
    if (!option) return;
    onChange(option.id);
    onOpenChange(false);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(sel);
    }
  }

  // Group the results for display while keeping a flat index for the keyboard.
  let flat = -1;
  const groups = new Map<string, { option: ComboboxOption; idx: number }[]>();
  results.forEach((option) => {
    flat++;
    const arr = groups.get(option.group || "") || [];
    arr.push({ option, idx: flat });
    groups.set(option.group || "", arr);
  });

  const listId = "v2-combobox-list";
  const selectedId = results.length > 0 ? `v2-combobox-option-${sel}` : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" hideClose className="top-[12vh] translate-y-0 p-0">
        <VisuallyHidden>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </VisuallyHidden>

        <div className="flex items-center gap-row-gap px-inline">
          <Search className="size-4 shrink-0 text-ink-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={selectedId}
            aria-label={title}
            autoComplete="off"
            spellCheck={false}
            placeholder={placeholder}
            className="h-11 flex-1 bg-transparent text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:outline-none"
          />
          <kbd className="rounded-control border border-line-default px-field-gap py-0.5 text-xs text-ink-muted">esc</kbd>
        </div>

        <div className="h-px bg-line-subtle" />

        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={title}
          className={cn("max-h-[55vh] overflow-auto py-field-gap", className)}
        >
          {results.length === 0 ? (
            <li role="presentation" className="px-inline py-section text-center text-sm text-ink-muted">
              {emptyLabel}
            </li>
          ) : (
            [...groups.entries()].map(([group, rows]) => (
              <li role="group" aria-label={group || undefined} key={group || "ungrouped"}>
                {group && (
                  <div className="px-inline pb-0.5 pt-row-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
                    {group}
                  </div>
                )}
                <ul role="presentation">
                  {rows.map(({ option, idx }) => (
                    <li
                      key={option.id}
                      id={`v2-combobox-option-${idx}`}
                      role="option"
                      aria-selected={option.id === value || idx === sel}
                      data-i={idx}
                      onMouseEnter={() => setSel(idx)}
                      onClick={() => choose(idx)}
                      className={cn(
                        "mx-field-gap flex cursor-pointer items-center gap-row-gap rounded-control px-inline py-field-gap text-sm",
                        "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                        idx === sel ? "bg-accent/10 text-accent" : "text-ink-primary hover:bg-surface-sunken",
                      )}
                    >
                      <span className="truncate">{option.label}</span>
                      {option.hint && <span className="ml-auto shrink-0 text-xs text-ink-muted">{option.hint}</span>}
                      {idx === sel && <CornerDownLeft className="size-3.5 shrink-0 text-ink-muted" />}
                    </li>
                  ))}
                </ul>
              </li>
            ))
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
