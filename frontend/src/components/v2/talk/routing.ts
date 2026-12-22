// V2 Talk routing — which view ids the Talk section owns, and how the folded
// row resolves.
//
// WHY THIS EXISTS
//
// The Talk section had THREE destinations for one job: the `jarvis` row, the
// `chat` row and the `voice` row — and a FOURTH surface that was not a row at
// all, the floating MiniChat launcher. The plan (§4.2, C2) makes Chat the only
// chat: the row opens it full-page, the launcher becomes a peek (the same
// component, a narrower viewport), and Voice stops being a destination and
// becomes a MODE of Chat.
//
// A folded row must not vanish from the address space. `voice` stays a valid
// view id: `#voice` resolves to Chat in voice mode, so an old bookmark, an old
// ⌘K entry or an old help link still lands on the right thing.
//
// THE FOLD IS THE CONSOLE'S
//
// V2-4 deleted the old shell and the `?v2=1` flag, so this module is the one
// routing table the console reads: the nav rows and the App dispatch both ask
// it, and no view can be reachable in the shell while missing from the App.
import type { NavGroup, NavRow } from "@/nav";

/**
 * The rows the V2 nav folds into another row of the same section.
 *
 * `voice` → `chat`: the Voice surface is a mode of Chat, not a rival
 * destination. The value is the row the folded row lands in.
 */
const V2_FOLDED_ROWS: Record<string, string> = {
  voice: "chat",
};

/** The view id a V2 view id resolves to. */
export function v2ViewFor(id: string): string {
  return V2_FOLDED_ROWS[id] ?? id;
}

/** Which mode of Chat a view id asks for. */
export type TalkMode = "text" | "voice";

/** The Talk mode a view id addresses. */
export function v2TalkMode(id: string): TalkMode {
  return id === "voice" ? "voice" : "text";
}

/** The rows the V2 nav shows for a section — the folded rows are gone. */
export function v2RowsFor(group: NavGroup): NavRow[] {
  return group.rows.filter((row) => !(row.id in V2_FOLDED_ROWS));
}
