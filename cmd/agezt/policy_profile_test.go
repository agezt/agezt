// SPDX-License-Identifier: MIT

package main

import (
	"testing"

	"github.com/agezt/agezt/kernel/edict"
)

func clearPolicyEnv(t *testing.T) {
	t.Setenv("AGEZT_APPROVAL_MODE", "")
	t.Setenv("AGEZT_AUTO_APPROVE_CAPS", "")
}

// The open posture is what every existing install runs: it must not move.
func TestBootPolicyOpenIsUnchanged(t *testing.T) {
	clearPolicyEnv(t)
	p := selectBootPolicy(false)
	if p.ask != edict.AskAllow || p.levels() != nil || p.tenantEngine() != nil || len(p.autoApprove) != len(edict.AllCapabilities()) {
		t.Errorf("open boot policy moved: %+v", p)
	}
}

func TestBootPolicyGuarded(t *testing.T) {
	clearPolicyEnv(t)
	p := selectBootPolicy(true)
	if p.ask != edict.AskPrompt || len(p.autoApprove) != 0 {
		t.Errorf("guarded must prompt and auto-approve nothing: %+v", p)
	}
	for name, e := range map[string]*edict.Engine{
		"primary": edict.New(edict.Options{AskPolicy: p.ask, Levels: p.levels()}),
		"tenant":  p.tenantEngine(),
	} {
		if !e.Decide(edict.CapShell, `{}`).RequiresApproval || e.Decide(edict.CapFileWrite, `{}`).RequiresApproval {
			t.Errorf("%s: shell must ask and a workspace write must not", name)
		}
	}
}

func TestBootPolicyGuardedKeepsExplicitSettings(t *testing.T) {
	t.Setenv("AGEZT_APPROVAL_MODE", "deny")
	t.Setenv("AGEZT_AUTO_APPROVE_CAPS", "http.post")
	p := selectBootPolicy(true)
	if p.ask != edict.AskDeny || len(p.autoApprove) != 1 || !p.autoApprove["http.post"] {
		t.Errorf("explicit settings lost: %+v", p)
	}
}
