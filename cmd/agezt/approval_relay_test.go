// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"context"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	appapprovals "github.com/agezt/agezt/kernel/app/approvals"
	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/journal"
	"github.com/agezt/agezt/kernel/redact"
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
	red := redact.New()
	red.SetSecrets([]string{"s3cr3t-literal-value"})
	b.SetRedactor(red)
	t.Cleanup(func() { b.Close(); j.Close() })
	reg := approval.New(approval.Config{Bus: b})
	var allowed []string
	relay := &approvalRelay{
		live: appapprovals.NewLive(reg).WithAllow(func(_ context.Context, c string) error {
			allowed = append(allowed, c)
			return nil
		}),
		pending:  reg.Get,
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
	if p.RunID != "root" || p.Capability != "shell" || p.Input != `{"command":"x"}` || !p.Rememberable || p.InputHidden || p.ExpiresUnix == 0 {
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

	// What reaches the channel went through the redactor, and says so.
	go func() {
		out <- reg.Submit(ctx, approval.SubmitSpec{Capability: "shell", Input: `{"command":"curl -H s3cr3t-literal-value"}`})
	}()
	p = recv(t, probe.prompts)
	if strings.Contains(p.Input, "s3cr3t") || !p.InputHidden {
		t.Fatalf("a secret went out, or its absence was not marked: %+v", p)
	}
	if err := probe.answer(ctx, channel.ApprovalAnswer{ID: p.ID, By: "x"}); err != nil {
		t.Fatal(err)
	}
	recv(t, out)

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

func TestStopEndsOnlyWhatThisPersonAskedFor(t *testing.T) {
	ended := map[string]context.CancelFunc{}
	var mu sync.Mutex
	r := &approvalRelay{byReply: map[string]*channel.ReplyApprovals{}, runs: map[string]talk{}, resumed: map[string]talk{}, stop: func(id string) bool {
		mu.Lock()
		defer mu.Unlock()
		ended[id]()
		return true
	}}
	begun := make(chan struct{}, 2)
	h := r.handle(func(ctx context.Context, _ channel.UnifiedMessage, corr string) (channel.Reply, error) {
		run, cancel := context.WithCancel(ctx)
		mu.Lock()
		ended[corr] = cancel
		mu.Unlock()
		begun <- struct{}{}
		<-run.Done()
		return channel.Reply{}, run.Err()
	})
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	msg := func(sender, text string) channel.UnifiedMessage {
		return channel.UnifiedMessage{ChannelKind: "signal", ChannelID: "room", Sender: sender, Text: text}
	}
	results := make(chan error, 1)
	go func() { _, err := h(ctx, msg("ana", "work"), "run-ana"); results <- err }()
	go func() { _, _ = h(ctx, msg("ben", "work"), "run-ben") }()
	recv(t, begun)
	recv(t, begun)
	if reply, _ := h(ctx, msg("cem", "/stop"), "c"); reply.Text != "Nothing is running." {
		t.Errorf("a stranger's /stop: %q", reply.Text)
	}
	if reply, _ := h(ctx, msg("ana", "/stop"), "c"); reply.Text != "Stopped." {
		t.Errorf("/stop: %q", reply.Text)
	}
	if err := recv(t, results); err != nil {
		t.Errorf("the stopped run is reported as a failure: %v", err)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, on := r.runs["run-ben"]; !on || len(r.runs) != 1 {
		t.Errorf("runs left: %v", r.runs)
	}
}

// A run that goes on after a restart answers no message of this daemon, and /stop must
// reach it all the same: for its person only, and in Telegram for its chat only.
func TestStopReachesAResumedRun(t *testing.T) {
	var ended []string
	r := &approvalRelay{byReply: map[string]*channel.ReplyApprovals{}, runs: map[string]talk{}, resumed: map[string]talk{}, stop: func(id string) bool {
		ended = append(ended, id)
		return true
	}}
	h := r.handle(nil)
	say := func(sender string) string {
		reply, _ := h(channel.WithInstance(t.Context(), "signal#work"), channel.UnifiedMessage{ChannelKind: "signal", ChannelID: "room", Sender: sender, Text: "/stop"}, "c")
		return reply.Text
	}
	ana := r.follow("run-ana", toolapi.Conversation{Channel: "signal", Account: "signal#work", ChatID: "room", Sender: "ana"})
	tg := r.follow("run-tg", toolapi.Conversation{Channel: "telegram", ChatID: "42", Sender: "ana"})
	if got := say("ben"); got != "Nothing is running." {
		t.Errorf("somebody else's /stop: %q", got)
	}
	if got := say("ana"); got != "Stopped." || !ana() {
		t.Errorf("/stop: %q", got)
	}
	if r.stopChat("telegram", "43") || r.stopChat("telegram#work", "42") {
		t.Error("/stop reached another chat")
	}
	if !r.stopChat("telegram", "42") || !tg() || !slices.Equal(ended, []string{"run-ana", "run-tg"}) {
		t.Errorf("ended %v", ended)
	}
	if done := r.follow("run-end", toolapi.Conversation{Channel: "telegram", ChatID: "42"}); done() || r.stopChat("telegram", "42") {
		t.Error("a run that ended by itself counts as stopped, or can still be stopped")
	}
}
