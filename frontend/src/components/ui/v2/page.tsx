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
import { AlertTriangle, RefreshCw } from "lucide-react";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { Face } from "@/components/Face";

export type PageWidth = "readable" | "wide" | "full";
export type PageMode = "scroll" | "fill";

const WIDTH_CLASS: Record<PageWidth, string> = {
  readable: "w-full max-w-6xl",
  wide: "w-full max-w-[110rem]",
  full: "w-full",
};

/** The page's heading row. `icon` is accepted for the call sites and not drawn: the
 *  navigation already shows it. */
export function PageHeader({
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
    <div className={cn("pt-section", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-section gap-y-field-gap">
        {title && <h1 className="min-w-0 text-2xl font-semibold text-ink-primary">{title}</h1>}
        {actions && <div className="flex flex-wrap items-center gap-field-gap">{actions}</div>}
      </div>
      {description && <p className="mt-field-gap max-w-prose text-base text-ink-muted">{description}</p>}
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

/** A titled part of a page. It has no box: space and the heading set it apart. `aside`
 *  holds what belongs to the title, such as a count or one action. */
export function Section({
  title,
  note,
  aside,
  className,
  children,
}: {
  title: string;
  /** One line that says what the part is for, where the title cannot. */
  note?: React.ReactNode;
  aside?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  const id = React.useId();
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-inline", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-block gap-y-field-gap">
        <h2 id={id} className="text-lg font-semibold text-ink-primary">
          {title}
        </h2>
        {aside && <div className="flex flex-wrap items-center gap-field-gap text-sm text-ink-muted">{aside}</div>}
        {note && (
          <div className="w-full">
            <p className="max-w-prose text-sm text-ink-muted">{note}</p>
          </div>
        )}
      </div>
      {children}
    </section>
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
    <div className={cn("flex items-start gap-block rounded-xl bg-surface-sunken p-gutter", className)}>
      <Face slug="nobody" shape="circle" mood="asleep" muted size={44} />
      <div className="min-w-0">
        <p className="font-display text-lg font-semibold text-ink-primary">{title}</p>
        {description && <p className="mt-1 max-w-prose text-sm text-ink-muted">{description}</p>}
        {action && <div className="mt-inline">{action}</div>}
      </div>
    </div>
  );
}

/** A first load of a panel that has no skeleton of its own. */
export function LoadingState({ label, className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex h-full min-h-[240px] items-center justify-center", className)} role="status">
      <div className="inline-flex items-center gap-row-gap text-sm text-ink-muted">
        <Face slug="nobody" shape="circle" mood="working" muted size={28} />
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
    <div className={cn("flex items-start gap-inline rounded-xl bg-status-bad/10 p-gutter", className)} role="alert">
      <AlertTriangle className="mt-0.5 size-5 shrink-0 text-status-bad" aria-hidden />
      <div className="min-w-0">
        <p className="font-display text-lg font-semibold text-ink-primary">{title}</p>
        {message && <p className="mt-1 max-w-prose break-words text-sm text-ink-secondary">{message}</p>}
        {onRetry && (
          <Button onClick={onRetry} className="mt-inline">
            <RefreshCw className="size-4" />
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}
