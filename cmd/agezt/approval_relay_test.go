// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	appapprovals "github.com/agezt/agezt/kernel/app/approvals"
	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/journal"
)

type relayProbe struct {
	channel.Channel
	answer  func(context.Context, channel.ApprovalAnswer) error
	prompts chan channel.ApprovalPrompt
	closed  chan string
}

func (p *relayProbe) BindApprovals(a func(context.Context, channel.ApprovalAnswer) error) {
	p.answer = a
}
func (p *relayProbe) PromptApproval(_ context.Context, a channel.ApprovalPrompt) error {
	p.prompts <- a
	return nil
}
func (p *relayProbe) CloseApproval(_ context.Context, id, outcome string) {
	p.closed <- id + " " + outcome
}

func recv[T any](t *testing.T, ch <-chan T) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(5 * time.Second):
		t.Fatal("nothing arrived")
		panic("unreachable")
	}
}

// A waiting request reaches the channel with the run a person started, the
// channel's answer releases it, and the channel is told how it ended.
func TestApprovalRelayCarriesRequestAndAnswer(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	b := bus.New(j)
	t.Cleanup(func() { b.Close(); j.Close() })
	reg := approval.New(approval.Config{Bus: b})
	var allowed []string
	relay := &approvalRelay{
		live: appapprovals.NewLive(reg).WithAllow(func(_ context.Context, c string) error {
			allowed = append(allowed, c)
			return nil
		}),
		channels: map[string]channel.ApprovalChannel{},
		stderr:   &bytes.Buffer{},
	}
	probe := &relayProbe{prompts: make(chan channel.ApprovalPrompt, 4), closed: make(chan string, 4)}
	relay.bind([]chanInstance{{key: "probe", ch: probe}, {key: "plain", ch: nil}})
	if len(relay.channels) != 1 {
		t.Fatalf("bound %d channels, want only the one that can carry approvals", len(relay.channels))
	}
	ctx := t.Context()
	if err := relay.start(ctx, b); err != nil {
		t.Fatal(err)
	}

	out := make(chan approval.Outcome, 1)
	go func() {
		out <- reg.Submit(ctx, approval.SubmitSpec{Capability: "shell", ToolName: "shell", Input: `{"command":"x"}`,
			CorrelationID: "child", RunID: "root", Rememberable: true})
	}()
	p := recv(t, probe.prompts)
	if p.RunID != "root" || p.Capability != "shell" || p.Input != `{"command":"x"}` || !p.Rememberable || p.ExpiresUnix == 0 {
		t.Fatalf("prompt = %+v", p)
	}
	if err := probe.answer(ctx, channel.ApprovalAnswer{ID: p.ID, Grant: true, Remember: "always", By: "telegram:42"}); err != nil {
		t.Fatal(err)
	}
	if got := recv(t, out); got.Decision != approval.DecisionGrant || got.ResolvedBy != "telegram:42" || !slices.Equal(allowed, []string{"shell"}) {
		t.Fatalf("outcome = %+v allowed = %v", got, allowed)
	}
	if got := recv(t, probe.closed); !strings.HasPrefix(got, p.ID) || !strings.Contains(got, "telegram:42") {
		t.Fatalf("closed = %q", got)
	}

	// "For this run" covers a sub-agent's request of the same tree.
	go func() {
		out <- reg.Submit(ctx, approval.SubmitSpec{Capability: "http.post", CorrelationID: "root", Rememberable: true})
	}()
	p = recv(t, probe.prompts)
	if err := probe.answer(ctx, channel.ApprovalAnswer{ID: p.ID, Grant: true, Remember: "run", By: "x"}); err != nil {
		t.Fatal(err)
	}
	recv(t, out)
	if !reg.RunAllowed("root", "http.post") || reg.RunAllowed("other", "http.post") {
		t.Fatal("the run grant must cover its own tree and nothing else")
	}
}
