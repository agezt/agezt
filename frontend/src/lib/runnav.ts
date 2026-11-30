// runnav — the deep-link addressing for a single run's detail page.
//
// WHY THIS EXISTS
//
// The console's hash router is id-only: `#runs` addresses the run LIST. There
// was no address for a RUN — the legacy Runs view expanded a row in place, so
// "the run that failed at 14:02" had no URL: it could not be bookmarked, shared
// or linked from the Timeline.
//
// This module reserves one hash prefix, `#runs/<correlation_id>`, the same way
// `lib/agentnav.ts` reserves `#agent/<slug>` and `lib/incidentnav.ts` reserves
// `#incident/<id>`. The correlation id is the console's own join key — the
// `task.received` and `task.completed` events of one run share it, the runs
// list keys on it, the approvals carry it — so it is the only identifier a run
// can be addressed by.
//
// WHY IT IS NOT A NAV VIEW ID
//
// A run is not a destination the operator navigates TO; it is a THING the
// operator looks AT. The Runs row stays one row with one view (`runs`), and the
// detail page is addressed under it — the same shape as an agent's identity
// page under the Agents row. So the nav surface count does not move, the ⌘K
// palette does not grow an entry that needs a run id to mean anything, and the
// address space gains exactly one new shape.
//
// Kept pure (the hash is an argument, not a global read) so it is unit-testable
// without a DOM.

export const RUN_HASH_PREFIX = "runs/";

/**
 * openRun navigates to a run's detail page.
 *
 * The correlation id is percent-encoded: it comes from the daemon and may carry
 * characters that are not legal in a hash path.
 */
export function openRun(correlationId: string): void {
  if (!correlationId) return;
  location.hash = RUN_HASH_PREFIX + encodeURIComponent(correlationId);
}

/**
 * runIdFromHash extracts the correlation id from a hash like `#runs/<id>`, or
 * returns null when the hash addresses an ordinary nav view.
 *
 * Tolerates the optional leading `#`/`#/` the router also strips, and
 * round-trips the encoding openRun applied. A blank id (`#runs/`) is treated as
 * no selection — a run with no id is not a run.
 */
export function runIdFromHash(
  hash: string = typeof location === "undefined" ? "" : location.hash,
): string | null {
  const raw = hash.replace(/^#\/?/, "");
  if (!raw.startsWith(RUN_HASH_PREFIX)) return null;
  const encoded = raw.slice(RUN_HASH_PREFIX.length);
  if (!encoded) return null;
  try {
    return decodeURIComponent(encoded) || null;
  } catch {
    // A malformed %-escape still names a run literally rather than crashing.
    return encoded || null;
  }
}
