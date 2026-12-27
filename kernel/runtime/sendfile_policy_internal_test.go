// SPDX-License-Identifier: MIT

package runtime

import (
	"context"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/modules/runs/runctx"
	"github.com/agezt/agezt/plugins/providers/mock"
)

// send_media with a path reads a workspace file, so it needs file.read besides notify:
// otherwise it would send out what the owner keeps from the file tool.
func TestSendingAWorkspaceFileNeedsFileRead(t *testing.T) {
	byPath := llm.ToolCall{Name: "send_media", Input: []byte(`{"path":"report.pdf"}`)}
	byRef := llm.ToolCall{Name: "send_media", Input: []byte(`{"artifact":"abc"}`)}
	noFileTool := runctx.WithAgentProfile(context.Background(), agentapi.Profile{Slug: "a", ToolDeny: []string{"file"}})

	listed := func(tools ...string) context.Context { return runctx.WithTools(context.Background(), tools) }

	for name, c := range map[string]struct {
		ctx          context.Context
		notify, read edict.TrustLevel
		path, ref    bool
	}{
		"both free":           {context.Background(), edict.LevelAllow, edict.LevelAllow, true, true},
		"file.read off":       {context.Background(), edict.LevelAllow, edict.LevelDeny, false, true},
		"file.read asks":      {context.Background(), edict.LevelAllow, edict.LevelAsk, false, true},
		"notify off":          {context.Background(), edict.LevelDeny, edict.LevelAllow, false, false},
		"run without files":   {listed("send_media"), edict.LevelAllow, edict.LevelAllow, false, true},
		"run with files":      {listed("send_media", " File "), edict.LevelAllow, edict.LevelAllow, true, true},
		"agent without files": {noFileTool, edict.LevelAllow, edict.LevelAllow, false, true},
	} {
		t.Run(name, func(t *testing.T) {
			k, err := Open(Config{
				BaseDir:  t.TempDir(),
				Provider: mock.New(mock.FinalText("ok")),
				Tools:    map[string]toolapi.Tool{},
				Edict: edict.New(edict.Options{
					Levels:    map[edict.Capability]edict.TrustLevel{edict.CapNotify: c.notify, edict.CapFileRead: c.read},
					AskPolicy: edict.AskDeny,
				}),
			})
			if err != nil {
				t.Fatal(err)
			}
			defer k.Close()
			if v := k.policyHook(c.ctx, byPath); v.Allow != c.path {
				t.Errorf("a path: allow = %v (%s)", v.Allow, v.Reason)
			}
			if v := k.policyHook(c.ctx, byRef); v.Allow != c.ref {
				t.Errorf("an artifact: allow = %v (%s)", v.Allow, v.Reason)
			}
		})
	}
}

// Under a ceiling notify is answered by the profile. That must not answer for a file.read
// the owner set to ask.
func TestAnAnsweredNotifyDoesNotAnswerForFileRead(t *testing.T) {
	k, err := Open(Config{
		BaseDir:         t.TempDir(),
		Provider:        mock.New(mock.FinalText("ok")),
		Tools:           map[string]toolapi.Tool{},
		AutoApproveFree: true,
		Edict: edict.New(edict.Options{
			Levels:    map[edict.Capability]edict.TrustLevel{edict.CapNotify: edict.LevelAllow, edict.CapFileRead: edict.LevelAsk},
			AskPolicy: edict.AskPrompt,
		}),
	})
	if err != nil {
		t.Fatal(err)
	}
	defer k.Close()
	ctx, cancel := context.WithCancel(runctx.WithTrustCeiling(context.Background(), edict.LevelAsk))
	defer cancel()

	if v := k.policyHook(ctx, llm.ToolCall{Name: "send_media", Input: []byte(`{"artifact":"abc"}`)}); !v.Allow {
		t.Fatalf("an artifact should pass under the ceiling: %s", v.Reason)
	}
	done := make(chan bool, 1)
	go func() {
		done <- k.policyHook(ctx, llm.ToolCall{Name: "send_media", Input: []byte(`{"path":"report.pdf"}`)}).Allow
	}()
	for deadline := time.Now().Add(10 * time.Second); k.approvals.PendingCount() == 0; time.Sleep(5 * time.Millisecond) {
		select {
		case allow := <-done:
			t.Fatalf("nobody was asked; allow = %v", allow)
		default:
		}
		if time.Now().After(deadline) {
			t.Fatal("no approval request appeared")
		}
	}
	if got := k.approvals.Pending()[0].Capability; got != string(edict.CapFileRead) {
		t.Errorf("asked about %q, want file.read", got)
	}
	cancel()
	if <-done {
		t.Error("an unanswered request was allowed")
	}
}
