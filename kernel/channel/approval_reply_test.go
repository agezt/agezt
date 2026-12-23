// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"
)

type replyDesk struct {
	*ReplyApprovals
	mu      sync.Mutex
	sent    []Outbound
	decided []ApprovalAnswer
	err     error
}

func newDesk(private bool, approvers ...string) *replyDesk {
	d := &replyDesk{}
	d.ReplyApprovals = NewReplyApprovals("signal#home", private, approvers, func(_ context.Context, o Outbound) error {
		d.mu.Lock()
		defer d.mu.Unlock()
		d.sent = append(d.sent, o)
		return nil
	})
	d.BindApprovals(func(_ context.Context, a ApprovalAnswer) error {
		d.decided = append(d.decided, a)
		return d.err
	})
	return d
}

var codeIn = regexp.MustCompile(`no (\d{4})`)

func (d *replyDesk) prompt(t *testing.T, p ApprovalPrompt) (code, text string) {
	t.Helper()
	if err := d.PromptApproval(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	text = d.sent[len(d.sent)-1].Text
	m := codeIn.FindStringSubmatch(text)
	if m == nil {
		t.Fatalf("no code in %q", text)
	}
	return m[1], text
}

func from(who, text string) UnifiedMessage {
	return UnifiedMessage{ChannelID: who, Sender: who, Text: text}
}

func TestReplyApprovals_ApproveAndDeny(t *testing.T) {
	d := newDesk(true, "+1")
	for word, grant := range map[string]bool{"yes": true, " NO ": false} {
		d.decided = nil
		code, text := d.prompt(t, ApprovalPrompt{ID: "ap-1", Capability: "shell", Input: "rm notes.txt"})
		if !strings.Contains(text, "rm notes.txt") || !strings.Contains(text, "yes "+code) {
			t.Fatalf("prompt = %q", text)
		}
		reply, taken := d.Reply(context.Background(), from("+1", word+" "+code+"."))
		if !taken || len(d.decided) != 1 || d.decided[0] != (ApprovalAnswer{ID: "ap-1", Grant: grant, By: "signal#home:+1"}) {
			t.Fatalf("%q: reply %q, decided %+v", word, reply, d.decided)
		}
		before := len(d.sent)
		d.CloseApproval(context.Background(), "ap-1", "settled")
		if len(d.sent) != before {
			t.Errorf("the one who answered was told twice: %q", d.sent[before].Text)
		}
	}
}

func TestReplyApprovals_WhatDecidesNothing(t *testing.T) {
	d := newDesk(true, "+1", "+2")
	code, _ := d.prompt(t, ApprovalPrompt{ID: "ap-1", Capability: "shell", Input: "x"})
	other := "1000"
	if code == other {
		other = "1001"
	}
	group := from("+1", "yes "+code)
	group.ThreadID = "group"
	for name, tc := range map[string]struct {
		msg   UnifiedMessage
		agent bool // the message is for the agent
	}{
		"a bare yes":          {from("+1", "yes"), true},
		"a sentence":          {from("+1", "yes "+code+" please"), true},
		"a code alone":        {from("+1", code), true},
		"somebody else":       {from("+3", "yes "+code), false},
		"an approver's group": {group, false},
		"another code":        {from("+1", "yes "+other), false},
	} {
		if _, taken := d.Reply(context.Background(), tc.msg); taken == tc.agent {
			t.Errorf("%s: taken = %v", name, taken)
		}
	}
	if len(d.decided) != 0 {
		t.Fatalf("decided %+v", d.decided)
	}
	// Settled elsewhere: both hear of it, and the code is dead.
	before := len(d.sent)
	d.CloseApproval(context.Background(), "ap-1", "Denied (console)")
	if len(d.sent) != before+2 {
		t.Errorf("%d people told, want 2", len(d.sent)-before)
	}
	if reply, _ := d.Reply(context.Background(), from("+1", "yes "+code)); len(d.decided) != 0 || !strings.Contains(reply, "No request") {
		t.Errorf("a dead code: %q, %+v", reply, d.decided)
	}
}

func TestReplyApprovals_WhatCannotBeReadCanOnlyBeDenied(t *testing.T) {
	d := newDesk(true, "+1")
	code, text := d.prompt(t, ApprovalPrompt{ID: "ap-1", Capability: "shell", Input: "x [hidden]", InputHidden: true})
	if strings.Contains(text, "write: yes") {
		t.Errorf("offered to approve what it hides: %q", text)
	}
	d.Reply(context.Background(), from("+1", "yes "+code))
	if len(d.decided) != 0 {
		t.Fatalf("approved unread: %+v", d.decided)
	}
	d.Reply(context.Background(), from("+1", "no "+code))
	if len(d.decided) != 1 || d.decided[0].Grant {
		t.Errorf("decided %+v, want a denial", d.decided)
	}
}

func TestReplyApprovals_AFailedAnswerSaysSo(t *testing.T) {
	d := newDesk(true, "+1")
	d.err = errors.New("the journal is full")
	code, _ := d.prompt(t, ApprovalPrompt{ID: "ap-1", Capability: "shell"})
	if reply, _ := d.Reply(context.Background(), from("+1", "yes "+code)); !strings.Contains(reply, "the journal is full") {
		t.Errorf("reply = %q", reply)
	}
}

// Where the sender cannot be trusted, or Send is public, nothing goes out and
// nothing is accepted.
func TestReplyApprovals_NothingOnAPublicChannel(t *testing.T) {
	d := newDesk(false, "+1")
	done := d.Running(context.Background(), from("eve", "do it"), "run-1")
	defer done()
	if err := d.PromptApproval(context.Background(), ApprovalPrompt{ID: "ap-1", RunID: "run-1"}); !errors.Is(err, ErrNoApprover) {
		t.Errorf("err = %v, want ErrNoApprover", err)
	}
	if _, taken := d.Reply(context.Background(), from("+1", "yes 1234")); taken || len(d.sent) != 0 {
		t.Errorf("taken %v, sent %+v", taken, d.sent)
	}
}

// The whole loop in one chat: the run waits, its owner's "yes" gets past it and
// past everything else they wrote, and somebody else is told why it takes long.
func TestReplyApprovals_TheAnswerDoesNotWaitForTheRun(t *testing.T) {
	ctx, stop := context.WithCancel(context.Background())
	var work Dispatcher
	wait := work.Start(ctx)
	defer wait()
	defer stop()
	d := newDesk(true, "+1")
	granted := make(chan struct{})
	d.BindApprovals(func(context.Context, ApprovalAnswer) error { close(granted); return nil })
	step := func(ch <-chan struct{}, what string) {
		t.Helper()
		select {
		case <-ch:
		case <-time.After(10 * time.Second):
			t.Fatal(what)
		}
	}
	say := func(who, text string, run func(context.Context)) {
		work.Do(ctx, Job{Channel: "signal", Key: who, Known: true, Text: text, Run: run})
	}

	started, finished := make(chan struct{}), make(chan struct{})
	say("+2", "delete it", func(ctx context.Context) {
		defer d.Running(ctx, from("+2", "delete it"), "run-1")()
		close(started)
		<-granted
		close(finished)
	})
	step(started, "the run did not start")
	busy := make(chan struct{})
	say("+1", "a long job", func(ctx context.Context) { close(busy); <-ctx.Done() })
	step(busy, "the approver's own job did not start")

	code, _ := d.prompt(t, ApprovalPrompt{ID: "ap-1", RunID: "run-1", Capability: "shell"})
	if len(d.sent) != 2 || d.sent[0].ChannelID != "+2" || !strings.Contains(d.sent[0].Text, "owner's approval") {
		t.Errorf("sent %+v, want the asker told first", d.sent)
	}
	next := make(chan struct{})
	say("+2", "and what is the time?", func(context.Context) { close(next) })
	step(next, "the asker cannot write while their run waits")
	say("+1", "yes "+code, func(ctx context.Context) { d.Reply(ctx, from("+1", "yes "+code)) })
	step(finished, "the answer waits behind the approver's own job")
}
