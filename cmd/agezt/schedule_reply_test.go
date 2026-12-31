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
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/plugins/builtinchannels"
	"github.com/agezt/agezt/plugins/channels/push"
)

type sentProbe struct {
	channel.Channel
	sent []channel.Outbound
	fail int // this many sends fail first
}

func (p *sentProbe) Send(_ context.Context, o channel.Outbound) error {
	if p.fail > 0 {
		p.fail--
		return errors.New("network down")
	}
	p.sent = append(p.sent, o)
	return nil
}

// pushProbe is a channel in the shape of push.Channel.
type pushProbe struct{ channel.Channel }

func (pushProbe) FixedTarget() bool { return (*push.Channel)(nil).FixedTarget() }

var ownerChat = toolapi.Conversation{Channel: "telegram", ChatID: "42", Thread: "7"}

func newReply(t *testing.T) (scheduleReply, *sentProbe, *bytes.Buffer) {
	t.Helper()
	builtinchannels.RegisterAll()
	t.Setenv("AGEZT_TELEGRAM_CHAT_ID", "41, 42")
	p, warn := &sentProbe{}, &bytes.Buffer{}
	return scheduleReply{stderr: warn, live: map[string]channel.Channel{"telegram": p}}, p, warn
}

// An answer nobody is waiting for must survive a short network failure, and is
// remembered as said only if it was.
func TestALaterAnswerIsSentAgainAndRemembered(t *testing.T) {
	defer func(old []time.Duration) { sendRetries = old }(sendRetries)
	sendRetries = []time.Duration{time.Millisecond, time.Millisecond}
	r, p, warn := newReply(t)
	var said []event.Spec
	r.remember = rememberAnswer(func(s event.Spec) (*event.Event, error) { said = append(said, s); return nil, nil })
	ann := ownerChat
	ann.Sender = "ann"

	p.fail = 2
	r.send(context.Background(), ann, "rain at noon")
	if len(p.sent) != 1 || warn.Len() != 0 || len(said) != 1 {
		t.Fatalf("sent %d, remembered %d, warned %q", len(p.sent), len(said), warn)
	}
	if got := said[0].Payload.(map[string]any); got["sender"] != "ann" || got["text"] != "rain at noon" || got["channel_id"] != "42" || got["thread_id"] != "7" {
		t.Errorf("remembered %v", got)
	}

	p.fail = 3
	r.send(context.Background(), ann, "lost")
	if len(p.sent) != 1 || len(said) != 1 || !strings.Contains(warn.String(), "network down") {
		t.Errorf("sent %d, remembered %d, warned %q; want the loss reported", len(p.sent), len(said), warn)
	}

	// A stop does not wait for the retries.
	sendRetries = []time.Duration{time.Hour}
	p.fail = 1
	stopped, stop := context.WithCancel(context.Background())
	stop()
	r.send(stopped, ann, "stopping")
	if len(p.sent) != 1 {
		t.Error("sent after the stop")
	}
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
}

// An answer goes out on the account its question came in on, under that
// account's own allowlist.
func TestAnswerStaysOnItsAccount(t *testing.T) {
	r, main, warn := newReply(t)
	work := &sentProbe{}
	r.live["telegram#work"] = work
	r.live["dingtalk"] = main
	at := func(account, text string) {
		to := ownerChat
		to.Account = account
		r.send(context.Background(), to, text)
	}

	at("telegram#work", "not allowed there")
	t.Setenv("AGEZT_TELEGRAM_CHAT_ID#work", "42")
	at("telegram#work", "for work")
	at("telegram", "for main")
	at("telegram#gone", "account removed")
	at("", "which one?")
	if len(work.sent) != 1 || work.sent[0].Text != "for work" || len(main.sent) != 1 || main.sent[0].Text != "for main" {
		t.Fatalf("work got %+v, main got %+v", work.sent, main.sent)
	}
	// DingTalk's Send posts to the group's robot, whoever asked.
	t.Setenv("AGEZT_DINGTALK_USERS", "42")
	r.send(context.Background(), toolapi.Conversation{Channel: "dingtalk", Account: "dingtalk", ChatID: "42"}, "private")
	// So does WeCom once its inbound settings are gone and it runs as a push.
	t.Setenv("AGEZT_WECOM_USERS", "42")
	r.live["wecom"] = pushProbe{main}
	r.send(context.Background(), toolapi.Conversation{Channel: "wecom", Account: "wecom", ChatID: "42"}, "private")
	if len(main.sent) != 1 {
		t.Error("a private answer went to a group")
	}
	if n := strings.Count(warn.String(), "WARNING"); n != 5 {
		t.Errorf("%d warnings, want 5: %s", n, warn)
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
	refused := errors.New("everything is stopped")
	run := r.reportFailures(store, func(err error) bool { return errors.Is(err, refused) }, func(context.Context, string, string, string) error { return result })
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

	if fire(refused); len(p.sent) != 2 {
		t.Fatalf("work that still comes was reported as a failure: %q", p.sent[2].Text)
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
