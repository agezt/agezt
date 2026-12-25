// The button under a list that shows only a part of itself.
import { Button } from "@/components/ui/v2/button";

export function More({
  label,
  onMore,
  busy = false,
  error,
}: {
  /** What a press brings, such as "Show 40 more notes". */
  label: string;
  onMore: () => void;
  busy?: boolean;
  /** Why the last press brought nothing. */
  error?: string | null;
}) {
  return (
    <div className="flex flex-col items-start gap-field-gap">
      <Button onClick={onMore} disabled={busy} aria-busy={busy || undefined}>
        {busy ? "Loading…" : label}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-status-bad">
          Could not load more: {error}
        </p>
      )}
    </div>
  );
}
