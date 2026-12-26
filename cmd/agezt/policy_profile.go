// SPDX-License-Identifier: MIT

package main

import (
	"fmt"
	"os"
	"slices"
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
	autoApproveFree bool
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
		if strings.TrimSpace(os.Getenv(brand.EnvPrefix+"AUTO_APPROVE_CAPS")) == "" {
			p.autoApproveFree = true
			p.autoApproveDesc = "on, but for what you set to ask; hard-deny/SSRF/budget guards still apply"
			return p
		}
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

// tenantEngine is the policy engine a lazily opened tenant starts with. Inside
// the guarded profile a tenant must not be more permissive than the primary;
// the operator's hard-deny rules hold for a tenant in every profile.
func (p bootPolicy) tenantEngine(hardDeny []edict.HardDenyRule) *edict.Engine {
	opts := edict.Options{HardDeny: slices.Clone(hardDeny)}
	if p.guarded {
		opts.AskPolicy, opts.Guarded = p.ask, true
	}
	return edict.New(opts)
}

// policyBanner is the policy line's opening words. It reads the engine after
// the durable changes were replayed, so it says what holds now.
func policyBanner(e *edict.Engine) string {
	if !e.Guarded() {
		return "allow-by-default — every capability on unless you opt out"
	}
	var asks []string
	for _, c := range edict.AllCapabilities() {
		if lvl, _ := e.Level(c); lvl != edict.LevelAllow && lvl != edict.LevelDeny {
			asks = append(asks, string(c))
		}
	}
	return fmt.Sprintf("guarded — asks before %s", strings.Join(asks, ", "))
}
