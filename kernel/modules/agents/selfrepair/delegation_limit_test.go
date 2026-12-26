// SPDX-License-Identifier: MIT

package selfrepair

import (
	"context"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/modules/agents/roster"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// Each hand-over is a model run that costs money, so a line of owners must end by itself.
func TestDelegationEnds(t *testing.T) {
	for name, tc := range map[string]struct {
		answers []string
		calls   int
	}{
		"two hand it back and forth": {[]string{"a", "b", "a", "b", "a", "b"}, 1},
		"always somebody new":        {[]string{"d", "e", "f", "g", "h", "i"}, maxDelegations},
	} {
		t.Run(name, func(t *testing.T) {
			var script []llm.CompletionResponse
			for _, to := range tc.answers {
				script = append(script, mock.FinalText("```json\n{\"resolution\":\"delegated\",\"summary\":\"yours\",\"delegate_to\":\""+to+"\"}\n```"))
			}
			p := mock.New(script...)
			k := newAutoRepairKernel(t, p)
			for _, s := range []string{"builder", "a", "b", "d", "e", "f", "g", "h", "i"} {
				if _, err := k.RosterService().Add(roster.Profile{Slug: s, Name: s, Enabled: true, Soul: "x"}); err != nil {
					t.Fatal(err)
				}
			}
			err := newAutoRepairCoordinator(time.Hour).applyDelegatedResolution(context.Background(), autoRepairPorts(k), &fakeAutoRepairMailbox{}, nil,
				autoRepairCandidate{Slug: "builder", Mode: "x"},
				autoRepairWakeResult{Target: "a", Correlation: "c", Resolution: &autoRepairResolution{Resolution: "delegated", Summary: "s", DelegateTo: "b"}})
			if err != nil {
				t.Fatal(err)
			}
			if p.CallCount() != tc.calls {
				t.Errorf("model calls = %d, want %d", p.CallCount(), tc.calls)
			}
		})
	}
}
