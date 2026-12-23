// SPDX-License-Identifier: MIT

package agent_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/runs/agent"
)

type restartingProv struct{ streamProv }

func (p *restartingProv) CompleteStream(_ context.Context, _ llm.CompletionRequest, onChunk func(llm.Chunk) error) (*llm.CompletionResponse, error) {
	for _, c := range []llm.Chunk{{TextDelta: "half"}, {Restart: true}, {TextDelta: "whole"}} {
		if err := onChunk(c); err != nil {
			return nil, err
		}
	}
	return &llm.CompletionResponse{Message: llm.Message{Role: llm.RoleAssistant, Content: "whole"}, StopReason: llm.StopEndTurn}, nil
}

// Live consumers learn, in order, that the half they show is void.
func TestRun_ARestartedAnswerTellsLiveConsumers(t *testing.T) {
	b, _ := newTestBus(t)
	sub, err := b.Subscribe("agent.>", 64)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	got, err := agent.Run(context.Background(), agent.LoopConfig{Provider: &restartingProv{}, Bus: b, Actor: "a", CorrelationID: "c"}, "hi")
	if err != nil || got != "whole" {
		t.Fatalf("Run = %q, %v", got, err)
	}
	var kinds []event.Kind
	for len(kinds) < 3 {
		select {
		case ev := <-sub.C:
			switch ev.Kind {
			case event.KindLLMToken, event.KindLLMRestarted:
				if !ev.IsEphemeral() {
					t.Errorf("%s was journaled", ev.Kind)
				}
				kinds = append(kinds, ev.Kind)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("saw only %v", kinds)
		}
	}
	if kinds[0] != event.KindLLMToken || kinds[1] != event.KindLLMRestarted || kinds[2] != event.KindLLMToken {
		t.Errorf("events = %v, want token, restarted, token", kinds)
	}
}

type silentProv struct{ streamProv }

func (p *silentProv) CompleteStream(context.Context, llm.CompletionRequest, func(llm.Chunk) error) (*llm.CompletionResponse, error) {
	return nil, fmt.Errorf("governor: %w", llm.ErrNoAnswer)
}

// A model that never answers is reported as a timeout, as it always was.
func TestRun_ASilentModelFailsAsATimeout(t *testing.T) {
	b, j := newTestBus(t)
	if _, err := agent.Run(context.Background(), agent.LoopConfig{Provider: &silentProv{}, Bus: b, Actor: "a", CorrelationID: "c"}, "hi"); err == nil {
		t.Fatal("the run succeeded without an answer")
	}
	if reason, _ := failureReasonOf(t, j); reason != "timeout" {
		t.Errorf("reason = %q, want timeout", reason)
	}
}
