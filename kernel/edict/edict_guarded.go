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
	CapMCP, CapMCPInstall, CapMarket, CapToolForge, CapConfigWrite,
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
