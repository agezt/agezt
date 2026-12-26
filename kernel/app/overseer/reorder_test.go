// SPDX-License-Identifier: MIT

package overseer

import (
	"reflect"
	"strings"
	"testing"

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
		{"chat", nil, "is empty"},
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
