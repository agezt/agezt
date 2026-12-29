// SPDX-License-Identifier: MIT

package edict

// Provenance: Edict engine: policy overlay types + projection + apply. Code
//             extracted from edict_engine.go during the Day-87 god-file split.
//             Public API unchanged.

import (
	"slices"
	"strings"
)

type PolicyChange struct {
	Action     string   `json:"action"`
	Capability string   `json:"capability"`
	To         string   `json:"to"`
	Name       string   `json:"name"`
	Substring  string   `json:"substring"`
	AppliesTo  []string `json:"applies_to"`
	// Profile is "guarded" when the change was made under the guarded profile.
	Profile string `json:"profile,omitempty"`
	// Kept marks a change of a version that keeps restrictions over a restart
	// in the open profile too (see KeptChanges), and the names of rules.
	Kept bool `json:"kept,omitempty"`
}

// PolicyOverlay is the net effect of a sequence of PolicyChanges: the
// per-capability level overrides plus the surviving runtime deny rules.
// It is what a daemon replays onto a freshly-booted engine to make
// runtime policy changes durable across a restart.
type PolicyOverlay struct {
	Levels    map[Capability]TrustLevel
	DenyRules []HardDenyRule
	// Mode, when non-nil, is the net runtime approval-mode override. A
	// pointer so "no mode change in history" is distinct from AskAllow (0).
	Mode *AskPolicy
	// LevelProfiles and ModeProfile keep each surviving change's Profile, so a
	// compacted overlay replays like the history it replaced. Nil and "" when
	// nothing was tagged.
	LevelProfiles map[Capability]string
	ModeProfile   string
}

// IsEmpty reports whether the overlay carries no changes — lets a caller
// skip the apply (and a banner line) when there's nothing to restore.
func (o PolicyOverlay) IsEmpty() bool {
	return len(o.Levels) == 0 && len(o.DenyRules) == 0 && o.Mode == nil
}

// ProjectPolicyChanges folds an ordered sequence of policy.changed events
// into the net overlay. It is pure (no engine, no I/O) so it is trivially
// testable and the daemon's only job is to decode the journal and apply
// the result.
//
// Semantics: level.set is last-wins per capability; deny.add/deny.rm are
// tracked by the rule's journaled name so an add later removed leaves no
// trace, and surviving rules keep their original add order. Malformed
// entries (blank capability/substring, unparseable level) are skipped
// rather than failing the whole replay — one bad historical event must
// not wedge a restart.
func ProjectPolicyChanges(changes []PolicyChange) PolicyOverlay {
	levels := map[Capability]TrustLevel{}
	var rules []HardDenyRule // surviving deny rules, in add order
	var mode *AskPolicy
	modeProfile := ""
	profiles := map[Capability]string{}
	for _, ch := range changes {
		switch ch.Action {
		case "mode.set":
			if p, err := ParseAskPolicy(ch.To); err == nil {
				mode, modeProfile = &p, ch.Profile // last-wins
			}
		case "level.set":
			if ch.Capability == "" {
				continue
			}
			lvl, err := ParseTrustLevel(ch.To)
			if err != nil {
				continue
			}
			levels[Capability(ch.Capability)] = lvl
			delete(profiles, Capability(ch.Capability))
			if ch.Profile != "" {
				profiles[Capability(ch.Capability)] = ch.Profile
			}
		case "deny.add":
			if ch.Name == "" || strings.TrimSpace(ch.Substring) == "" {
				continue
			}
			var caps []Capability
			for _, c := range ch.AppliesTo {
				if c != "" {
					caps = append(caps, Capability(c))
				}
			}
			rule := HardDenyRule{Name: ch.Name, Substring: ch.Substring, AppliesTo: caps}
			i := ruleIndex(rules, ch.Name)
			if i >= 0 && !ch.Kept && ch.Name == runtimeRuleName(len(rules)+1) {
				renumber(rules)
				i = -1
			}
			if i >= 0 {
				rules[i] = rule
			} else {
				rules = append(rules, rule)
			}
		case "deny.rm":
			i := ruleIndex(rules, ch.Name)
			if n, ok := runtimeRuleNumber(ch.Name); i < 0 && ok && !ch.Kept && n >= 1 && n <= len(rules) {
				renumber(rules)
				i = n - 1
			}
			if i >= 0 {
				rules = slices.Delete(rules, i, i+1)
			}
		}
	}
	overlay := PolicyOverlay{Mode: mode, ModeProfile: modeProfile}
	if len(profiles) > 0 {
		overlay.LevelProfiles = profiles
	}
	if len(levels) > 0 {
		overlay.Levels = levels
	}
	overlay.DenyRules = rules
	return overlay
}

