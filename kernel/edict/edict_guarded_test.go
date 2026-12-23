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
	e := New(Options{AskPolicy: AskPrompt, Guarded: true})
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
	e := New(Options{AskPolicy: AskPrompt, Guarded: true})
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

func TestPassesCeiling(t *testing.T) {
	for _, c := range AllCapabilities() {
		if PassesCeiling(c, LevelDeny) {
			t.Errorf("%q passes a deny ceiling", c)
		}
		if got := PassesCeiling(c, LevelAskFirst); got == GuardedAsks(c) {
			t.Errorf("%q under ask-first: passes=%v", c, got)
		}
		if got := PassesCeiling(c, LevelAsk); got != slices.Contains(quietUnderAsk, c) {
			t.Errorf("%q under ask: passes=%v", c, got)
		}
	}
	for _, c := range []Capability{CapFileWrite, CapFileDelete, CapOversee, CapSchedule, CapStanding, CapWorkflow, CapSkill, CapDelegate, "made.up"} {
		if PassesCeiling(c, LevelAsk) {
			t.Errorf("%q acts, so an order that asks about everything must ask about it", c)
		}
	}
}

// Switching an open install to the guarded profile must not replay its old
// permissions; what was tightened, and what was allowed under the profile, stays.
func TestGuardedChangesDropsLooseningFromOpenDays(t *testing.T) {
	history := []PolicyChange{
		{Action: "mode.set", To: "allow"},
		{Action: "level.set", Capability: "shell", To: "L4"},
		{Action: "level.set", Capability: "file.write", To: "L1"},
		{Action: "level.set", Capability: "made.up", To: "L4"},
		{Action: "deny.add", Name: "r1", Substring: "git push"},
		{Action: "level.set", Capability: "http.post", To: "L4", Profile: "guarded"},
	}
	for name, changes := range map[string][]PolicyChange{
		"history":   history,
		"compacted": ProjectPolicyChanges(history).ToChanges(),
	} {
		e := New(Options{AskPolicy: AskPrompt, Guarded: true})
		e.ApplyOverlay(ProjectPolicyChanges(GuardedChanges(changes)))
		if e.AskPolicy() != AskPrompt || !e.Decide(CapShell, `{}`).RequiresApproval {
			t.Errorf("%s: an old permission opened the profile", name)
		}
		if !e.Decide(CapFileWrite, `{}`).RequiresApproval {
			t.Errorf("%s: a tightened level was lost", name)
		}
		if e.Decide(CapHTTPPost, `{}`).Decision != DecisionAllow {
			t.Errorf("%s: an always-allow given under the profile was lost", name)
		}
		if _, ok := e.Level("made.up"); ok {
			t.Errorf("%s: an ungoverned capability was granted", name)
		}
		if !e.Decide(CapFileRead, `git push`).HardDenied {
			t.Errorf("%s: a deny rule was lost", name)
		}
	}
}
