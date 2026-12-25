// V2 button and badge.
//
// WHY THIS EXISTS
//
// V2-1b built the primitive layer out of the Radix packages the console
// already needed: Dialog, DropdownMenu, Select, Tabs, Popover, Switch,
// Checkbox, RadioGroup, ToggleGroup, Accordion, Label. It deliberately left
// out the two pieces that are NOT Radix components but are still primitives —
// the button and the badge — because nothing in V2-1 or V2-2 needed them.
//
// V2-3a does: the Talk surface is a composer, a thread and a row of controls,
// and it cannot borrow the legacy `components/ui/button.tsx` without giving
// the V2 layer a second vocabulary.
//
// THE TWO TEETH OF THIS FILE
//
//   1. A V2 component may not import the legacy primitive layer. That is
//      checked by `src/ds.v2.test.ts` — this file is what makes that check
//      satisfiable rather than aspirational.
//   2. The V2 layer names no legacy flat colour. That is checked by
//      `src/tokens.v2.test.ts`; every class below is a semantic token.
import * as React from "react";
import { cn } from "@/app/utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "icon";

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  // The filled accent with inverted ink: the one high-emphasis action on a
  // surface. `text-ink-inverted` is the token measured against the accent in
  // both themes by the contrast gate.
  primary: "bg-ink-primary text-ink-inverted hover:bg-ink-secondary",
  secondary:
    "border border-line-default bg-surface-raised text-ink-primary hover:border-line-control hover:bg-surface-sunken",
  ghost: "text-ink-muted hover:bg-surface-sunken hover:text-ink-primary",
  danger:
    "border border-status-bad text-status-bad hover:bg-status-bad hover:text-ink-inverted",
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: "h-8 px-row-gap text-xs",
  md: "h-control px-inline text-sm",
  // An icon-only control: a square hit area with no horizontal padding. The
  // legacy primitive had this size and the cut's surviving header widgets
  // (accent, theme, advanced, refresh) are its only call sites.
  icon: "size-9 p-0 [&_svg:not([class*=size-])]:size-4",
};

/**
 * The V2 button.
 *
 * `type="button"` is the default on purpose: a button inside a form that
 * submits by accident is a bug the browser's default (`submit`) makes easy to
 * write and hard to notice.
 */
export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
  }
>(({ className, variant = "secondary", size = "md", type = "button", ...props }, ref) => (
  <button
    ref={ref}
    type={type}
    className={cn(
      "inline-flex shrink-0 items-center justify-center gap-field-gap whitespace-nowrap rounded-control font-medium transition-colors [&_svg]:shrink-0",
      "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
      "disabled:pointer-events-none disabled:opacity-50",
      VARIANT_CLASS[variant],
      SIZE_CLASS[size],
      className,
    )}
    {...props}
  />
));
Button.displayName = "Button";

/**
 * The link that looks like a button.
 *
 * A destination is a LINK, not a button: it has an address, it can be copied,
 * bookmarked and opened in a new tab. The V2 button cannot be one — it renders
 * a `<button>`, and a `<button>` that navigates is a control that lies about
 * what it is (middle-click does nothing, "copy link address" does not exist,
 * and a screen reader announces a button where a link belongs).
 *
 * So the link is its own primitive, wearing the same four variants and the two
 * sizes as the button — one vocabulary, two elements.
 */
export const ButtonLink = React.forwardRef<
  HTMLAnchorElement,
  React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
  }
>(({ className, variant = "ghost", size = "md", ...props }, ref) => (
  <a
    ref={ref}
    className={cn(
      "inline-flex shrink-0 items-center justify-center gap-field-gap whitespace-nowrap rounded-control font-medium transition-colors [&_svg]:shrink-0",
      "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
      VARIANT_CLASS[variant],
      SIZE_CLASS[size],
      className,
    )}
    {...props}
  />
));
ButtonLink.displayName = "ButtonLink";

export type BadgeTone = "neutral" | "accent" | "good" | "warn" | "bad" | "info";

const TONE_CLASS: Record<BadgeTone, string> = {
  neutral: "bg-surface-inset text-ink-secondary",
  accent: "bg-accent/10 text-accent",
  good: "bg-status-good/10 text-status-good",
  warn: "bg-status-warn/10 text-status-warn",
  bad: "bg-status-bad/10 text-status-bad",
  info: "bg-status-info/10 text-status-info",
};

/** The V2 badge — a status word, not a button. */
export function Badge({
  tone = "neutral",
  className,
  title,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  /**
   * The badge's explanation.
   *
   * A badge says one word — "frequent", "cooldown 15m" — and the reason
   * behind it is longer than a badge can hold, so it lives in the tooltip.
   */
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex w-fit max-w-full items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
        TONE_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
