// The end of a long list: how much of it is shown, and the button that shows more.
import { Button } from "@/components/ui/v2/button";

export function MindLoadMore({
  shown,
  total,
  page,
  label,
  onLoadMore,
}: {
  /** How many rows the list is currently rendering. */
  shown: number;
  /** How many rows the list holds. */
  total: number;
  /** How many rows one press adds — the list's own window. */
  page: number;
  /** The noun the sentence counts, e.g. "memory records". */
  label: string;
  onLoadMore: () => void;
}) {
  if (shown >= total) {
    return <p className="text-sm text-ink-muted">All {total} {label} shown</p>;
  }
  const next = Math.min(page, Math.max(1, total - shown));
  return (
    <div className="flex flex-wrap items-center gap-row-gap">
      <Button size="sm" onClick={onLoadMore}>
        Show {next} more
      </Button>
      <span className="text-sm text-ink-muted">
        {shown} of {total} {label}
      </span>
    </div>
  );
}