// Until 2026-12 a restart gave the restored rules new names, from runtime[1]
// on, and did not journal that. Later entries then used names that the fold
// still had for other rules: a new rule replaced an older one, and a removed
// one came back. Two entries can only come from such a restart, and there the
// fold does what the restart did (see renumber): an addition under a taken
// name that is the next one after renumbering, and a removal of a name that is
// not there but would be after it. Now a rule keeps its name for good, and the
// entries (marked Kept) are taken as they are.

// renumber names the rules runtime[1], runtime[2], … in their order.
func renumber(rules []HardDenyRule) {
	for i := range rules {
		rules[i].Name = runtimeRuleName(i + 1)
	}
}

func ruleIndex(rules []HardDenyRule, name string) int {
	return slices.IndexFunc(rules, func(r HardDenyRule) bool { return r.Name == name })
}

// ApplyOverlay applies a projected overlay onto the engine: level
// overrides via SetLevel, and the surviving runtime deny rules under the names
// they have in the journal, which later entries refer to. Returns the counts
// applied, for an operator banner. Used by the daemon when AGEZT_EDICT_DURABLE is
// on to restore runtime policy from the journal.
func (e *Engine) ApplyOverlay(o PolicyOverlay) (levels, rules int) {
	if o.Mode != nil {
		e.SetAskPolicy(*o.Mode)
	}
	for cap, lvl := range o.Levels {
		e.SetLevel(cap, lvl)
		levels++
	}
	return levels, e.restoreDenyRules(o.DenyRules)
}

// KeptChanges are the changes that a daemon in the open profile restores the
// restrictions from. Older ones are left out: there a restart used to undo
// them, and an update must not bring back what has been gone for months.
func KeptChanges(changes []PolicyChange) []PolicyChange {
	var out []PolicyChange
	for _, ch := range changes {
		if ch.Kept {
			out = append(out, ch)
		}
	}
	return out
}

// ApplyRestrictions is ApplyOverlay without what would loosen the engine: the
// deny rules, and the levels and the mode that are stricter than it has.
func (e *Engine) ApplyRestrictions(o PolicyOverlay) (levels, rules int) {
	if o.Mode != nil {
		e.TightenAskPolicy(*o.Mode)
	}
	for cap, lvl := range o.Levels {
		if prev, ok := e.TightenLevel(cap, lvl); ok && prev != lvl {
			levels++
		}
	}
	return levels, e.restoreDenyRules(o.DenyRules)
}

// restoreDenyRules adds rules under the names they have, and lets the names of
// new rules begin after the highest. A rule whose name is taken or not that of
// a runtime rule gets a new one.
func (e *Engine) restoreDenyRules(rules []HardDenyRule) (n int) {
	var unnamed []HardDenyRule
	e.mu.Lock()
	for _, r := range rules {
		number, ok := runtimeRuleNumber(r.Name)
		if !ok || ruleIndex(e.hardDeny, r.Name) >= 0 || strings.TrimSpace(r.Substring) == "" {
			unnamed = append(unnamed, r)
			continue
		}
		e.rtSeq = max(e.rtSeq, number)
		e.hardDeny = append(e.hardDeny, r)
		n++
	}
	e.mu.Unlock()
	for _, r := range unnamed {
		if _, err := e.AddHardDeny(r); err == nil {
			n++
		}
	}
	return n
}

// Level returns the current trust level for a capability, and a bool
// indicating whether it was explicitly configured (vs. default-deny).
func (e *Engine) Level(cap Capability) (TrustLevel, bool) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	lvl, ok := e.levels[cap]
	return lvl, ok
}
