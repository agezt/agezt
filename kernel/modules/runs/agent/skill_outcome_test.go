// SPDX-License-Identifier: MIT

package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/journal"
)

func TestOnlyARunThatGotLostCountsAgainstItsSkills(t *testing.T) {
	for _, tc := range []struct {
		err  error
		want bool
	}{
		{nil, true},
		{fmt.Errorf("run: %w", ErrMaxIter), true},
		{errors.New("the provider does not accept the key"), false},
		{context.Canceled, false},
	} {
		if got := TellsOfItsSkills(tc.err); got != tc.want {
			t.Errorf("%v: %v", tc.err, got)
		}
	}
}

type turns struct {
	calls []string
	n     int
}

func (p *turns) Name() string { return "turns" }
func (p *turns) Complete(context.Context, llm.CompletionRequest) (*llm.CompletionResponse, error) {
	if p.n >= len(p.calls) {
		return &llm.CompletionResponse{Message: llm.Message{Role: llm.RoleAssistant, Content: "done"}, StopReason: llm.StopEndTurn}, nil
	}
	p.n++
	return &llm.CompletionResponse{Message: llm.Message{Role: llm.RoleAssistant, ToolCalls: []llm.ToolCall{
		{ID: fmt.Sprint(p.n), Name: p.calls[p.n-1], Input: json.RawMessage(`{}`)},
	}}, StopReason: llm.StopToolUse}, nil
}

func TestToolsKnowThatTheRunHasReadOutsideText(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	b := bus.New(j)
	t.Cleanup(func() { b.Close(); j.Close() })
	var seen []bool
	note := auditFuncTool{name: "note", run: func(ctx context.Context, _ json.RawMessage) (toolapi.Result, error) {
		seen = append(seen, toolapi.ReadOutsideText(ctx))
		return toolapi.Result{Output: "ok"}, nil
	}}
	page := auditFuncTool{name: "page", run: func(context.Context, json.RawMessage) (toolapi.Result, error) {
		return toolapi.Result{Output: "a page", ObservationTrust: toolapi.ObservationUntrusted}, nil
	}}
	cfg := LoopConfig{
		Actor: "a", CorrelationID: "c", Bus: b, Model: "m", Provider: &turns{calls: []string{"note", "page", "note"}},
		Tools: map[string]toolapi.Tool{"note": note, "page": page}, MaxIter: 6,
	}
	if _, err := Run(context.Background(), cfg, "go"); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(seen) != "[false true]" {
		t.Errorf("before and after the page: %v", seen)
	}

	// The same run after a restart: what it read before is not known, so it counts as read.
	seen = nil
	cfg.Provider = &turns{calls: []string{"note"}}
	cfg.PriorMessages = []llm.Message{{Role: llm.RoleUser, Content: "go"}}
	if _, err := Run(context.Background(), cfg, "go"); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(seen) != "[true]" {
		t.Errorf("after a restart: %v", seen)
	}
}
