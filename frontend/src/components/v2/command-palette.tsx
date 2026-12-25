// The command palette (ctrl+K): every page, action, agent and recent run, by typing.
//
// The input keeps the focus while the choice moves (`aria-activedescendant`), which is
// what a screen reader expects of a list that filters as you type. The groups say what a
// result is, so a run is not taken for a page.
import * as React from "react";
import { Search } from "lucide-react";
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
      <DialogContent size="md" hideClose className="top-[12vh] max-w-xl translate-y-0 p-0">
        <VisuallyHidden>
          <DialogTitle>Command palette</DialogTitle>
          <DialogDescription>Search every page, action, agent and recent run.</DialogDescription>
        </VisuallyHidden>

        <div className="flex items-center gap-row-gap px-inline">
          <Search className="size-5 shrink-0 text-ink-muted" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={selectedId}
            aria-label="Search pages, actions, agents and runs"
            autoComplete="off"
            spellCheck={false}
            placeholder="Find a page, an action, an agent or a run"
            className="h-14 min-w-0 flex-1 bg-transparent text-base text-ink-primary outline-none placeholder:text-ink-muted focus-visible:outline-none"
          />
          <kbd className="max-sm:hidden">Esc</kbd>
        </div>

        <div className="h-px bg-line-subtle" />

        <ul ref={listRef} id={listId} role="listbox" aria-label="Results" className="max-h-[55vh] overflow-auto px-field-gap pb-field-gap">
          {results.length === 0 ? (
            <li role="presentation" className="px-row-gap py-block text-sm text-ink-muted">
              No matches for “{q.trim()}”.
            </li>
          ) : (
            [...groups.entries()].map(([group, rows]) => (
              <li role="group" aria-label={group} key={group}>
                <div className="px-row-gap pb-1 pt-inline text-xs text-ink-muted">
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
                        "flex cursor-pointer items-center gap-inline rounded-lg px-row-gap py-field-gap text-sm text-ink-primary",
                        "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                        idx === sel && "bg-surface-inset",
                      )}
                    >
                      <span className="min-w-0 truncate">{item.label}</span>
                      {item.hint && item.hint !== item.label && <span className="ml-auto max-w-[45%] truncate text-xs text-ink-muted">{item.hint}</span>}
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
