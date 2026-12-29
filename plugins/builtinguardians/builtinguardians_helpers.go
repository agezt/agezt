// SPDX-License-Identifier: MIT

package builtinguardians

// Small pure helpers for builtinguardians.go: defaultGuardianNoisePolicy,
// notifySeverityRank, trustRank, appendUnique, sameEventSubjects.
// Carved out during the Day 151 god-file split so the main file can stay
// focused on seeding and reconciling guardian profiles.
// Public API unchanged.

import (
	"slices"
	"strings"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/standingapi"
)

func defaultGuardianNoisePolicy() *agentapi.NoisePolicy {
	return &agentapi.NoisePolicy{
		SilentOnSuccess:      true,
		DisableMemoryWrites:  true,
		MinNotifySeverity:    defaultMinNotifySeverity,
		MinNotifyIntervalSec: minNotifyIntervalSec,
	}
}

func notifySeverityRank(severity string) int {
	switch strings.ToLower(strings.TrimSpace(severity)) {
	case "critical":
		return 3
	case "warning":
		return 2
	case "info":
		return 1
	default:
		return 0
	}
}

func trustRank(level string) int {
	switch strings.ToUpper(strings.TrimSpace(level)) {
	case "L0":
		return 0
	case "L1":
		return 1
	case "L2":
		return 2
	case "L3":
		return 3
	case "L4":
		return 4
	default:
		return 4
	}
}

func appendUnique(xs []string, want string) []string {
	for _, x := range xs {
		if x == want {
			return xs
		}
	}
	return append(xs, want)
}

func sameEventSubjects(triggers []standingapi.Trigger, subjects []string) bool {
	if len(subjects) == 0 {
		return false
	}
	got := map[string]int{}
	for _, t := range triggers {
		if t.Type != standingapi.TriggerEvent || t.Subject == "" {
			return false
		}
		got[t.Subject]++
	}
	if len(got) != len(subjects) {
		return false
	}
	for _, s := range subjects {
		if got[s] != 1 {
			return false
		}
	}
	return true
}

// oldCodeReport is how the soul of the code guardian ended before it kept quiet when
// it found nothing.
const (
	newCodeReport = "leave it and report only if there are findings. Notify the owner only when " +
		"you changed something or need a human."
	oldCodeReport = "leave it and report. Always finish by notifying the owner with a short " +
		"digest: what you reviewed, what you improved, and what needs a human."
)

// The slugs of the guardians that wake on a timer.
const (
	HealthGuardian = "guardian-health"
	StuckGuardian  = "guardian-stuck"
	CodeGuardian   = "guardian-code"
)

// AsShipped reports whether the agent and its task are a guardian as AGEZT ships it,
// so that what it looks at is known without asking it. One whose soul or task the
// owner rewrote may look at more.
func AsShipped(p agentapi.Profile, task string) bool {
	i := slices.IndexFunc(guardians, func(g guardian) bool { return g.slug == p.Slug })
	if i < 0 || !p.System {
		return false
	}
	soul := strings.Replace(p.Soul, oldCodeReport, newCodeReport, 1)
	return strings.TrimSpace(task) == guardians[i].plan && strings.TrimSpace(soul) == guardians[i].soul
}
