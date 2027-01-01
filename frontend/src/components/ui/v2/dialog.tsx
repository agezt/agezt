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
// handling, the scroll lock, the focus restore, the portal, and the
// `aria-hidden` it puts on everything outside the panel. This file is the SKIN
// over it — the console's glass panel, its near-square radius (M984), its
// elevation scale, its tones.
//
// ONE THING RADIX DOES NOT DO, AND THIS SKIN ADDS
//
// Radix 1.3.1 never writes `aria-modal` on the panel (it relies on `hideOthers`
// for the aria-hidden side of the same idea). The hand-rolled `Modal.tsx` this
// skin replaced DID write it, so migrating a surface to V2 silently dropped an
// attribute assistive technology is allowed to read. `DialogContent` therefore
// sets the attribute itself — spelled out in the JSX below rather than quoted
// here, so that the one literal in this file is the one that is applied.
// `DockedDialogContent` must NOT: it is a non-modal panel that lives in the
// layout beside the page, and v2talk asserts exactly that absence.
//
// WHAT IT DOES NOT DO
//
// The old `components/ui/Modal.tsx` was deleted in V2-4 (the cut): every
// surface that used it was migrated to this layer first, so this is the one
// dialog primitive the console has (docs/CONSOLE-V2-PLAN.md §6).
//
// The old Modal's API is deliberately NOT mirrored. The point of the migration
// is that surfaces stop hand-rolling dialogs; a drop-in clone would let the
// hand-rolled call sites keep their old shape forever.
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/app/utils";

/**
 * What a panel needs to close ITSELF on Escape without going through Radix's
 * layer stack. `Dialog` publishes its `onOpenChange` here; a `DialogContent`
 * with no publisher (an uncontrolled root) falls back to Radix's own handling.
 */
const DialogCloseContext = React.createContext<(() => void) | null>(null);

/**
 * The root. A thin wrapper over Radix's: it remembers how to close the dialog
 * so that `DialogContent` can answer Escape on its own (see the keydown effect
 * there). Passing the same props through keeps `open`, `onOpenChange`, `modal`
 * and `defaultOpen` behaving exactly as before.
 */
