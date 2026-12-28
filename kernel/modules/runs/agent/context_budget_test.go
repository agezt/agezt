// SPDX-License-Identifier: MIT

package agent_test

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/runs/agent"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// TestRun_ContextBudgetCompacts: a run with several large tool outputs and a low
// ContextBudget journals a context.compacted event — the loop trimmed its own
// context (SPEC-10 §3) by eliding the oldest tool outputs.
func TestRun_ContextBudgetCompacts(t *testing.T) {
	b, j := newTestBus(t)
	big := strings.Repeat("Z", 4000)

	// Three tool rounds, then a final answer — enough history that the oldest
	// tool outputs fall outside the protected tail.
	prov := mock.New(
		testToolUse("c1", "dump", map[string]any{}),
		testToolUse("c2", "dump", map[string]any{}),
		testToolUse("c3", "dump", map[string]any{}),
		mock.FinalText("done"),
	)
	if _, err := agent.Run(context.Background(), agent.LoopConfig{
		Provider:           prov,
		Tools:              map[string]toolapi.Tool{"dump": bigTool{out: big}},
		Bus:                b,
		Actor:              "agent-1",
		CorrelationID:      "corr-ctx",
		ContextBudget:      5000, // far below 3×4000 of tool output
		ContextProtectLast: 2,
	}, "dump repeatedly"); err != nil {
		t.Fatalf("Run: %v", err)
	}

	var got struct {
		Elided    int `json:"elided"`
		Reclaimed int `json:"reclaimed_chars"`
		Before    int `json:"context_chars_before"`
		After     int `json:"context_chars_after"`
		Budget    int `json:"budget"`
	}
	count := 0
	_ = j.Range(func(e *event.Event) error {
		if e.Kind == event.KindContextCompacted {
			_ = json.Unmarshal(e.Payload, &got)
			count++
		}
		return nil
	})
	if count == 0 {
		t.Fatal("expected at least one context.compacted event")
	}
	if got.Elided == 0 || got.Reclaimed == 0 {
		t.Errorf("compaction payload looks empty: %+v", got)
	}
	if got.After > got.Before {
		t.Errorf("after %d should be < before %d", got.After, got.Before)
	}
	if got.Budget != 5000 {
		t.Errorf("budget echoed %d, want 5000", got.Budget)
	}
}

func TestRun_EventOrderPolicyResultBeforeCompaction(t *testing.T) {
	b, j := newTestBus(t)
	big := strings.Repeat("Z", 4000)
	prov := mock.New(
		testToolUse("c1", "dump", map[string]any{}),
		testToolUse("c2", "dump", map[string]any{}),
		testToolUse("c3", "dump", map[string]any{}),
		mock.FinalText("done"),
	)
	if _, err := agent.Run(context.Background(), agent.LoopConfig{
		Provider:           prov,
		Tools:              map[string]toolapi.Tool{"dump": bigTool{out: big}},
		Bus:                b,
		Actor:              "agent-order",
		CorrelationID:      "corr-order",
		ContextBudget:      5000,
		ContextProtectLast: 2,
	}, "dump repeatedly"); err != nil {
		t.Fatalf("Run: %v", err)
	}

	var kinds []event.Kind
	_ = j.Range(func(e *event.Event) error {
		kinds = append(kinds, e.Kind)
		return nil
	})
	first := func(kind event.Kind) int {
		for i, got := range kinds {
			if got == kind {
				return i
			}
		}
		return -1
	}
	nextAfter := func(kind event.Kind, after int) int {
		for i := after + 1; i < len(kinds); i++ {
			if kinds[i] == kind {
				return i
			}
		}
		return -1
	}
	lastBefore := func(kind event.Kind, before int) int {
		for i := before - 1; i >= 0; i-- {
			if kinds[i] == kind {
				return i
			}
		}
		return -1
	}

	compact := first(event.KindContextCompacted)
	policy := lastBefore(event.KindPolicyDecision, compact)
	invoked := lastBefore(event.KindToolInvoked, compact)
	result := lastBefore(event.KindToolResult, compact)
	nextRequest := nextAfter(event.KindLLMRequest, compact)
	if policy < 0 || invoked < 0 || result < 0 || compact < 0 || nextRequest < 0 {
		t.Fatalf("missing expected events in order invariant; got %v", kinds)
	}
	if !(policy < invoked && invoked < result && result < compact && compact < nextRequest) {
		t.Fatalf("bad loop event order: policy=%d invoked=%d result=%d compact=%d next_llm_request=%d kinds=%v",
			policy, invoked, result, compact, nextRequest, kinds)
	}
}

