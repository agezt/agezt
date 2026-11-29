// V2 field and form — the one contract every input in the app layer obeys.
//
// WHY THIS EXISTS
//
// The console had 108 `<input>` elements and 85 `<label>` elements, and every
// form built its own field: its own label placement, its own error rendering,
// its own required marker, its own description. Nothing stopped a field from
// shipping without a label, or with a `for` pointing at a different `id`.
//
// The plan calls for one field contract (docs/CONSOLE-V2-PLAN.md §3.3). This
// is it:
//
//   - the label is the Radix `Label`, so clicking it focuses the control;
//   - the description and the error are wired with `aria-describedby`, so a
//     screen reader hears the error when the field takes focus;
//   - an invalid field carries `aria-invalid`, so the browser and the AT know;
//   - the required marker is a real `*` with a visually-hidden "required".
//
// `Field` composes ANY control — a native input, a Radix Select, a Switch —
// because it takes the control as a child rather than rendering one itself.
// That is what lets the app layer migrate one form at a time.
//
// NOT A REPLACEMENT YET
//
// The strangler moves surfaces one at a time (V2-3a..h). Nothing here changes
// an existing view.
import * as React from "react";
import { cn } from "@/app/utils";
import { Label } from "@/components/ui/v2/controls";

export interface FieldProps {
  /** The control's id — the label's `htmlFor` and the field's `aria` wiring. */
  id: string;
  /** The visible label text. */
  label: React.ReactNode;
  /** Helper text under the control. */
  description?: React.ReactNode;
  /** The error message. Its presence makes the field invalid. */
  error?: React.ReactNode;
  /** Mark the field required (renders a `*` and announces it). */
  required?: boolean;
  /** The control itself. */
  children: React.ReactNode;
  className?: string;
}

/**
 * Field wires a label, a description and an error to ONE control.
 *
 * The control is a child, so it can be a native input, a Radix Select, a
 * Switch, a textarea — anything. The field passes the ids down through the
 * `data-*` hooks a control can read, but a control that does not read them
 * still renders: the description and the error are visible either way.
 */
export function Field({
  id,
  label,
  description,
  error,
  required,
  children,
  className,
}: FieldProps) {
  const descriptionId = description ? `${id}-description` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("grid gap-field-gap", className)} data-field-invalid={error ? "true" : undefined}>
      <div className="flex items-center gap-field-gap">
        <Label htmlFor={id}>{label}</Label>
        {required && (
          <>
            <span aria-hidden="true" className="text-status-bad">
              *
            </span>
            <span className="sr-only">required</span>
          </>
        )}
      </div>
      {/* The control reads these through its own props — the ids are stable
          and derived from the field's id, so a control that forwards
          `aria-describedby` gets both the description and the error. */}
      {React.isValidElement(children)
        ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
            id,
            "aria-describedby": describedBy,
            "aria-invalid": error ? true : undefined,
            "aria-required": required || undefined,
          })
        : children}
      {description && (
        <p id={descriptionId} className="text-xs text-ink-muted">
          {description}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs text-status-bad" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export interface FormProps extends React.FormHTMLAttributes<HTMLFormElement> {
  /** Called on submit, after the browser's own validation. */
  onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void;
}

/**
 * Form is a thin wrapper: it exists so the app layer has ONE form element
 * with ONE submit contract, and so a future slice can add dirty-tracking and
 * a submit-pending state without touching twenty forms.
 */
export function Form({ onSubmit, children, ...props }: FormProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.(event);
      }}
      {...props}
    >
      {children}
    </form>
  );
}