const Dialog = ({
  onOpenChange,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Root>) => {
  const requestClose = React.useMemo(
    () => (onOpenChange ? () => onOpenChange(false) : null),
    [onOpenChange],
  );
  return (
    <DialogCloseContext.Provider value={requestClose}>
      <DialogPrimitive.Root onOpenChange={onOpenChange} {...props} />
    </DialogCloseContext.Provider>
  );
};
Dialog.displayName = "Dialog";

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
      "fixed inset-0 z-50 bg-black/45",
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

/**
 * Whether this panel is the LAST open dialog in the document.
 *
 * WHY THIS EXISTS
 *
 * Radix answers "am I the highest layer?" while RENDERING — `index ===
 * layers.length - 1` — and a layer only joins the stack in an EFFECT
 * (`react-dismissable-layer` reads the stack while rendering, adds the node
 * afterwards, and asks every layer to re-render through a custom event). An
 * Escape that lands in that window is answered by a panel that is NOT on top,
 * so closing a model picker takes the editor underneath it with it. CI's
 * `webui-e2e` saw exactly that on `v2-council.spec.ts:199` — three attempts out
 * of three. Rebuilding the Models row shifted the timing enough to hit the
 * mirror image on a developer machine: the panel underneath answered first,
 * refused the key, and the picker stayed open for the whole ten-second wait.
 *
 * So the panel does not take Radix's word for it. It reads the document: a
 * dialog that is not the last open one ignores the Escape, and the one on top
 * closes — which is the only thing Escape was ever asked to do.
 *
 * The guard had a second half of the same bug: while the new panel had no
 * listener yet, the panel UNDER it answered, found itself not on top, and
 * `preventDefault()`-ed the key — which stopped the panel on top from ever
 * hearing it once its own listener arrived. On `v2-council.spec.ts:199` that
 * showed up as the picker staying open for the whole ten-second wait. So the
 * guard is not enough: Escape is answered by `DialogContent` itself, from a
 * WINDOW-CAPTURE listener attached in a layout effect (commit-time, before
 * any input can arrive), and Radix's per-layer Escape handling is disabled.
 * The window phase runs before Radix's document listener, so the stale layer
 * below cannot veto the panel above; and the listener closes only the panel
 * that `isTopmostModal` names, so nothing below the top is taken along.
 *
 * `data-state` is what makes the query honest about WHICH panels it counts:
 * every Radix content writes it, and a hand-rolled `role="dialog"` panel — which
 * the primitive-discipline gate forbids anyway — does not, so none of them can
 * be mistaken for a layer above a V2 modal. A docked companion panel IS counted,
 * which is the answer Radix gives too — it is a real layer, it just lives in the
 * layout instead of a portal.
 */
function isTopmostModal(node: HTMLElement | null): boolean {
  if (!node) return true;
  const open = node.ownerDocument.querySelectorAll<HTMLElement>(
    '[role="dialog"][data-state="open"]',
  );
  return open.length === 0 || open[open.length - 1] === node;
}

export interface DialogContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  size?: keyof typeof dialogSizes;
  /** Hide the built-in close button (for flows that must choose). */
  hideClose?: boolean;
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, size = "md", hideClose, onEscapeKeyDown, ...props }, forwardedRef) => {
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const requestClose = React.useContext(DialogCloseContext);
  const setRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      panelRef.current = node;
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef) {
        (forwardedRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [forwardedRef],
  );
  // Escape is answered HERE, not by Radix. A layout effect runs at commit,
  // before the browser can deliver a keypress, so the panel on top always has
  // its listener; the window CAPTURE phase runs before Radix's document
  // listeners, so a layer below cannot veto it; and only the panel that
  // isTopmostModal names closes — never the editor underneath it.
  React.useLayoutEffect(() => {
    // An uncontrolled root publishes no close: leave Escape to Radix there.
    if (!requestClose) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // The component is mounted even while its dialog is CLOSED — Radix's
      // Portal unmounts only what is INSIDE it — so a listener without a panel
      // must answer nothing. `isTopmostModal(null)` is true, and a closed
      // dialog that ran the rest of this body would `preventDefault()` every
      // Escape on the page (a Popover's, another dialog's) and swallow them.
      const panel = panelRef.current;
      if (!panel) return;
      if (event.key !== "Escape") return;
      if (!isTopmostModal(panel)) return;
      // The lock of the console lies over it: the key is not for this panel.
      if (panel.closest("[inert]")) return;
      onEscapeKeyDown?.(event);
      if (event.defaultPrevented) return;
      event.preventDefault();
      requestClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [requestClose, onEscapeKeyDown]);
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={setRef}
        // Radix omits it (see the header): the modal panel claims it here.
        aria-modal="true"
        // Radix's layer stack still has its own Escape path when this panel is
        // the highest layer; it must never dismiss — the effect above decides,
        // and this keeps the guard from swallowing a key meant for a panel
        // whose layer has not joined the stack yet.
        onEscapeKeyDown={(event) => {
          event.preventDefault();
        }}
        className={cn(
          // The panel sits on the SAME layer as the overlay (Radix's own
          // arrangement) and comes after it in the DOM, so it paints above it.
          // Without the z-index the overlay — which is `fixed inset-0 z-50` —
          // stays on top and swallows every click inside the panel.
          //
          // It is placed against the WINDOW. Without that it is laid out after the page
          // in <body>, below the fold, and only the dimmed layer is seen.
          "glass fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl shadow-e3",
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
  );
});
DialogContent.displayName = "DialogContent";

/** The panel's title row: icon plate, title, description, actions. */
const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex items-start gap-inline px-gutter pb-field-gap pt-gutter", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("font-display text-lg font-semibold text-ink-primary", className)}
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
    className={cn("mt-1 text-sm text-ink-muted", className)}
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
    className={cn("flex items-center justify-end gap-row-gap px-gutter pb-gutter pt-inline", className)}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

/**
 * A NON-MODAL dialog that lives IN the layout instead of over it.
 *
 * The chat peek (O3) is docked: it is a column beside the content, not a
 * layer on top of it, so the operator never loses the page they are reading.
 * A modal Radix Dialog cannot do that — it portals to the end of the body and
 * dims everything behind it.
 *
 * So this is the same Radix Dialog with two things left off: the portal (the
 * panel stays where it is written, so it can be a flex child of the shell's
 * main row) and the overlay (there is nothing to dim). What Radix still
 * gives: Escape closes it, the focus returns to the opener, and it announces
 * itself as a dialog.
 *
 * The Root MUST be `modal={false}` — see `DockedDialog`.
 */
const DockedDialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <DialogPrimitive.Content
    ref={ref}
    className={cn(
      "relative flex min-h-0 flex-col overflow-hidden border-l border-line-subtle bg-surface-raised",
      "focus:outline-none",
      className,
    )}
    {...props}
  >
    {children}
  </DialogPrimitive.Content>
));
DockedDialogContent.displayName = "DockedDialogContent";

/**
 * The docked dialog's root.
 *
 * `modal={false}` is not a default here — it is the point. A modal root would
 * trap the focus and block the rest of the console, which is the opposite of
 * what a docked companion panel is for.
 */
const DockedDialog = (props: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Root>) => (
  <DialogPrimitive.Root modal={false} {...props} />
);
DockedDialog.displayName = "DockedDialog";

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
  DockedDialog,
  DockedDialogContent,
};
