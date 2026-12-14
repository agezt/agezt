// The "more" row both windowed lists in the Mind tab end with.
//
// WHY THIS EXISTS
//
// The legacy Memory and Skills tabs each ended with `LoadMoreFooter`, the shared
// cursor-pager primitive. A `components/v2/**` surface may not import that layer
// (`src/ds.v2.test.ts`), and the footer could not have come along anyway: it
// prints "Load 60 more" under a list of 60 rows and nothing else, so the operator
// reading it has no way to tell a 61-row list from a 400-row one.
//
// So the arithmetic moves here, once, and the row says both things: the button
// that grows the window, and the sentence that says how much list is left.
//
// WHAT DID NOT CHANGE
//
// The two numbers the button prints — the legacy footer's page size was
// `min(window, total - shown)`, clamped at one, and a list that drained said so
// with the same end marker — and the noun each list passes in ("memory records",
// "skills").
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
  // A drained window is not a dead button: it is the end of the list, said out
  // loud, which is the one thing the operator needs from the row at that point.
  if (shown >= total) {
    return <p className="text-xs text-ink-muted">— end of {label} —</p>;
  }
  const next = Math.min(page, Math.max(1, total - shown));
  return (
    <div className="flex flex-wrap items-center gap-row-gap">
      <Button variant="ghost" size="sm" onClick={onLoadMore}>
        Load {next} more
      </Button>
      <span className="text-xs text-ink-muted">
        {shown} of {total} {label}
      </span>
    </div>
  );
}
