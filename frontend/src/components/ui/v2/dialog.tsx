// V2 dialog — Radix Dialog under the console's own tokens.
//
// WHY THIS EXISTS
//
// The console had 26 hand-written `role="dialog"` sites across 24 files, plus
// a 203-line hand-rolled `Modal.tsx` that implemented focus trapping, Escape,
// backdrop dismissal, scroll locking and focus restoration by hand. A bug
// fixed in that Modal did not reach the other 23 sites, and every one of them
// was free to get the details subtly wrong.
//
// Radix Dialog is that behaviour, done once: the focus trap, the Escape
// handling, the scroll lock, the focus restore, the `aria-modal` and the
// portal. This file is the SKIN over it — the console's glass panel, its
// near-square radius (M984), its elevation scale, its tones.
//
// WHAT IT DOES NOT DO
//
// It does not replace `components/ui/Modal.tsx`. V2 is a strangler: the old
// primitive stays until every surface that uses it has migrated, and the
// migration happens per surface (V2-3a..h), not all at once. See
// docs/CONSOLE-V2-PLAN.md §6.
//
// The old Modal's API is deliberately NOT mirrored. The point of the migration
// is that surfaces stop hand-rolling dialogs; a drop-in clone would let the
// hand-rolled call sites keep their old shape forever.
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/app/utils";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

/** The dimmed layer behind the panel. */
const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/70 backdrop-blur-sm",
      "data-[state=open]:animate-in data-[state=closed]:animate-out",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = "DialogOverlay";

/**
 * The panel. `size` picks the measure:
 *   - `sm`  a confirm/prompt
 *   - `md`  the default
 *   - `lg`  a detail sheet
 *   - `full` a full-screen surface (the file viewer, the nav drawer)
 */
const dialogSizes = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-3xl",
  full: "max-w-[min(96rem,100vw)] h-[min(92vh,100%)]",
} as const;

export interface DialogContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  size?: keyof typeof dialogSizes;
  /** Hide the built-in close button (for flows that must choose). */
  hideClose?: boolean;
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, size = "md", hideClose, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "glass relative flex max-h-[92vh] flex-col overflow-hidden rounded-control shadow-e3",
        "focus:outline-none",
        dialogSizes[size],
        className,
      )}
      {...props}
    >
      {children}
      {!hideClose && (
        <DialogPrimitive.Close
          className={cn(
            "absolute right-3 top-3 rounded-control p-1 text-ink-muted transition-colors",
            "hover:bg-surface-sunken hover:text-ink-primary focus-glow",
            "focus:outline-none",
          )}
          aria-label="Close"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
DialogContent.displayName = "DialogContent";

/** The panel's title row: icon plate, title, description, actions. */
const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex items-start gap-inline border-b border-line-default px-gutter py-block", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("font-display text-base font-semibold text-ink-primary", className)}
    {...props}
  />
));
DialogTitle.displayName = "DialogTitle";

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("mt-0.5 text-xs text-ink-muted", className)}
    {...props}
  />
));
DialogDescription.displayName = "DialogDescription";

/** The scrollable body. */
const DialogBody = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("min-h-0 flex-1 overflow-auto px-gutter py-block", className)} {...props} />
);
DialogBody.displayName = "DialogBody";

/** The action row at the foot of the panel. */
const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex items-center justify-end gap-row-gap border-t border-line-default px-gutter py-inline", className)}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

export {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
};
