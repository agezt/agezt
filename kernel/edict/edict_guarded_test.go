// SPDX-License-Identifier: MIT

package edict

import (
	"slices"
	"testing"
)

// guardedFree is the other half of the guarded profile: what it leaves free.
var guardedFree = []Capability{
	CapFileRead, CapFileWrite, CapFileDelete, CapFileList,
	CapHTTPGet, CapWebSearch, CapResearch, CapBrowserRead, CapHomeAssistantRead,
	CapProviderCall, CapDelegate, CapNotify,
	CapMemory, CapWorld, CapBoard, CapWorkboard, CapSkill,
	CapSchedule, CapStanding, CapWorkflow,
	CapRunsRead, CapIntrospect, CapOversee, CapConfigRead,
}

// A new capability must be put on one side deliberately; otherwise it would
// inherit "free" from the default map without anyone deciding so.
func TestGuardedProfileClassifiesEveryCapability(t *testing.T) {
	for _, c := range AllCapabilities() {
		asks, free := slices.Contains(guardedAsk, c), slices.Contains(guardedFree, c)
		if asks == free {
			t.Errorf("%q must be in exactly one of guardedAsk and guardedFree (ask=%v free=%v)", c, asks, free)
		}
	}
	if got, want := len(guardedAsk)+len(guardedFree), len(AllCapabilities()); got != want {
		t.Errorf("the profile lists %d capabilities, the engine governs %d", got, want)
	}
}

func TestGuardedLevelsAskOnlyForTheGuardedSet(t *testing.T) {
	e := New(Options{AskPolicy: AskPrompt, Levels: GuardedLevels()})
	for _, c := range AllCapabilities() {
		out := e.Decide(c, `{}`)
		if out.RequiresApproval != GuardedAsks(c) {
			t.Errorf("%q: RequiresApproval=%v, want %v", c, out.RequiresApproval, GuardedAsks(c))
		}
	}
}

// CeilingOnly separates "this capability is allowed, but the run is capped"
// from "this capability itself asks".
func TestCeilingOnlyNamesTheCeilingAsTheCause(t *testing.T) {
	e := New(Options{AskPolicy: AskPrompt, Levels: GuardedLevels()})
	if out := e.DecideWithCeiling(CapMemory, `{}`, LevelAskFirst); !out.RequiresApproval || !out.CeilingOnly {
		t.Errorf("memory under a ceiling: %+v", out)
	}
	if out := e.DecideWithCeiling(CapShell, `{}`, LevelAskFirst); !out.RequiresApproval || out.CeilingOnly {
		t.Errorf("shell asks by itself: %+v", out)
	}
	if out := e.DecideWithCeiling(CapShell, `{}`, LevelAsk); out.CeilingOnly {
		t.Errorf("a lower ceiling on a capability that already asks is not the cause: %+v", out)
	}
	if out := e.DecideWithCeiling(CapMemory, `{}`, LevelDeny); out.CeilingOnly || out.Decision != DecisionDeny {
		t.Errorf("a deny ceiling is a denial, never an ask: %+v", out)
	}
}
