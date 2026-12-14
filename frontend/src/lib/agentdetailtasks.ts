// The two rules a task list is folded and toned by.
//
// WHY THIS EXISTS
//
// V2-3e-7d moves the Overview panel up into `components/v2/fleet/`, and the
// panel prints the agent's operational queue with the SAME summary line and the
// same status tones the Mind tab's task board prints. R2
// (`src/boundaries.test.ts`) forbids `components/` from importing a feature, so
// the two rules move here — one home for both layers, exactly as V2-3e-7a moved
// the rest of the surface's rules. A second copy would be a second answer to
// "how many are blocked".
//
// THE RULE ABOUT TONES
//
// A tone is a NAME ("this is going badly"), not a class string. The legacy list
// returned `bg-bad/10 text-bad` straight from the rule, which is why the rule
// could not move: it spoke the legacy colour vocabulary. Each layer now maps the
// name to its own vocabulary — the V2 badge has a `tone` prop for it, and the
// legacy board keeps a four-entry map beside the markup that uses it.
//
// AND THE ONE THING THIS FIXES
//
// The old pair disagreed about whitespace: `taskGroupSummary` trimmed a status
// before counting it, `taskStatusTone` did not. A task whose status was stored
// as `" blocked "` was therefore counted as blocked and painted as a plain
// `todo`. Both now normalise through `taskStatusWord`, so a status the summary
// counts is the status whose tone is drawn.

/** The status word a task carries, normalised once for every reader. */
function taskStatusWord(status?: string): string {
  return (status || "todo").trim().toLowerCase() || "todo";
}

/** The four statuses worth counting, in the order the summary prints them. */
const COUNTED = ["todo", "doing", "blocked", "done"] as const;

/**
 * One line: how many tasks sit in each of the statuses that matter.
 *
 * A status outside the four is not counted rather than lumped into `todo` —
 * the summary reports what it can name. An empty list summarises as "" so the
 * caller can skip the element instead of printing an empty span.
 */
export function taskGroupSummary(tasks: Array<{ status?: string }>): string {
  if (tasks.length === 0) return "";
  const counts = tasks.reduce<Record<string, number>>((acc, task) => {
    const status = taskStatusWord(task.status);
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});
  return COUNTED.map((status) => (counts[status] ? `${counts[status]} ${status}` : ""))
    .filter(Boolean)
    .join(" · ");
}

/** The tones a task status can wear. A subset of the V2 badge's tones. */
export type TaskTone = "neutral" | "accent" | "good" | "bad";

/**
 * The tone a status word wears.
 *
 * `doing` is in flight (accent), `done` finished (good), `blocked` is the one an
 * operator is looking for (bad), and everything else — including a status the
 * daemon invented — is neutral: an unknown word is not a verdict.
 */
export function taskStatusTone(status?: string): TaskTone {
  switch (taskStatusWord(status)) {
    case "doing":
      return "accent";
    case "done":
      return "good";
    case "blocked":
      return "bad";
    default:
      return "neutral";
  }
}
