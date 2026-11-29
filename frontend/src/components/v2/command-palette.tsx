// V2 command palette — Radix Dialog over the console's own filter.
//
// WHY THIS EXISTS
//
// The palette is the console's keyboard surface: from anywhere, ⌘K reaches
// every view, every action, every agent and every recent run. The old
// implementation was a fixed overlay with its own focus handling — it focused
// the input on the next frame, tracked a selected index by hand, trapped
// ArrowUp/ArrowDown/Enter/Escape in its own key handler, and scrolled the
// selected row into view with a `querySelector`.
//
// All of that is behaviour, and behaviour is what Radix ships. The old
// palette also had no dialog semantics at all: no `role="dialog"`, no
// `aria-modal`, no focus trap, and Escape was handled only while the input
// had focus.
//
// This file keeps exactly one thing of the old palette — `filterCommands`,
// the ranking — and takes the rest from Radix:
//
//   - the dialog semantics, the focus trap, the scroll lock, the Escape
//     handling and the focus restore come from Radix Dialog;
//   - the combobox/listbox semantics come from the markup below, wired by
//     `aria-activedescendant` (the input keeps focus, the selection moves —
//     the pattern a screen reader expects from a typeahead).
//
// THE GROUPS ARE THE POINT
//
// A palette that returns a flat list of thirty-five views is a worse palette
// than a search box, because the operator has to know the name of what they
// are looking for. The groups answer "what is this?" before the operator has
// to: Go to (views), Action, Open agent, Open run.
import * as React from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { cn } from "@/app/utils";
import { filterCommands, type CommandItem } from "@/lib/commands";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/v2/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";

export function CommandPalette({
  open,
  onClose,
  items,
}: {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}) {
  const [q, setQ] = React.useState("");
  const [sel, setSel] = React.useState(0);
  const listRef = React.useRef<HTMLUListElement>(null);

  const results = React.useMemo(() => filterCommands(items, q), [items, q]);

  // Reset the query and the selection each time the palette opens.
  React.useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  // Clamp the selection as the result set changes.
  React.useEffect(() => {
    setSel((s) => Math.min(s, Math.max(0, results.length - 1)));
  }, [results.length]);

  // Keep the selected row in view. `scrollIntoView` is optional because it
  // does not exist in every DOM (jsdom has no layout, so it has no scrolling
  // either) — and a missing scroll helper must not take the palette down.
  React.useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [sel]);

  function choose(i: number) {
    const item = results[i];
    if (!item) return;
    onClose();
    item.run();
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
  const groups = new Map<string, { item: CommandItem; idx: number }[]>();
  results.forEach((item) => {
    flat++;
    const arr = groups.get(item.group) || [];
    arr.push({ item, idx: flat });
    groups.set(item.group, arr);
  });

  const listId = "v2-palette-list";
  const selectedId = results.length > 0 ? `v2-palette-option-${sel}` : undefined;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md" hideClose className="top-[12vh] translate-y-0 p-0">
        <VisuallyHidden>
          <DialogTitle>Command palette</DialogTitle>
          <DialogDescription>Search every view, action, agent and recent run.</DialogDescription>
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
            aria-label="Search views, actions, agents and runs"
            autoComplete="off"
            spellCheck={false}
            placeholder="Jump to a view, run an action, open a run…"
            className="h-11 flex-1 bg-transparent text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:outline-none"
          />
          <kbd className="rounded-control border border-line-default px-field-gap py-0.5 text-xs text-ink-muted">esc</kbd>
        </div>

        <div className="h-px bg-line-subtle" />

        <ul ref={listRef} id={listId} role="listbox" aria-label="Results" className="max-h-[55vh] overflow-auto py-field-gap">
          {results.length === 0 ? (
            <li role="presentation" className="px-inline py-section text-center text-sm text-ink-muted">
              no matches
            </li>
          ) : (
            [...groups.entries()].map(([group, rows]) => (
              <li role="group" aria-label={group} key={group}>
                <div className="px-inline pb-0.5 pt-row-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
                  {group}
                </div>
                <ul role="presentation">
                  {rows.map(({ item, idx }) => (
                    <li
                      key={item.id}
                      id={`v2-palette-option-${idx}`}
                      role="option"
                      aria-selected={idx === sel}
                      data-i={idx}
                      onMouseEnter={() => setSel(idx)}
                      onClick={() => choose(idx)}
                      className={cn(
                        "mx-field-gap flex cursor-pointer items-center gap-row-gap rounded-control px-inline py-field-gap text-sm",
                        "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                        idx === sel
                          ? "bg-accent/10 text-accent"
                          : "text-ink-primary hover:bg-surface-sunken",
                      )}
                    >
                      <span className="truncate">{item.label}</span>
                      {item.hint && <span className="ml-auto shrink-0 text-xs text-ink-muted">{item.hint}</span>}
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
