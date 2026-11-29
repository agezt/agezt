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
import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/app/utils";

const Tabs = TabsPrimitive.Root;
const TabsList = TabsPrimitive.List;
export interface TabItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}

/**
 * The tab strip.
 *
 * `value` is the active view id and `onValueChange` is the navigation — the
 * strip never owns the selection, so the address and the strip can never
 * disagree.
 */
export function ViewTabs({
  value,
  items,
  onValueChange,
  label,
  className,
}: {
  value: string;
  items: TabItem[];
  onValueChange: (id: string) => void;
  /** The accessible name of the strip — usually the row's label. */
  label: string;
  className?: string;
}) {
  if (items.length < 2) return null;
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
            <span
              aria-hidden
              className="absolute inset-x-inline -bottom-inline h-0.5 rounded-full bg-accent opacity-0 transition-opacity data-[state=active]:opacity-100"
            />
          </TabsPrimitive.Trigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
