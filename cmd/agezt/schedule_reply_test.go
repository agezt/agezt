// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/plugins/builtinchannels"
)

type sentProbe struct {
	channel.Channel
	sent []channel.Outbound
}

func (p *sentProbe) Send(_ context.Context, o channel.Outbound) error {
	p.sent = append(p.sent, o)
	return nil
}

var ownerChat = toolapi.Conversation{Channel: "telegram", ChatID: "42", Thread: "7"}

func newReply(t *testing.T) (scheduleReply, *sentProbe, *bytes.Buffer) {
	t.Helper()
	builtinchannels.RegisterAll()
	t.Setenv("AGEZT_TELEGRAM_CHAT_ID", "41, 42")
	p, warn := &sentProbe{}, &bytes.Buffer{}
	return scheduleReply{stderr: warn, targets: func(kind string) []channel.Channel {
		if kind != "telegram" {
			return nil
		}
		return []channel.Channel{p}
	}}, p, warn
}

func TestScheduledAnswerGoesToItsChatOnly(t *testing.T) {
	r, p, warn := newReply(t)
	r.send(context.Background(), ownerChat, scheduledAnswer(" rain at noon \n"))
	if len(p.sent) != 1 || p.sent[0].ChannelID != "42" || p.sent[0].ThreadID != "7" || p.sent[0].Text != "rain at noon" {
		t.Fatalf("sent = %+v", p.sent)
	}
	for _, quiet := range []string{"", "NOTHING TO REPORT", "Nothing to report.", " **NOTHING TO REPORT** "} {
		r.send(context.Background(), ownerChat, scheduledAnswer(quiet))
	}
	if len(p.sent) != 1 {
		t.Fatalf("a quiet run wrote anyway: %+v", p.sent[1:])
	}
	if scheduledAnswer("Nothing to report on A, but B is down") == "" {
		t.Error("a real answer was taken for silence")
	}
	// A chat that lost access gets nothing more, and the log says so.
	t.Setenv("AGEZT_TELEGRAM_CHAT_ID", "41")
	r.send(context.Background(), ownerChat, "secret plans")
	if len(p.sent) != 1 || !strings.Contains(warn.String(), "no longer allowed") {
		t.Fatalf("sent %d, warned %q", len(p.sent), warn.String())
	}
	t.Setenv("AGEZT_TELEGRAM_CHAT_ID#work", "42")
	r.send(context.Background(), ownerChat, "second bot")
	if len(p.sent) != 2 {
		t.Error("a chat allowed on another account of the channel was refused")
	}
}

func TestScheduleFailureIsToldOnceAndSoIsRecovery(t *testing.T) {
	r, p, _ := newReply(t)
	store, err := cadence.OpenStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	e, err := store.Add("check the shop", time.Hour, "", "agent", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	var result error
	run := r.reportFailures(store, func(context.Context, string, string, string) error { return result })
	fire := func(res error) { result = res; _ = run(context.Background(), e.ID, e.Intent, "") }

	fire(errors.New("boom")) // no chat yet: nobody to tell
	if len(p.sent) != 0 {
		t.Fatal("wrote without a chat")
	}
	if _, err := store.SetReplyTo(e.ID, ownerChat); err != nil {
		t.Fatal(err)
	}
	for _, res := range []error{nil, errors.New("boom"), errors.New("boom"), errors.New("boom"), nil, nil} {
		fire(res)
	}
	if len(p.sent) != 2 || !strings.Contains(p.sent[0].Text, "boom") || !strings.Contains(p.sent[0].Text, "check the shop") || !strings.Contains(p.sent[1].Text, "works again") {
		t.Fatalf("sent = %+v", p.sent)
	}

	// A stop is not a failure: the run goes on after the restart.
	stopping, stop := context.WithCancel(context.Background())
	stop()
	result = context.Canceled
	_ = run(stopping, e.ID, e.Intent, "")
	if len(p.sent) != 2 {
		t.Fatalf("a stop was reported as a failure: %q", p.sent[2].Text)
	}

	// The chat survives a restart.
	got, ok := store.Get(e.ID)
	if !ok || got.ReplyTo == nil || *got.ReplyTo != ownerChat || !answersChat(got) {
		t.Fatalf("entry = %+v", got)
	}
	got.Mode = cadence.ModeContinuous
	if answersChat(got) {
		t.Error("a loop that never stops would never stop writing")
	}
}
