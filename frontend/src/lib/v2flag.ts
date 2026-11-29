// The V2 flag — how the new shell is reached without breaking the old one.
//
// WHY THIS EXISTS
//
// The console redesign is a STRANGLER, not a rewrite (docs/CONSOLE-V2-PLAN.md
// §6). The shell is the first surface V2 replaces, and it is replaced
// **behind a flag**: the old shell keeps serving by default, and the new one
// is opt-in through `?v2=1`. That gives every later slice a way to be tried
// on a live install and dropped by removing a query parameter.
//
// The flag is a QUERY parameter, not a hash, because the hash is the address
// of a view: `#/runs` must keep meaning "the runs view" in both shells, and a
// shell flag must not compete with it for the same slot.
//
// The reading is a pure function of the query string, so it can be tested
// without a browser and without a component.

/** The query parameter that selects the V2 shell. */
const V2_PARAM = "v2";

/** The value of the parameter that turns the V2 shell on. */
const V2_ON = "1";

/**
 * Whether the V2 shell is selected by this query string.
 *
 * Only the exact value "1" turns it on. `?v2=0`, `?v2=true` and `?v2` are
 * all OFF, because a flag that half-works is a flag whose state nobody can
 * reason about from the URL.
 */
export function v2Enabled(search: string): boolean {
  try {
    return new URLSearchParams(search).get(V2_PARAM) === V2_ON;
  } catch {
    return false;
  }
}