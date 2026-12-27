// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// sendTool sends once started, and does not get to say so.
type sendTool struct{ sent chan struct{} }

func (*sendTool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{Name: "shell", InputSchema: json.RawMessage(`{"type":"object"}`)}
}

func (s *sendTool) Invoke(ctx context.Context, _ json.RawMessage) (toolapi.Result, error) {
	s.sent <- struct{}{}
	<-ctx.Done()
	return toolapi.Result{}, ctx.Err()
}

// A run that goes on after a restart asked for the call that was cut off as if it had
// never been made.
func TestAResumedRunKnowsWhichCallWasCutOff(t *testing.T) {
	home := t.TempDir()
	first := resumeProviderFunc(func(context.Context, llm.CompletionRequest) (*llm.CompletionResponse, error) {
		return &llm.CompletionResponse{StopReason: llm.StopToolUse, Message: llm.Message{Role: llm.RoleAssistant,
			ToolCalls: []llm.ToolCall{{ID: "c1", Name: "shell", Input: json.RawMessage(`{"command":"send the letter"}`)}}}}, nil
	})
	tool := &sendTool{sent: make(chan struct{}, 1)}
	cfg := kernelruntime.Config{BaseDir: home, Provider: first, Model: "m", ResumeEnabled: true, Tools: map[string]toolapi.Tool{"shell": tool},
		Edict: edict.New(edict.Options{Levels: map[edict.Capability]edict.TrustLevel{edict.CapShell: edict.LevelAllow}, AskPolicy: edict.AskAllow})}
	k, err := kernelruntime.Open(withRoster(t, cfg))
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() { _, _ = k.RunnerService().RunWith(ctx, "cut-off", "write to Ada"); close(done) }()
	select {
	case <-tool.sent:
	case <-time.After(5 * time.Second):
		t.Fatal("the tool did not start")
	}
	if k.Suspend("test restart") != 1 {
		t.Fatal("the run was not put aside")
	}
	cancel()
	<-done
	if err := k.Close(); err != nil {
		t.Fatal(err)
	}

	asked := make(chan []llm.Message, 1)
	cfg.Provider = resumeProviderFunc(func(_ context.Context, req llm.CompletionRequest) (*llm.CompletionResponse, error) {
		asked <- req.Messages
		answer := mock.FinalText("I looked: it was sent")
		return &answer, nil
	})
	again, err := kernelruntime.Open(withRoster(t, cfg))
	if err != nil {
		t.Fatal(err)
	}
	defer again.Close()
	buildResumer(context.Background(), again, findInterruptedRuns(again))
	select {
	case messages := <-asked:
		last := messages[len(messages)-1]
		if last.Role != llm.RoleUser || !strings.Contains(last.Content, `- shell {"command":"send the letter"} (was cut off)`) || !strings.Contains(last.Content, "check whether it was done") {
			t.Errorf("%+v", messages)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the run did not go on")
	}
	for end := time.Now().Add(5 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		if _, left, err := again.ResumeStore().Get("cut-off"); err != nil || !left {
			break
		}
		if time.Now().After(end) {
			t.Fatal("the run did not end")
		}
	}
}
