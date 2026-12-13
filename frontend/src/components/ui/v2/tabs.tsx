// V2 tabs — Radix Tabs under the console's own tokens.
//
// WHY THIS EXISTS
//
// A nav row can hold several views: the row is one destination, and its views
// are facets of it. The old strip was a `role="tablist"` painted by hand —
// the ARIA was right, but the keyboard was not: there were no arrow keys, no
// roving focus, and Home/End did nothing. A tab strip that only responds to
// a click is not a tab strip for a keyboard operator.
//
// Radix Tabs gives the roving focus, the arrow keys, Home/End and the correct
// `aria-selected` state, once.
//
// WHAT IT DOES NOT CHANGE
//
// The tab strip still NAVIGATES: each tab sets its own view's hash. The row
// is presentation; the view id stays the address. So a bookmark, a deep link,
// a help topic and a ⌘K entry all keep working unchanged, and moving from the
// old strip to this one costs no address.
//
// A surface that swaps PANELS under one strip (the AgentDetail shell, V2-3e-7b)
// passes `ViewTabPanel` children: the strip and its panels then share one Radix
// root, so the trigger and the panel are paired the way a hand-rolled
// `role="tablist"` never paired them.
import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/app/utils";

const Tabs = TabsPrimitive.Root;
const TabsList = TabsPrimitive.List;
export interface TabItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /**
   * A count the tab carries — "Wiring 3" says the row has something to look at
   * before the operator opens it. Rendered inside the trigger, after the label.
   */
  badge?: React.ReactNode;
}

/**
 * The tab strip.
 *
 * `value` is the active view id and `onValueChange` is the navigation — the
 * strip never owns the selection, so the address and the strip can never
 * disagree.
 *
 * `children` is for a surface that SWAPS PANELS under the same strip (the
 * AgentDetail shell): each child is a `ViewTabPanel`, so Radix wires
 * `role="tabpanel"` and `aria-controls`/`aria-labelledby` between the trigger
 * and its panel — the pairing a hand-rolled `role="tablist"` does not have.
 * A strip with no panels (the shell's nav rows) passes none and is unchanged.
 */
export function ViewTabs({
  value,
  items,
  onValueChange,
  label,
  className,
  children,
}: {
  value: string;
  items: TabItem[];
  onValueChange: (id: string) => void;
  /** The accessible name of the strip — usually the row's label. */
  label: string;
  className?: string;
  /** The panels, one `ViewTabPanel` per item. */
  children?: React.ReactNode;
}) {
  if (items.length < 2 && !children) return null;
  return (
    <Tabs value={value} onValueChange={onValueChange} className={className}>
      <TabsList
        aria-label={label}
        className="-mt-0.5 mb-block flex flex-wrap items-center gap-field-gap border-b border-line-subtle pb-inline"
      >
        {items.map((item) => (
          <TabsPrimitive.Trigger
            key={item.id}
            value={item.id}
            className={cn(
              "relative inline-flex items-center gap-field-gap rounded-control px-inline py-field-gap text-xs text-ink-muted transition-colors",
              "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
              "hover:bg-surface-sunken hover:text-ink-primary",
              "data-[state=active]:font-semibold data-[state=active]:text-ink-primary",
            )}
          >
            {item.icon && <item.icon className="size-3.5" aria-hidden />}
            {item.label}
            {item.badge}
            <span
              aria-hidden
              className="absolute inset-x-inline -bottom-inline h-0.5 rounded-full bg-accent opacity-0 transition-opacity data-[state=active]:opacity-100"
            />
          </TabsPrimitive.Trigger>
        ))}
      </TabsList>
      {children}
    </Tabs>
  );
}

/**
 * One panel under a `ViewTabs` strip.
 *
 * Radix renders it only while its tab is active, so a panel that reads nothing
 * costs nothing — and an inactive panel is not in the DOM at all, which is what
 * the surface's own `tab === id && …` conditionals used to do by hand.
 */
export function ViewTabPanel({
  value,
  children,
  className,
}: {
  value: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <TabsPrimitive.Content
      value={value}
      className={cn(
        "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
        className,
      )}
    >
      {children}
    </TabsPrimitive.Content>
  );
}
