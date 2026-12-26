// SPDX-License-Identifier: MIT

package overseer

import (
	"testing"

	"github.com/agezt/agezt/kernel/contract/agentapi"
)

func TestBulkDelete_RespectsFleetLock(t *testing.T) {
	var deleted int
	s := &kernelSource{
		fleetLock: true,
		ports: Ports{
			deleteProfile: func(string) (bool, error) {
				deleted++
				return true, nil
			},
		},
	}
	res := s.BulkDelete([]string{"worker"})
	if len(res) != 1 || res[0].Success || deleted != 0 {
		t.Fatalf("BulkDelete bypassed fleetLock: res=%+v deleted=%d", res, deleted)
	}
}

func TestCloneAgent_DoesNotMutateSourceConfigOverrides(t *testing.T) {
	src := agentapi.Profile{
		Slug:            "src",
		Enabled:         true,
		ConfigOverrides: map[string]string{"K": "old"},
	}
	var saved agentapi.Profile
	s := &kernelSource{
		ports: Ports{
			profile: func(slug string) (agentapi.Profile, bool) {
				if slug == "src" {
					return src, true
				}
				return agentapi.Profile{}, false
			},
			createProfile: func(p agentapi.Profile) (agentapi.Profile, error) {
				saved = p
				return p, nil
			},
		},
	}
	if _, err := s.CloneAgent("src", agentapi.Profile{
		Slug:            "dst",
		ConfigOverrides: map[string]string{"K": "new"},
	}); err != nil {
		t.Fatalf("CloneAgent: %v", err)
	}
	if src.ConfigOverrides["K"] != "old" {
		t.Fatalf("source ConfigOverrides mutated to %q, want old", src.ConfigOverrides["K"])
	}
	if saved.ConfigOverrides["K"] != "new" {
		t.Fatalf("cloned ConfigOverrides = %q, want new", saved.ConfigOverrides["K"])
	}
}
