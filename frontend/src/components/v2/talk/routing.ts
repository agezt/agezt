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
import type { NavItem, NavRow } from "@/nav";

/** View ids that are a mode of another view: `voice` is Chat with the microphone on. */
const FOLDED_VIEWS: Record<string, string> = {
  voice: "chat",
};

/** The view id a V2 view id resolves to. */
export function v2ViewFor(id: string): string {
  return FOLDED_VIEWS[id] ?? id;
}

/** Which mode of Chat a view id asks for. */
export type TalkMode = "text" | "voice";

/** The Talk mode a view id addresses. */
export function v2TalkMode(id: string): TalkMode {
  return id === "voice" ? "voice" : "text";
}

/** The tabs a row shows: its views without the ones that are a mode of another. */
export function v2TabsFor(row: NavRow): NavItem[] {
  return row.views.filter((v) => !(v.id in FOLDED_VIEWS));
}
