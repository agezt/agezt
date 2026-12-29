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
	if p.ask != edict.AskAllow || p.guarded || p.tenantEngine(nil).Guarded() || p.tenantEngine(nil).AskPolicy() != edict.AskAllow || len(p.autoApprove) != 0 || !p.autoApproveFree {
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
		"primary": edict.New(edict.Options{AskPolicy: p.ask, Guarded: p.guarded}),
		"tenant":  p.tenantEngine(nil),
	} {
		if !e.Guarded() {
			t.Errorf("%s: does not know its profile, so a restart would forget every \"always\"", name)
		}
		if !e.Decide(edict.CapShell, `{}`).RequiresApproval || e.Decide(edict.CapFileWrite, `{}`).RequiresApproval {
			t.Errorf("%s: shell must ask and a workspace write must not", name)
		}
	}
}

// An operator's own deny rule holds for a tenant too, in both profiles.
func TestTenantEngineKeepsOperatorDenyRules(t *testing.T) {
	clearPolicyEnv(t)
	extra, err := edict.ParseDenyRules("git push")
	if err != nil {
		t.Fatal(err)
	}
	rules := append(edict.DefaultHardDeny(), extra...)
	for _, guarded := range []bool{false, true} {
		e := selectBootPolicy(guarded).tenantEngine(rules)
		if !e.Decide(edict.CapShell, `{"command":"git push origin"}`).HardDenied || !e.Decide(edict.CapShell, `{"command":"mkfs /dev/x"}`).HardDenied {
			t.Errorf("guarded=%v: a tenant ran a command the operator denied", guarded)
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
