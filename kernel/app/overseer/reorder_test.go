// SPDX-License-Identifier: MIT

package overseer

import (
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/llm"
)

type chainsGovernor struct {
	llm.Provider
	chains map[string][]string
}

func (g *chainsGovernor) TaskModelChainsView() map[string][]string {
	out := map[string][]string{}
	for k, v := range g.chains {
		out[k] = append([]string(nil), v...)
	}
	return out
}
func (g *chainsGovernor) SetTaskModelChains(c map[string][]string) { g.chains = c }

func TestReorderTaskModelChain(t *testing.T) {
	gov := &chainsGovernor{chains: map[string][]string{"chat": {"a", "b", "c"}, "code": {"x"}}}
	s := &kernelSource{ports: Ports{liveProvider: func() llm.Provider { return gov }}, baseDir: t.TempDir()}
	for _, tc := range []struct {
		task   string
		models []string
		want   string
	}{
		{"chat", []string{"a", "z"}, "not in the chain"},
		{"chat", []string{"a", "a"}, "named twice"},
		{"chat", nil, "name every model"},
		{"chat", []string{"b", "c"}, "Only the owner"},
		{"mail", []string{"a"}, "no chain of its own"},
	} {
		if err := s.ReorderTaskModelChain(tc.task, tc.models); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%v: %v", tc, err)
		}
	}
	if err := s.ReorderTaskModelChain("chat", []string{"b", "c", "a"}); err != nil {
		t.Fatal(err)
	}
	if want := map[string][]string{"chat": {"b", "c", "a"}, "code": {"x"}}; !reflect.DeepEqual(s.TaskModelChains(), want) {
		t.Errorf("chains: %v", s.TaskModelChains())
	}
	s.fleetLock = true
	if err := s.ReorderTaskModelChain("chat", []string{"a", "b"}); err == nil {
		t.Error("a locked fleet let an agent change a chain")
	}
}

// Whoever starts a repair is told an id; the run has to be found under it.
func TestRepairRunsUnderTheGivenID(t *testing.T) {
	var corr, brief string
	s := &kernelSource{baseDir: t.TempDir(), ports: Ports{
		profile:      func(string) (agentapi.Profile, bool) { return agentapi.Profile{Slug: "cook", Enabled: true}, true },
		fleetScan:    func(int64) agentapi.ReaperReport { return agentapi.ReaperReport{} },
		liveProvider: func() llm.Provider { return nil },
		launch: func(_ context.Context, id, intent string, _ *agentapi.RetryPolicy) (string, error) {
			corr, brief = id, intent
			return "all well", nil
		},
	}}
	res, err := s.RepairAgentAs("run-told", "cook", "it forgets salt")
	if err != nil || corr != "run-told" || res.Correlation != "run-told" {
		t.Errorf("ran as %q, says %q, %v", corr, res.Correlation, err)
	}
	if !strings.Contains(brief, "look for latent weaknesses") || !strings.Contains(brief, "it forgets salt") {
		t.Errorf("a brief without evidence: %s", brief)
	}
}
