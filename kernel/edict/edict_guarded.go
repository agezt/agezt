// SPDX-License-Identifier: MIT

package edict

import "slices"

// guardedAsk is what the guarded profile asks about before the first use: the
// capabilities that act outside the agent's own workspace, run code the daemon
// did not ship, install tools, or change the daemon's own settings.
//
// What is NOT here is a decision too. The file tool is confined to the
// workspace, so file.write and file.delete stay free. notify reaches only the
// operator's own configured recipients. schedule, standing, workflow and
// delegate only arrange runs, and every tool call inside those runs is gated
// here on its own. guardedFree records that half, and a test holds the two
// lists together against AllCapabilities, so a new capability cannot be added
// without someone choosing a side.
var guardedAsk = []Capability{
	CapShell, CapCodeExec, CapCoding, CapACPAgent, CapRemoteRun,
	CapHTTPPost, CapBrowserAction, CapHomeAssistantCall,
	CapMCP, CapPlugin, CapMCPInstall, CapMarket, CapToolForge, CapConfigWrite,
}

// GuardedLevels is the level map of the guarded profile: the default grants
// with every guardedAsk capability lowered to ask-first.
func GuardedLevels() map[Capability]TrustLevel {
	levels := DefaultLevels()
	for _, c := range guardedAsk {
		levels[c] = LevelAskFirst
	}
	return levels
}

// GuardedAsks reports whether the guarded profile asks before c.
func GuardedAsks(c Capability) bool { return slices.Contains(guardedAsk, c) }

// quietUnderAsk is what a run may still do without a question when its order says
// "ask about everything" (a ceiling of L1): look things up, use its own memory,
// and reach the operator.
var quietUnderAsk = []Capability{
	CapFileRead, CapFileList, CapHTTPGet, CapWebSearch, CapResearch, CapBrowserRead,
	CapHomeAssistantRead, CapProviderCall, CapMemory, CapWorld,
	CapRunsRead, CapIntrospect, CapConfigRead, CapNotify,
}

// PassesCeiling reports whether, in the guarded profile, a run capped at
// ceiling may use c without asking, given that c itself is set to allow. A
// capability the profile guards never passes: the ceiling was put on that run on
// purpose, so it holds even for something allowed for good.
func PassesCeiling(c Capability, ceiling TrustLevel) bool {
	switch {
	case ceiling <= LevelDeny || GuardedAsks(c) || !KnownCapability(string(c)):
		return false
	case ceiling == LevelAsk:
		return slices.Contains(quietUnderAsk, c)
	}
	return true
}

// profileGuarded tags the policy changes made while the guarded profile ran.
const profileGuarded = "guarded"

// Guarded reports whether this engine runs the guarded profile.
func (e *Engine) Guarded() bool { return e.guarded }

// ProfileTag is what a policy change made on this engine is journaled with:
// "guarded", or "" outside the profile.
func (e *Engine) ProfileTag() string {
	if e.guarded {
		return profileGuarded
	}
	return ""
}

// GuardedChanges drops from a replay the changes that loosened policy while the
// guarded profile was not running. An install that switches to the profile must
// not have it opened again by an old "allow shell" from its open days. Changes
// that tighten, and everything decided under the profile, stay.
func GuardedChanges(changes []PolicyChange) []PolicyChange {
	base := GuardedLevels()
	out := make([]PolicyChange, 0, len(changes))
	for _, ch := range changes {
		if ch.Profile != profileGuarded {
			switch ch.Action {
			case "level.set":
				lvl, err := ParseTrustLevel(ch.To)
				if err != nil || lvl > base[Capability(ch.Capability)] {
					continue
				}
			case "mode.set":
				if mode, err := ParseAskPolicy(ch.To); err != nil || mode == AskAllow {
					continue
				}
			}
		}
		out = append(out, ch)
	}
	return out
}
