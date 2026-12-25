// A box for a key, a token or a password: hidden while it is typed, with one button that
// shows it, because a pasted key that cannot be checked is pasted twice.
import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/v2/input";
import { cn } from "@/app/utils";

export function SecretInput({
  what = "key",
  className,
  disabled,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "type"> & {
  /** What it holds, for the name of the show button: "key", "token", "password". */
  what?: string;
}) {
  const [shown, setShown] = React.useState(false);
  const name = shown ? `Hide ${what}` : `Reveal ${what}`;
  return (
    <span className="relative block">
      <Input
        {...props}
        disabled={disabled}
        type={shown ? "text" : "password"}
        autoComplete="new-password"
        spellCheck={false}
        className={cn("pr-10", shown && "font-mono", className)}
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        disabled={disabled}
        aria-label={name}
        title={name}
        className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-control text-ink-muted outline-none transition-colors hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-50"
      >
        {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </span>
  );
}
