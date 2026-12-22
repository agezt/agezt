import * as React from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/app/utils";

// Disclosure — the console's progressive-disclosure primitive, on the V2
// semantic tokens.
//
// WHY IT MOVED UP
//
// The legacy `components/ui/disclosure.tsx` was the one primitive the V2 layer
// had no counterpart for: `controls.tsx` ships a Radix Accordion, but the
// legacy consumers (the Agent Detail shell, the incident page, Voice Setup)
// need the same "children stay mounted while folded" contract the old
// primitive had — a collapsed region keeps its content in the DOM and just
// clips it, so lazy data and role-based queries do not disappear. V2-4 deleted
// the legacy `components/ui/` layer, so the primitive moved here with its
// contract intact and its paint on the V2 tokens (no legacy flat colour).
//
// A chevron button toggles an animated region (the CSS grid 0fr↔1fr height
// trick, no JS measuring), reduced-motion aware, keyboard-accessible
// (`aria-expanded` / `aria-controls`).
export function Disclosure({
  summary,
  children,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  className,
  summaryClassName,
  contentClassName,
}: {
  summary: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
  /** Controlled open state. Omit for self-managed (uncontrolled) behavior. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  summaryClassName?: string;
  contentClassName?: string;
}) {
  const [uncontrolled, setUncontrolled] = React.useState(defaultOpen);
  const open = controlledOpen ?? uncontrolled;
  const regionId = React.useId();
  const toggle = () => {
    const next = !open;
    if (controlledOpen === undefined) setUncontrolled(next);
    onOpenChange?.(next);
  };
  return (
    <div className={cn("min-w-0", className)}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={regionId}
        className={cn(
          "flex w-full items-center gap-row-gap rounded-control px-field-gap py-1.5 text-left text-sm font-medium text-ink-primary transition-colors hover:bg-surface-sunken",
          "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
          summaryClassName,
        )}
      >
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 text-ink-muted transition-transform duration-200 motion-reduce:transition-none",
            open && "rotate-90",
          )}
          aria-hidden
        />
        <span className="min-w-0 flex-1">{summary}</span>
      </button>
      <div
        className={cn(
          "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        {/* Children stay mounted when collapsed (visually clipped by the 0fr
            grid row + overflow) so lazy data and role-based queries survive. */}
        <div id={regionId} className={cn("overflow-hidden", contentClassName)}>
          <div className="pt-1">{children}</div>
        </div>
      </div>
    </div>
  );
}

// Advanced — a Disclosure preset for "everything I don't need until I ask":
// power settings, diagnostics, contracts. Collapsed by default, labelled,
// low-key.
export function Advanced({
  children,
  label = "Advanced",
  defaultOpen = false,
  className,
}: {
  children: React.ReactNode;
  label?: string;
  defaultOpen?: boolean;
  className?: string;
}) {
  return (
    <Disclosure
      defaultOpen={defaultOpen}
      className={className}
      summary={
        <span className="text-xs font-semibold uppercase tracking-normal text-ink-muted">{label}</span>
      }
    >
      {children}
    </Disclosure>
  );
}
