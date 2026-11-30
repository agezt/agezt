// workflownav — the deep-link addressing for a workflow's canvas.
//
// WHY THIS EXISTS
//
// The console's hash router is id-only: `#/workflows` addresses the workflow
// LIST. There was no address for a WORKFLOW — the legacy Workflows view
// opened the canvas in place, so "the graph I was editing yesterday" had no
// URL: it could not be bookmarked, shared, or linked from a schedule target.
//
// This module reserves one hash prefix, `#workflows/<name>`, the same way
// `lib/runnav.ts` reserves `#runs/<correlation_id>`, `lib/agentnav.ts` reserves
// `#agent/<slug>` and `lib/incidentnav.ts` reserves `#incident/<id>`.
//
// WHY IT IS NOT A NAV VIEW ID
//
// A workflow is not a destination the operator navigates TO; it is a THING the
// operator looks AT. The Workflows row stays one row with one view
// (`workflows`), and the canvas is addressed under it — the same shape as a
// run's detail page under the Runs row. So the nav surface count does not
// move, the ⌘K palette does not grow an entry that needs a workflow name to
// mean anything, and the address space gains exactly one new shape.
//
// THE RESERVED NAME
//
// `#workflows/_new` is the CREATE flow, not a workflow: a workflow's name must
// start with a lowercase letter or a digit (see `WORKFLOW_NAME_RULE`), so
// `_new` can never be a workflow's name and the two can never be confused.
//
// Kept pure (the hash is an argument, not a global read) so it is unit-testable
// without a DOM.

export const WORKFLOW_HASH_PREFIX = "workflows/";

/**
 * The LIST address — `#workflows`.
 *
 * It is the address the row already had, and it is where leaving the canvas
 * goes: an address that emptied the hash would land on the console's fallback
 * view (Mission Control), which is not "back to the list".
 */
export const WORKFLOW_LIST = "workflows";

/** The reserved name that means "open the create flow", not a workflow. */
export const WORKFLOW_NEW = "_new";

/**
 * openWorkflow navigates to a workflow's canvas.
 *
 * The name is percent-encoded: it comes from the daemon and may carry
 * characters that are not legal in a hash path.
 */
export function openWorkflow(name: string): void {
  if (!name) return;
  location.hash = WORKFLOW_HASH_PREFIX + encodeURIComponent(name);
}

/**
 * openWorkflowCreate asks for the create flow.
 *
 * It is an address like any other, so the create flow survives a reload.
 */
export function openWorkflowCreate(): void {
  location.hash = WORKFLOW_HASH_PREFIX + WORKFLOW_NEW;
}

/**
 * closeWorkflow leaves the canvas and goes back to the list.
 *
 * It only leaves a WORKFLOW address — a hash that addresses an ordinary view
 * is none of this module's business, and the legacy canvas opens in place
 * without an address of its own.
 *
 * It lands on `#workflows`, the list's own address: an emptied hash would
 * resolve to the console's fallback view, which is not "back to the list".
 */
export function closeWorkflow(): void {
  if (!workflowNameFromHash()) return;
  location.hash = WORKFLOW_LIST;
}

/**
 * workflowNameFromHash extracts the workflow name from a hash like
 * `#workflows/<name>`, or returns null when the hash addresses an ordinary
 * nav view.
 *
 * Tolerates the optional leading `#`/`#/` the router also strips, and
 * round-trips the encoding openWorkflow applied. A blank name (`#workflows/`)
 * is treated as no selection — a workflow with no name is not a workflow.
 */
export function workflowNameFromHash(
  hash: string = typeof location === "undefined" ? "" : location.hash,
): string | null {
  const raw = hash.replace(/^#\/?/, "");
  if (!raw.startsWith(WORKFLOW_HASH_PREFIX)) return null;
  const encoded = raw.slice(WORKFLOW_HASH_PREFIX.length);
  if (!encoded) return null;
  try {
    return decodeURIComponent(encoded) || null;
  } catch {
    // A malformed %-escape still names a workflow literally rather than crashing.
    return encoded || null;
  }
}

/** Whether the hash asks for the create flow rather than a workflow. */
export function workflowCreateRequested(
  hash: string = typeof location === "undefined" ? "" : location.hash,
): boolean {
  return workflowNameFromHash(hash) === WORKFLOW_NEW;
}
