// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"strings"
	"testing"

	appedict "github.com/agezt/agezt/kernel/app/edict"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/event"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// policyAfterRestart makes changes with `agt edict`'s own service on a daemon
// that has journaled the old changes, and returns the engine of the next one.
func policyAfterRestart(t *testing.T, durable string, guarded bool, old []map[string]any, change func(*appedict.Writes)) (*edict.Engine, string) {
	t.Helper()
	dir := t.TempDir()
	var desc string
	open := func() *kernelruntime.Kernel {
		k, err := kernelruntime.Open(kernelruntime.Config{
			BaseDir:  dir,
			Provider: mock.New(mock.FinalText("unused")),
			Edict:    edict.New(edict.Options{Guarded: guarded}),
		})
		if err != nil {
			t.Fatal(err)
		}
		if desc, err = restorePolicy(k, durable); err != nil {
			t.Fatal(err)
		}
		return k
	}
	k := open()
	publish := func(s event.Spec) {
		if _, err := k.Bus().Publish(s); err != nil {
			t.Fatal(err)
		}
	}
	for _, payload := range old {
		publish(event.Spec{Subject: "kernel.policy", Kind: event.KindPolicyChanged, Actor: "operator", Payload: payload})
	}
	change(appedict.NewWrites(k.Edict(), publish))
	k.Close()
	k = open()
	t.Cleanup(func() { k.Close() })
	return k.Edict(), desc
}

func TestRestrictionsOutliveARestart(t *testing.T) {
	ctx := context.Background()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	level := func(w *appedict.Writes, name, to string) {
		_, err := w.SetLevel(ctx, opapi.EdictSetLevelRequest{Capability: name, Level: to})
		must(err)
	}
	change := func(w *appedict.Writes) {
		_, err := w.DenyAdd(ctx, opapi.EdictDenyAddRequest{Rule: "new rule"})
		must(err)
		_, err = w.SetMode(ctx, opapi.EdictSetModeRequest{Mode: "prompt"})
		must(err)
		level(w, "shell", "ask")
		level(w, "http.get", "ask")
		level(w, "http.get", "allow") // taken back
	}
	// What a version before this one left behind.
	old := []map[string]any{
		{"action": "deny.add", "name": "runtime[7]", "substring": "old rule"},
		{"action": "level.set", "capability": "file.write", "to": "L0"},
	}
	for _, tc := range []struct {
		durable                      string
		newRule, oldRule, fileDenied bool
		says                         string
	}{
		{"", true, false, false, "restrictions kept (1 level(s), 1 deny rule(s); mode=prompt)"},
		{"off", false, false, false, ""},
		{"on", true, true, true, "durable=on"},
	} {
		t.Run("durable="+tc.durable, func(t *testing.T) {
			e, desc := policyAfterRestart(t, tc.durable, false, old, change)
			denied := func(text string) bool {
				return e.Decide(edict.CapShell, `{"command":"`+text+`"}`).HardDenied
			}
			if denied("new rule") != tc.newRule || denied("old rule") != tc.oldRule {
				t.Errorf("rules: new %v, old %v", denied("new rule"), denied("old rule"))
			}
			if got := e.Decide(edict.CapShell, `{}`).RequiresApproval; got != tc.newRule {
				t.Errorf("shell asks = %v, want %v", got, tc.newRule)
			}
			if got := e.Decide(edict.CapHTTPGet, `{}`); got.Decision != edict.DecisionAllow || got.RequiresApproval {
				t.Errorf("http.get was opened again and must stay so: %+v", got)
			}
			if got := e.Decide(edict.CapFileWrite, `{}`).Decision == edict.DecisionDeny; got != tc.fileDenied {
				t.Errorf("file.write denied = %v, want %v", got, tc.fileDenied)
			}
			if tc.says == "" && desc != "" || !strings.Contains(desc, tc.says) {
				t.Errorf("the banner says %q, want %q", desc, tc.says)
			}
		})
	}
}

// A loosening does not come back by itself in the open profile.
func TestALooseningEndsWithTheDaemon(t *testing.T) {
	dir := t.TempDir()
	boot := func() *kernelruntime.Kernel {
		e := edict.New(edict.Options{AskPolicy: edict.AskPrompt})
		e.SetLevel(edict.CapShell, edict.LevelAskFirst)
		k, err := kernelruntime.Open(kernelruntime.Config{BaseDir: dir, Provider: mock.New(mock.FinalText("unused")), Edict: e})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := restorePolicy(k, ""); err != nil {
			t.Fatal(err)
		}
		return k
	}
	k := boot()
	w := appedict.NewWrites(k.Edict(), func(s event.Spec) { _, _ = k.Bus().Publish(s) })
	if _, err := w.SetLevel(context.Background(), opapi.EdictSetLevelRequest{Capability: "shell", Level: "allow"}); err != nil {
		t.Fatal(err)
	}
	if _, err := w.SetMode(context.Background(), opapi.EdictSetModeRequest{Mode: "allow"}); err != nil {
		t.Fatal(err)
	}
	k.Close()
	k = boot()
	defer k.Close()
	if !k.Edict().Decide(edict.CapShell, `{}`).RequiresApproval {
		t.Error("shell runs without asking after a restart")
	}
}
