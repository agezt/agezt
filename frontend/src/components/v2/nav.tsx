// The navigation: one column of sections in words, with the pages of the open section
// under it.
//
// It used to be two columns, a rail of eight icons with 9 px captions and a list beside
// it. Two levels fit one column, and a word is quicker to find than an icon. Opening a
// section only opens it: the page changes when one of its rows is pressed.
import * as React from "react";
import { cn } from "@/app/utils";
import { NAV_GROUPS, groupForView, rowForView, type NavRow } from "@/nav";
import { v2RowsFor } from "./talk/routing";

const focus = "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";

function Count({ n, what }: { n: number; what: string }) {
  if (n <= 0) return null;
  const shown = n > 99 ? "99+" : String(n);
  return (
    <span
      className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-signal px-1.5 text-xs font-semibold tabular-nums text-signal-ink"
      title={`${n} ${what}`}
      aria-label={`${shown} ${what}`}
    >
      {shown}
    </span>
  );
}

export function SectionNav({
  active,
  openSection,
  onSectionChange,
  onSelect,
  unseenAlerts,
  activeRunCount,
}: {
  /** The view on screen. */
  active: string;
  /** The section whose rows are shown; it can differ from the view's own. */
  openSection: string;
  onSectionChange: (id: string) => void;
  onSelect: (id: string) => void;
  unseenAlerts: number;
  activeRunCount: number;
}) {
  return (
    <ul className="flex flex-col gap-0.5">
      {NAV_GROUPS.map((g) => {
        const rows = v2RowsFor(g);
        // A section with one page is that page; there is nothing to open.
        const only = rows.length === 1 ? rows[0].views[0].id : null;
        const open = !only && openSection === g.id;
        const current = groupForView[active] === g.id;
        return (
          <li key={g.id}>
            <button
              type="button"
              onClick={() => (only ? onSelect(only) : onSectionChange(g.id))}
              aria-label={g.label}
              aria-expanded={only ? undefined : open}
              aria-current={only && current ? "page" : undefined}
              className={cn(
                "flex h-10 w-full items-center gap-row-gap rounded-lg px-inline text-left text-sm transition-colors",
                focus,
                only && current && "bg-surface-canvas shadow-e1",
                current || open ? "font-semibold text-ink-primary" : "text-ink-secondary hover:bg-surface-inset hover:text-ink-primary",
              )}
            >
              <g.icon className={cn("size-[1.125rem] shrink-0", current ? "text-ink-primary" : "text-ink-muted")} aria-hidden />
              <span className="truncate">{g.label}</span>
              {!open && g.id === "work" && <Count n={unseenAlerts} what="new alerts" />}
            </button>
            {open && (
              <ul className="mb-field-gap flex flex-col gap-0.5">
                {rows.map((row) => (
                  <li key={row.id}>
                    <Row row={row} active={active} onSelect={onSelect}>
                      {row.id === "needs" && <Count n={unseenAlerts} what="new alerts" />}
                      {row.id === "runs" && activeRunCount > 0 && (
                        <span className="ml-auto text-xs font-normal tabular-nums text-ink-muted">{activeRunCount} running</span>
                      )}
                    </Row>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Row({
  row,
  active,
  onSelect,
  children,
}: {
  row: NavRow;
  active: string;
  onSelect: (id: string) => void;
  children?: React.ReactNode;
}) {
  // A deep link into any facet (`#chains`) lights up the row that owns it.
  const on = rowForView[active]?.id === row.id;
  return (
    <button
      type="button"
      onClick={() => onSelect(row.views[0].id)}
      aria-label={row.label}
      aria-current={on ? "page" : undefined}
      className={cn(
        "flex h-9 w-full items-center rounded-lg pl-[2.625rem] pr-inline text-left text-sm transition-colors",
        focus,
        on
          ? "bg-surface-canvas font-semibold text-ink-primary shadow-e1"
          : "text-ink-secondary hover:bg-surface-inset hover:text-ink-primary",
      )}
    >
      <span className="truncate">{row.label}</span>
      {children}
    </button>
  );
}
