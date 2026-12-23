// SPDX-License-Identifier: MIT

package main

import (
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/edict"
)

// guardedApprovalTimeout is how long an approval waits in the guarded profile
// when AGEZT_APPROVAL_TIMEOUT is unset. The default 5m suits an operator at the
// console; someone answering from a phone needs longer.
const guardedApprovalTimeout = 30 * time.Minute

// bootPolicy is the policy posture the daemon starts with.
type bootPolicy struct {
	guarded         bool
	ask             edict.AskPolicy
	askDesc         string
	autoApprove     map[string]bool
	autoApproveDesc string
}

// selectBootPolicy reads the approval settings together, because the guarded
// profile only works when they agree: levels that ask, an ask policy that
// really prompts, no blanket auto-approval, and policy changes that survive a
// restart. A setting the operator wrote explicitly still wins over the
// profile's default for it.
func selectBootPolicy(guarded bool) bootPolicy {
	p := bootPolicy{guarded: guarded}
	p.ask, p.askDesc = selectAskPolicy()
	if !guarded {
		p.autoApprove, p.autoApproveDesc = selectAutoApproveCapabilities()
		return p
	}
	if strings.TrimSpace(os.Getenv(brand.EnvPrefix+"APPROVAL_MODE")) == "" {
		p.ask, p.askDesc = edict.AskPrompt, "AskPrompt (guarded profile)"
	}
	if strings.TrimSpace(os.Getenv(brand.EnvPrefix+"AUTO_APPROVE_CAPS")) == "" {
		p.autoApproveDesc = "off (guarded profile; allow a capability for good from its approval request)"
	} else {
		p.autoApprove, p.autoApproveDesc = selectAutoApproveCapabilities()
	}
	return p
}

// levels is the starting level map: nil means the engine's own default.
func (p bootPolicy) levels() map[edict.Capability]edict.TrustLevel {
	if p.guarded {
		return edict.GuardedLevels()
	}
	return nil
}

// tenantEngine is the policy engine a lazily opened tenant starts with. Outside
// the guarded profile it is nil, and the kernel builds its default one. Inside
// it a tenant must not be more permissive than the primary.
func (p bootPolicy) tenantEngine() *edict.Engine {
	if !p.guarded {
		return nil
	}
	return edict.New(edict.Options{AskPolicy: p.ask, Levels: p.levels()})
}

// banner is the policy line's opening words.
func (p bootPolicy) banner() string {
	if !p.guarded {
		return "allow-by-default — every capability on unless you opt out"
	}
	var asks []string
	for _, c := range edict.AllCapabilities() {
		if edict.GuardedAsks(c) {
			asks = append(asks, string(c))
		}
	}
	return fmt.Sprintf("guarded — asks before %s", strings.Join(asks, ", "))
}
