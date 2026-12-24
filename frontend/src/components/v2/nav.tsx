// V2 navigation — the section rail and the item list.
//
// WHY THIS EXISTS
//
// The old nav had two levels painted by hand: a column of section buttons and
// a list of that section's rows. The structure is right — a section is a job,
// a row is a noun — but three things were wrong with it:
//
//   1. **The active state was a colour.** The active row was tinted with the
//      section's hue through a JavaScript-computed `oklch()` string, so the
//      active row did not follow the operator's accent, and the colour was a
//      literal no theme could change.
//   2. **`aria-current` was missing.** The nav told a screen reader which row
//      was on screen by its tint alone.
//   3. **The mobile drawer was a hand-rolled modal.** App.tsx carried its own
//      focus trap, its own scroll lock and its own Escape handling for a
//      dialog that Radix already ships.
//
// This file keeps the structure and fixes all three. The section hues move
// into the token file (`--section-talk-hue` …) and the ACTIVE state moves to
// the accent, which is the product's own "you are here" colour.
//
// THE CONTRACT THE E2E SUITE HOLDS
//
// The e2e specs drive the console through `getByRole("navigation")` and read
// the section and row buttons out of it, in this order:
//
//   1. exactly ONE `navigation` landmark (the drawer adds a second one only
//      while it is open);
//   2. the section buttons FIRST, each with its section label as the
//      accessible name (`aria-label`, because the visible label is a 9px
//      caption);
//   3. then the row buttons, each with its row label as its text.
//
// The order matters: the specs pick the first match for a section and the
// last match for a row, so a row that shares a section's name must come
// after the section button. That is the order below.
import * as React from "react";
import { cn } from "@/app/utils";
import { NAV_GROUPS, rowForView, type NavGroup, type NavRow } from "@/nav";
import { v2RowsFor } from "./talk/routing";

/** The eight sections, in rail order. */
const SECTION_ORDER = NAV_GROUPS;

/**
 * The section rail — one column of eight buttons.
 *
 * The rail is a set of peer targets, not a list of options, so it is a plain
 * `<nav>` of buttons with `aria-current` on the active one — not a
 * `radiogroup`, which would promise that exactly one is selected and that
 * arrow keys move between them.
 */
