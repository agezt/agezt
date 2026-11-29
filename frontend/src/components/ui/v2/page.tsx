// V2 page scaffold and the three states every view needs.
//
// WHY THIS EXISTS
//
// A view is not a page and a page is not a screen. The console's views grew
// their own shells — `flex h-full min-h-0`, their own loading spinners, their
// own "nothing here" panels and their own error blocks — and each one decided
// the padding, the heading and the empty state again. That is why two views
// that mean the same thing do not look the same thing, and why the loading
// state appears in four different shapes across 36 surfaces.
//
// The V2 plan (docs/CONSOLE-V2-PLAN.md §3.3) makes these four product-level
// primitives: `Page`, `EmptyState`, `LoadingState` and `ErrorState`. This file
// is them.
//
// THE TWO PAGE MODES
//
//   scroll (default) — document flow. The root is `min-h-full`, so the view
//     fills at least the viewport and grows past it when the content is tall;
//     the shell's single `<main overflow-auto>` scrolls the whole page. This is
//     what almost every view wants.
//   fill — a bounded fixed shell for genuine full-height apps (chat stream,
//     graph canvas, kanban board) whose own inner regions scroll.
//
// THE THREE WIDTHS
//
//   readable (default) — centred, capped at max-w-5xl
//   wide — centred, capped very wide (dense dashboards)
//   full — edge to edge (tables, boards, canvases)
//
// The widths and the modes are the SAME contract as the old
// `components/ui/page.tsx` — a V2 surface must be able to move to the new
// scaffold without every call site changing.
import * as React from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import { cn } from "@/app/utils";

export type PageWidth = "readable" | "wide" | "full";
export type PageMode = "scroll" | "fill";

const WIDTH_CLASS: Record<PageWidth, string> = {
  readable: "mx-auto w-full max-w-5xl",
  wide: "mx-auto w-full max-w-[110rem]",
  full: "w-full",
};

/** The page's heading row: icon plate, title, description, actions. */
export function PageHeader({
  icon: Icon,
  title,
  description,
  actions,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start gap-3 px-gutter pt-section", className)}>
      {Icon && (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
          <Icon className="size-4 text-ink-muted" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        {title && (
          <h1 className="truncate font-display text-lg font-semibold text-ink-primary">{title}</h1>
        )}
        {description && <p className="mt-0.5 text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-row-gap">{actions}</div>}
    </div>
  );
}

/**
 * The scroll-safe scaffold every view sits on.
 *
 * The `.view-enter` entrance animation lives on the shell's keyed wrapper, so
 * Page does not re-declare it.
 */
export function Page({
  icon,
  title,
  description,
  actions,
  width = "readable",
  mode = "scroll",
  className,
  headerClassName,
  children,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  width?: PageWidth;
  mode?: PageMode;
  className?: string;
  headerClassName?: string;
  children?: React.ReactNode;
}) {
  const root =
    mode === "fill" ? "flex h-full min-h-0 flex-col gap-block" : "flex min-h-full flex-col gap-block";
  const hasHeader =
    title !== undefined || icon !== undefined || actions !== undefined || description !== undefined;
  return (
    <div className={cn(root, WIDTH_CLASS[width], className)}>
      {hasHeader && (
        <PageHeader
          icon={icon}
          title={title}
          description={description}
          actions={actions}
          className={headerClassName}
        />
      )}
      {mode === "fill" ? (
        // In fill mode the body owns the remaining height so inner panes can
        // scroll; callers give their content `min-h-0 flex-1 overflow-auto`.
        <div className="flex min-h-0 flex-1 flex-col gap-block">{children}</div>
      ) : (
        children
      )}
    </div>
  );
}

/**
 * The one empty state.
 *
 * "Nothing here yet" and "nothing matched" are the same sentence to the
 * operator, so they are the same component: a title, a line of explanation,
 * and — when there is one — the action that would fill the space.
 */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-field-gap rounded-control border border-line-subtle bg-surface-sunken px-gutter py-section text-center",
        className,
      )}
    >
      <span className="flex size-9 items-center justify-center rounded-control border border-line-default bg-surface-raised">
        <Icon className="size-4 text-ink-muted" />
      </span>
      <p className="text-sm font-medium text-ink-primary">{title}</p>
      {description && <p className="max-w-prose text-sm text-ink-muted">{description}</p>}
      {action && <div className="mt-field-gap">{action}</div>}
    </div>
  );
}

/**
 * The one loading state.
 *
 * The label is not decoration: "Loading Runs…" tells the operator WHICH view
 * is still arriving, which is the difference between a page that is working
 * and a page that is broken.
 */
export function LoadingState({ label, className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex h-full min-h-[240px] items-center justify-center", className)}>
      <div className="inline-flex items-center gap-row-gap rounded-control border border-line-default bg-surface-raised px-block py-inline text-sm text-ink-muted shadow-e1">
        <RefreshCw className="size-4 animate-spin" />
        {label ? `Loading ${label}…` : "Loading…"}
      </div>
    </div>
  );
}

/**
 * The one error state.
 *
 * An error is not a dead end: the message says what failed, and the retry
 * button says it can be tried again. A view that swallows its error renders a
 * blank page, which is indistinguishable from a hung daemon.
 */
export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  className,
}: {
  title?: string;
  message?: React.ReactNode;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-field-gap rounded-control border border-line-default bg-surface-sunken px-gutter py-section text-center",
        className,
      )}
    >
      <span className="flex size-9 items-center justify-center rounded-control border border-line-default bg-surface-raised">
        <AlertTriangle className="size-4 text-status-bad" />
      </span>
      <p className="text-sm font-medium text-ink-primary">{title}</p>
      {message && <p className="max-w-prose text-sm text-ink-muted">{message}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-field-gap inline-flex h-control items-center gap-row-gap rounded-control border border-line-control px-inline text-sm text-ink-primary transition-colors hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <RefreshCw className="size-3.5" />
          Try again
        </button>
      )}
    </div>
  );
}
