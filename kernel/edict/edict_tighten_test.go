// SPDX-License-Identifier: MIT

package edict

import "testing"

func TestTightenNeverLoosens(t *testing.T) {
	e := New(Options{Guarded: true, AskPolicy: AskPrompt})
	before, _ := e.Level(CapShell)
	if before == LevelAllow || before == LevelDeny {
		t.Fatalf("the guarded profile should ask before shell, got %s", before)
	}
	if prev, ok := e.TightenLevel(CapShell, LevelAllow); ok || prev != before {
		t.Fatalf("raised from %s: %v", prev, ok)
	}
	if prev, ok := e.TightenLevel(CapShell, LevelDeny); !ok || prev != before {
		t.Fatalf("lowering refused: %s %v", prev, ok)
	}
	if _, ok := e.TightenLevel(CapShell, LevelAsk); ok {
		t.Fatal("a lowered level was raised again")
	}
	if _, ok := e.TightenLevel("nobody.knows", LevelAsk); ok {
		t.Fatal("a capability without a level is denied; asking is looser")
	}
	for _, step := range []struct {
		to AskPolicy
		ok bool
	}{{AskAllow, false}, {AskPrompt, true}, {AskDeny, true}, {AskPrompt, false}, {AskAllow, false}} {
		if _, ok := e.TightenAskPolicy(step.to); ok != step.ok {
			t.Errorf("to %s: %v, want %v", step.to, ok, step.ok)
		}
	}
	if got := e.AskPolicy(); got != AskDeny {
		t.Errorf("mode ended at %s", got)
	}
}