export function SectionRail({
  activeGroupId,
  navSection,
  onSectionChange,
  unseenAlerts,
  activeRunCount,
  className,
}: {
  /** The section the CURRENT view belongs to — this is the one that is "on". */
  activeGroupId: string;
  /** The section whose rows the list is showing. */
  navSection: string;
  onSectionChange: (id: string) => void;
  unseenAlerts: number;
  activeRunCount: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-field-gap overflow-y-auto border-r border-line-subtle p-field-gap",
        className,
      )}
    >
      {SECTION_ORDER.map((g) => {
        const browsing = navSection === g.id;
        const isCurrent = activeGroupId === g.id;
        const badge = (g.id === "observe" ? unseenAlerts : 0) + (g.id === "govern" ? activeRunCount : 0);
        return (
          <button
            key={g.id}
            type="button"
            onClick={() => onSectionChange(g.id)}
            title={g.label}
            aria-label={g.label}
            aria-current={isCurrent ? "page" : undefined}
            className={cn(
              "group relative flex size-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-control transition-colors",
              "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
              browsing
                ? "bg-surface-sunken text-ink-primary"
                : "text-ink-muted hover:bg-surface-sunken hover:text-ink-primary",
            )}
          >
            {/* The active section carries the accent; the others keep their own
                hue as a tint, so the rail still reads as a map. */}
            <g.icon
              className={cn(
                "size-5 transition-colors",
                isCurrent ? "text-accent" : "section-tint",
              )}
            />
            <span className="text-[9px] font-semibold leading-none tracking-normal">{g.label}</span>
            {isCurrent && !browsing && (
              <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-accent" />
            )}
            {badge > 0 && (
              <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-3.5 items-center justify-center rounded-full bg-status-bad px-0.5 text-[9px] font-bold leading-3.5 text-ink-inverted">
                {badge > 99 ? "99+" : badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The item list — the shown section's rows.
 *
 * A row is active when the current VIEW is one of its facets, so a deep link
 * into any facet (`#models`) lights up the row that owns it.
 */
export function ItemList({
  group,
  active,
  onSelect,
  unseenAlerts,
  activeRunCount,
  footer,
  className,
}: {
  group: NavGroup;
  active: string;
  onSelect: (id: string) => void;
  unseenAlerts: number;
  activeRunCount: number;
  /** The build provenance footer (M971). */
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex w-52 shrink-0 flex-col gap-field-gap overflow-y-auto p-row-gap", className)}>
      <div
        className={cn(
          "flex items-center gap-field-gap px-inline pb-field-gap pt-field-gap text-xs font-bold uppercase tracking-normal",
          "section-tint",
        )}
        style={{ "--section-hue": `var(--section-${group.id}-hue)` } as React.CSSProperties}
      >
        <group.icon className="size-3.5" />
        {group.label}
      </div>
      {v2RowsFor(group).map((row) => (
        <ItemRow
          key={row.id}
          row={row}
          active={active}
          onSelect={onSelect}
          unseenAlerts={unseenAlerts}
          activeRunCount={activeRunCount}
        />
      ))}
      {footer && <div className="mt-auto px-inline pt-block text-xs leading-tight text-ink-muted">{footer}</div>}
    </div>
  );
}

/** One row of the item list. */
function ItemRow({
  row,
  active,
  onSelect,
  unseenAlerts,
  activeRunCount,
}: {
  row: NavRow;
  active: string;
  onSelect: (id: string) => void;
  unseenAlerts: number;
  activeRunCount: number;
}) {
  const isOn = rowForView[active]?.id === row.id;
  return (
    <button
      type="button"
      // Selecting a row lands on its first view; the row's tab strip takes
      // over from there.
      onClick={() => onSelect(row.views[0].id)}
      // Name the facets a row holds. The sidebar shows the destination, so a
      // view folded into it is a word the operator can no longer see — and
      // "where did Roster go?" is what that costs.
      title={row.views.length > 1 ? `${row.label}: ${row.views.map((v) => v.label).join(" · ")}` : row.label}
      aria-current={isOn ? "page" : undefined}
      className={cn(
        "relative flex shrink-0 items-center gap-row-gap rounded-control px-inline py-row-gap text-left text-sm transition-colors",
        "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
        isOn
          ? "bg-accent/10 font-semibold text-accent"
          : "text-ink-muted hover:bg-surface-sunken hover:text-ink-primary",
      )}
    >
      {isOn && <span className="absolute inset-y-1 left-0 w-[3px] rounded-r-full bg-accent" />}
      <row.icon className="size-4 shrink-0" />
      <span className="truncate">{row.label}</span>
      {row.id === "overview" && unseenAlerts > 0 && (
        <span
          className="ml-auto inline-flex min-w-4 items-center justify-center rounded-full bg-status-bad px-1 text-xs font-semibold leading-4 text-ink-inverted"
          title={`${unseenAlerts} new alert${unseenAlerts === 1 ? "" : "s"} — the agent flagged something`}
          aria-label={`${unseenAlerts} unseen alerts`}
        >
          {unseenAlerts > 99 ? "99+" : unseenAlerts}
        </span>
      )}
      {row.id === "oversight" && activeRunCount > 0 && (
        <span
          className="ml-auto inline-flex min-w-4 items-center justify-center rounded-full bg-accent/20 px-1 text-xs font-semibold leading-4 text-accent"
          title={`${activeRunCount} run${activeRunCount === 1 ? "" : "s"} in flight`}
          aria-label={`${activeRunCount} active runs`}
        >
          {activeRunCount > 99 ? "99+" : activeRunCount}
        </span>
      )}
    </button>
  );
}
