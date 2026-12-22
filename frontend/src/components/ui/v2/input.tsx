import * as React from "react";
import { cn } from "@/app/utils";

// Input — the bare text control, on the V2 semantic tokens.
//
// WHY IT MOVED UP
//
// The legacy `components/ui/input.tsx` (17 lines) was the last flat-colour
// control the surviving surfaces borrowed (the API-key field, Voice Setup).
// V2-4 deleted the legacy `components/ui/` layer, so the control moved into
// the V2 primitive layer beside `Field` — which composes any control and wires
// the label, the description and the error to it. A bare Input still renders
// without a Field (the field contract is enforced per surface, not here), and
// a control that receives `id` / `aria-*` from a Field forwards them to the
// real `<input>` through `...props`.
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "h-control w-full rounded-control border border-line-control bg-surface-raised px-inline text-sm text-ink-primary outline-none transition-colors",
        "placeholder:text-ink-muted hover:border-line-strong",
        "focus-visible:ring-2 focus-visible:ring-focus-ring",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";