func TestRun_ContextCompactionPayloadReportsSkillRescue(t *testing.T) {
	b, j := newTestBus(t)
	marked := `{"_agezt_context_rescue":"skill_resource","content":"` + strings.Repeat("S", 4000) + `"}`
	plain := strings.Repeat("P", 4000)
	prov := mock.New(
		testToolUse("c1", "skillread", map[string]any{}),
		testToolUse("c2", "dump", map[string]any{}),
		testToolUse("c3", "dump", map[string]any{}),
		mock.FinalText("done"),
	)
	if _, err := agent.Run(context.Background(), agent.LoopConfig{
		Provider:             prov,
		Tools:                map[string]toolapi.Tool{"skillread": bigTool{out: marked}, "dump": bigTool{out: plain}},
		Bus:                  b,
		Actor:                "agent-1",
		CorrelationID:        "corr-rescue",
		ContextBudget:        5000,
		ContextProtectLast:   2,
		ContextRescueMarkers: []string{toolapi.DefaultContextRescueMarker},
	}, "read skill resource then dump repeatedly"); err != nil {
		t.Fatalf("Run: %v", err)
	}
	var got struct {
		Elided            int `json:"elided"`
		SkillRescuedCount int `json:"skill_rescued_count"`
		SkillRescuedChars int `json:"skill_rescued_chars"`
	}
	_ = j.Range(func(e *event.Event) error {
		if e.Kind == event.KindContextCompacted {
			_ = json.Unmarshal(e.Payload, &got)
		}
		return nil
	})
	if got.Elided == 0 || got.SkillRescuedCount != 1 || got.SkillRescuedChars != len(marked) {
		t.Fatalf("context.compacted rescue payload = %+v, want elision plus one rescued skill resource", got)
	}
}

// TestRun_NoContextBudgetNoCompaction: without a budget there is no compaction,
// even with large outputs — the historical full-history behaviour is unchanged.
func TestRun_NoContextBudgetNoCompaction(t *testing.T) {
	b, j := newTestBus(t)
	big := strings.Repeat("Z", 4000)
	prov := mock.New(
		testToolUse("c1", "dump", map[string]any{}),
		testToolUse("c2", "dump", map[string]any{}),
		mock.FinalText("done"),
	)
	if _, err := agent.Run(context.Background(), agent.LoopConfig{
		Provider:      prov,
		Tools:         map[string]toolapi.Tool{"dump": bigTool{out: big}},
		Bus:           b,
		Actor:         "agent-1",
		CorrelationID: "corr-nobudget",
	}, "dump"); err != nil {
		t.Fatalf("Run: %v", err)
	}
	n := 0
	_ = j.Range(func(e *event.Event) error {
		if e.Kind == event.KindContextCompacted {
			n++
		}
		return nil
	})
	if n != 0 {
		t.Errorf("no budget → no context.compacted, got %d", n)
	}
}

// stepper asks for a tool steps times and keeps what it was sent.
type stepper struct {
	steps int
	sent  [][]llm.Message
}

func (*stepper) Name() string { return "stepper" }

func (p *stepper) Complete(_ context.Context, req llm.CompletionRequest) (*llm.CompletionResponse, error) {
	p.sent = append(p.sent, slices.Clone(req.Messages))
	if len(p.sent) > p.steps {
		done := mock.FinalText("done")
		return &done, nil
	}
	next := testToolUse(fmt.Sprintf("c%d", len(p.sent)), "dump", map[string]any{"n": len(p.sent)})
	return &next, nil
}

// A provider reads from its cache only what is the same from the start of the request on.
// So a conversation over its budget is shortened now and then, not a bit in each step.
func TestRun_AShortenedConversationStaysTheSameForAWhile(t *testing.T) {
	b, _ := newTestBus(t)
	p := &stepper{steps: 40}
	if _, err := agent.Run(context.Background(), agent.LoopConfig{
		Provider: p, Tools: map[string]toolapi.Tool{"dump": bigTool{out: strings.Repeat("Z", 1000)}},
		Bus: b, Actor: "agent-1", CorrelationID: "corr-steps", ContextBudget: 15_000,
	}, "dump again and again"); err != nil {
		t.Fatal(err)
	}
	changed := 0
	for i := 1; i < len(p.sent); i++ {
		before := p.sent[i-1]
		if len(p.sent[i]) < len(before) || !reflect.DeepEqual(before, p.sent[i][:len(before)]) {
			changed++
		}
	}
	if changed == 0 || changed > 8 {
		t.Errorf("%d of %d requests changed what was sent before", changed, len(p.sent))
	}
}
