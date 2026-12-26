// SPDX-License-Identifier: MIT

package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/journal"
)

type auditOneTurnProvider struct{ called atomic.Bool }

func (p *auditOneTurnProvider) Name() string { return "stub" }
func (p *auditOneTurnProvider) Complete(_ context.Context, _ llm.CompletionRequest) (*llm.CompletionResponse, error) {
	if p.called.Swap(true) {
		return &llm.CompletionResponse{Message: llm.Message{Role: llm.RoleAssistant, Content: "done"}}, nil
	}
	calls := make([]llm.ToolCall, 6)
	for i := range calls {
		calls[i] = llm.ToolCall{ID: fmt.Sprintf("t%d", i+1), Name: "block", Input: json.RawMessage(`{}`)}
	}
	return &llm.CompletionResponse{
		Message:    llm.Message{Role: llm.RoleAssistant, ToolCalls: calls},
		StopReason: llm.StopToolUse,
	}, nil
}

type auditFuncTool struct {
	name string
	run  func(context.Context, json.RawMessage) (toolapi.Result, error)
}

func (f auditFuncTool) Definition() toolapi.ToolDef { return toolapi.ToolDef{Name: f.name} }
func (f auditFuncTool) Invoke(ctx context.Context, in json.RawMessage) (toolapi.Result, error) {
	return f.run(ctx, in)
}

func TestExecuteToolJobs_SkipsQueuedParallelCallsAfterCancel(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatalf("journal.Open: %v", err)
	}
	t.Cleanup(func() { j.Close() })
	b := bus.New(j)
	t.Cleanup(b.Close)

	ctx, cancel := context.WithCancel(context.Background())
	var started, startedAfterCancel atomic.Int32
	bothStarted := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once

	tool := auditFuncTool{
		name: "block",
		run: func(tctx context.Context, _ json.RawMessage) (toolapi.Result, error) {
			if tctx.Err() != nil {
				startedAfterCancel.Add(1)
				return toolapi.Result{Output: "ran-after-cancel"}, nil
			}
			if started.Add(1) == 2 {
				once.Do(func() { close(bothStarted) })
			}
			<-release
			return toolapi.Result{Output: "ok"}, nil
		},
	}

	go func() {
		<-bothStarted
		cancel()
		close(release)
	}()

	_, _ = Run(ctx, LoopConfig{
		Actor:            "audit",
		CorrelationID:    "corr-1",
		Bus:              b,
		Provider:         &auditOneTurnProvider{},
		Tools:            map[string]toolapi.Tool{"block": tool},
		MaxParallelTools: 2,
	}, "run")

	if started.Load() != 2 || startedAfterCancel.Load() != 0 {
		t.Fatalf("started=%d startedAfterCancel=%d, want (2, 0)", started.Load(), startedAfterCancel.Load())
	}
}

type auditNilRespProvider struct{}

func (auditNilRespProvider) Name() string { return "nilresp" }
func (auditNilRespProvider) Complete(_ context.Context, _ llm.CompletionRequest) (*llm.CompletionResponse, error) {
	return nil, nil
}

func TestNilProviderResponseReturnsError(t *testing.T) {
	var out map[string]any
	if _, err := GenerateObject(context.Background(), auditNilRespProvider{}, llm.CompletionRequest{}, json.RawMessage(`{"type":"object"}`), &out); err == nil {
		t.Fatal("GenerateObject must return error on (nil, nil) response")
	}
	wrapped := Wrap(auditNilRespProvider{}, SimulateStreamingMiddleware())
	sp := wrapped.(llm.StreamingProvider)
	if _, err := sp.CompleteStream(context.Background(), llm.CompletionRequest{}, func(llm.Chunk) error { return nil }); err == nil {
		t.Fatal("synthesizeStream must return error on (nil, nil) response")
	}
}
