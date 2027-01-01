// SPDX-License-Identifier: MIT

package channel

import (
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
)

// fakeRanger replays a fixed slice of events in order.
type fakeRanger struct{ events []*event.Event }

func (f *fakeRanger) Range(fn func(*event.Event) error) error {
	for _, e := range f.events {
		if err := fn(e); err != nil {
			return err
		}
	}
	return nil
}

func ev(kind event.Kind, ckind, cid, text string) *event.Event {
	p, _ := json.Marshal(map[string]any{"channel_kind": ckind, "channel_id": cid, "text": text})
	return &event.Event{Kind: kind, Payload: p}
}

// evFull builds an event with a sender and correlation, for sender-isolation tests.
func evFull(kind event.Kind, ckind, cid, sender, text, corr string) *event.Event {
	p, _ := json.Marshal(map[string]any{"channel_kind": ckind, "channel_id": cid, "sender": sender, "text": text})
	return &event.Event{Kind: kind, Payload: p, CorrelationID: corr}
}

func TestConversationHistory_BuildsTranscript(t *testing.T) {
	r := &fakeRanger{events: []*event.Event{
		ev(event.KindChannelInbound, "telegram", "42", "hi"),
		ev(event.KindChannelOutbound, "telegram", "42", "Hello! How can I help?"),
		ev(event.KindChannelInbound, "telegram", "42", "what's the capital of France?"),
	}}
	got := ConversationHistory(r, "telegram", "42", "", "", "", 10)
	if got == "" {
		t.Fatal("expected a transcript, got empty")
	}
	for _, want := range []string{"user: hi", "assistant: Hello! How can I help?", "user: what's the capital of France?"} {
		if !strings.Contains(got, want) {
			t.Errorf("transcript missing %q\n--- got ---\n%s", want, got)
		}
	}
	// Oldest first: "hi" precedes the capital question.
	if strings.Index(got, "hi") > strings.Index(got, "capital") {
		t.Error("transcript should be oldest-first")
	}
}

func TestConversationHistory_LeavesOutApprovalAnswers(t *testing.T) {
	r := &fakeRanger{events: []*event.Event{
		evFull(event.KindChannelInbound, "slack", "D9", "U1", "clean up", "c1"),
		evFull(event.KindChannelInbound, "slack", "D9", "U1", "yes 1234", "c2"),
		evFull(event.KindChannelOutbound, "slack", "D9", "", "Approved.", "c2"),
		evFull(event.KindChannelOutbound, "slack", "D9", "", "all clean", "c1"),
	}}
	got := ConversationHistory(r, "slack", "D9", "", "U1", "", 10)
	if strings.Contains(got, "1234") || strings.Contains(got, "Approved") || !strings.Contains(got, "all clean") {
		t.Error(got)
	}
}

// /new leaves the old talk aside, and no command is part of the talk.
func TestConversationHistory_StartsAtNew(t *testing.T) {
	in, out := event.KindChannelInbound, event.KindChannelOutbound
	r := &fakeRanger{events: []*event.Event{
		evFull(in, "telegram", "42", "ana", "the door is blue", "1"), evFull(out, "telegram", "42", "", "noted", "1"),
		evFull(in, "telegram", "42", "ana", "/new", "2"), evFull(out, "telegram", "42", "", "A new conversation.", "2"),
		evFull(in, "telegram", "42", "ana", "my name is Ana", "3"), evFull(out, "telegram", "42", "", "hello Ana", "3"),
		evFull(in, "telegram", "42", "ana", "/help", "4"), evFull(out, "telegram", "42", "", "some help", "4"),
		evFull(in, "telegram", "42", "ana", "who am I?", "5"),
	}}
	got := ConversationHistory(r, "telegram", "42", "", "ana", "", 10)
	for _, want := range []string{"my name is Ana", "hello Ana", "who am I?"} {
		if !strings.Contains(got, want) {
			t.Errorf("%q is missing in:\n%s", want, got)
		}
	}
	for _, not := range []string{"blue", "noted", "new conversation", "/new", "/help", "some help"} {
		if strings.Contains(got, not) {
			t.Errorf("%q is still there:\n%s", not, got)
		}
	}
}

func TestConversationHistory_NoPriorContextIsEmpty(t *testing.T) {
	// Only the just-received message exists → no prior context → "".
	r := &fakeRanger{events: []*event.Event{
		ev(event.KindChannelInbound, "slack", "C1", "first message"),
	}}
	if got := ConversationHistory(r, "slack", "C1", "", "", "", 10); got != "" {
		t.Errorf("single message should yield no transcript, got %q", got)
	}
}

func TestConversationHistory_IsolatesConversation(t *testing.T) {
	// Messages from other channels/ids must not leak into this conversation.
	r := &fakeRanger{events: []*event.Event{
		ev(event.KindChannelInbound, "discord", "D9", "mine 1"),
		ev(event.KindChannelInbound, "discord", "OTHER", "not mine"),
		ev(event.KindChannelInbound, "slack", "D9", "wrong kind, same id"),
		ev(event.KindChannelOutbound, "discord", "D9", "mine 2"),
	}}
	got := ConversationHistory(r, "discord", "D9", "", "", "", 10)
	if strings.Contains(got, "not mine") || strings.Contains(got, "wrong kind") {
		t.Errorf("transcript leaked another conversation:\n%s", got)
	}
	if !strings.Contains(got, "mine 1") || !strings.Contains(got, "mine 2") {
		t.Errorf("transcript missing this conversation's messages:\n%s", got)
	}
}

func TestConversationHistory_IsolatesBySender(t *testing.T) {
	// A shared channel D9 with two users. Alice's transcript must NOT contain
	// Bob's inbound, nor the reply to Bob (paired by correlation).
	r := &fakeRanger{events: []*event.Event{
		evFull(event.KindChannelInbound, "discord", "D9", "alice", "alice secret question", "corr-a1"),
		evFull(event.KindChannelOutbound, "discord", "D9", "", "reply to alice", "corr-a1"),
		evFull(event.KindChannelInbound, "discord", "D9", "bob", "bob secret question", "corr-b1"),
		evFull(event.KindChannelOutbound, "discord", "D9", "", "reply to bob", "corr-b1"),
		evFull(event.KindChannelInbound, "discord", "D9", "alice", "alice follow-up", "corr-a2"),
	}}
	got := ConversationHistory(r, "discord", "D9", "", "alice", "", 10)
	if strings.Contains(got, "bob secret question") || strings.Contains(got, "reply to bob") {
		t.Errorf("Alice's transcript leaked Bob's conversation:\n%s", got)
	}
	if !strings.Contains(got, "alice secret question") || !strings.Contains(got, "reply to alice") || !strings.Contains(got, "alice follow-up") {
		t.Errorf("Alice's transcript missing her own turns:\n%s", got)
	}
}

func TestConversationHistory_RespectsLimit(t *testing.T) {
	var evs []*event.Event
	for _, s := range []string{"a", "b", "c", "d", "e"} {
		evs = append(evs, ev(event.KindChannelInbound, "telegram", "1", s))
	}
	r := &fakeRanger{events: evs}
	got := ConversationHistory(r, "telegram", "1", "", "", "", 2)
	// Only the last two ("d","e") survive.
	if strings.Contains(got, "user: a") || strings.Contains(got, "user: c") {
		t.Errorf("limit not applied (should keep only last 2):\n%s", got)
	}
	if !strings.Contains(got, "user: d") || !strings.Contains(got, "user: e") {
		t.Errorf("limit dropped the wrong messages:\n%s", got)
	}
}

func TestConversationHistory_Disabled(t *testing.T) {
	r := &fakeRanger{events: []*event.Event{
		ev(event.KindChannelInbound, "telegram", "1", "a"),
		ev(event.KindChannelInbound, "telegram", "1", "b"),
	}}
	if got := ConversationHistory(r, "telegram", "1", "", "", "", 0); got != "" {
		t.Errorf("limit 0 should disable history, got %q", got)
	}
	if got := ConversationHistory(nil, "telegram", "1", "", "", "", 10); got != "" {
		t.Errorf("nil ranger should yield empty, got %q", got)
	}
}

// evThread builds an event carrying a thread_id, for thread-binding tests (M885).
func evThread(kind event.Kind, ckind, cid, threadID, text string) *event.Event {
	p, _ := json.Marshal(map[string]any{"channel_kind": ckind, "channel_id": cid, "thread_id": threadID, "text": text})
	return &event.Event{Kind: kind, Payload: p}
}

// TestConversationHistory_ThreadIsolation (M885): a Slack thread / Telegram
// topic is its OWN conversation — the fold for one thread excludes the
// channel's main stream and sibling threads, and the main stream excludes
// every thread.
func TestConversationHistory_ThreadIsolation(t *testing.T) {
	r := &fakeRanger{events: []*event.Event{
		ev(event.KindChannelInbound, "slack", "C1", "main stream question"),
		evThread(event.KindChannelInbound, "slack", "C1", "111.222", "thread A turn 1"),
		evThread(event.KindChannelOutbound, "slack", "C1", "111.222", "thread A reply"),
		evThread(event.KindChannelInbound, "slack", "C1", "333.444", "thread B turn 1"),
		evThread(event.KindChannelInbound, "slack", "C1", "111.222", "thread A turn 2"),
	}}

	got := ConversationHistory(r, "slack", "C1", "111.222", "", "", 10)
	if got == "" {
		t.Fatal("expected a transcript for thread A, got empty")
	}
	for _, want := range []string{"thread A turn 1", "thread A reply", "thread A turn 2"} {
		if !strings.Contains(got, want) {
			t.Errorf("thread A transcript missing %q\n--- got ---\n%s", want, got)
		}
	}
	for _, leak := range []string{"main stream question", "thread B turn 1"} {
		if strings.Contains(got, leak) {
			t.Errorf("thread A transcript leaked %q\n--- got ---\n%s", leak, got)
		}
	}

	// The main stream (empty threadID) must not see any thread's turns. A
	// single main-stream message means no PRIOR context → "".
	if got := ConversationHistory(r, "slack", "C1", "", "", "", 10); got != "" {
		t.Errorf("main stream folded thread turns in: %q", got)
	}
}

// forwardHistory is the plain reading of the rules: walk everything forward.
func forwardHistory(evs []*event.Event, kind, id, thread, sender string, limit int) string {
	type turn struct{ role, text string }
	var turns []turn
	mine := map[string]bool{}
	later := 0 // answers that came by themselves, for this person
	for _, e := range evs {
		var raw map[string]string
		_ = json.Unmarshal(e.Payload, &raw)
		if e.Kind == event.KindChannelAnswered && raw["channel_kind"] == kind && raw["channel_id"] == id && raw["thread_id"] == thread && raw["sender"] == sender {
			later++
		}
	}
	for _, e := range evs {
		var p struct{ ChannelKind, ChannelID, ThreadID, Sender, Text string }
		var raw map[string]string
		_ = json.Unmarshal(e.Payload, &raw)
		p.ChannelKind, p.ChannelID, p.ThreadID, p.Sender, p.Text = raw["channel_kind"], raw["channel_id"], raw["thread_id"], raw["sender"], raw["text"]
		if p.ChannelKind != kind || p.ChannelID != id || p.ThreadID != thread {
			continue
		}
		switch {
		case e.Kind == event.KindChannelInbound && (sender == "" || p.Sender == sender):
			mine[e.CorrelationID] = true
			turns = append(turns, turn{"user", p.Text})
		case e.Kind == event.KindChannelOutbound && (sender == "" || mine[e.CorrelationID]):
			turns = append(turns, turn{"assistant", p.Text})
		case e.Kind == event.KindChannelAnswered && sender != "" && p.Sender == sender:
			if later <= 3 { // the last three
				turns = append(turns, turn{"assistant", p.Text})
			}
			later--
		}
	}
	if len(turns) <= 1 {
		return ""
	}
	turns = turns[max(0, len(turns)-limit):]
	out := "[recent conversation, oldest first — reply to the latest user message]"
	for _, t := range turns {
		out += "\n" + t.role + ": " + t.text
	}
	return out
}

// Reading backwards must not change who sees what, with several people, threads
// and slow answers mixed in one channel.
func TestConversationHistory_SameAsAForwardRead(t *testing.T) {
	for seed := range uint64(300) {
		rnd := rand.New(rand.NewPCG(seed, 2))
		var evs []*event.Event
		type open struct{ corr, id, thread, sender string }
		var asked []open
		for n := range 40 {
			text := fmt.Sprintf("m%d", n)
			mk := func(kind event.Kind, o open, sender string) {
				p, _ := json.Marshal(map[string]any{"channel_kind": "slack", "channel_id": o.id, "thread_id": o.thread, "sender": sender, "text": text})
				evs = append(evs, &event.Event{Kind: kind, Payload: p, CorrelationID: o.corr})
			}
			switch {
			case len(asked) > 0 && rnd.IntN(2) == 0:
				mk(event.KindChannelOutbound, asked[rnd.IntN(len(asked))], "")
			case rnd.IntN(8) == 0:
				mk(event.KindChannelOutbound, open{id: "C1"}, "") // a notice nobody asked for
			case len(asked) > 0 && rnd.IntN(4) == 0:
				o := asked[rnd.IntN(len(asked))]
				o.corr = ""
				mk(event.KindChannelAnswered, o, o.sender)
			default:
				o := open{fmt.Sprintf("c%d", n), []string{"C1", "C1", "C2"}[rnd.IntN(3)], []string{"", "", "t"}[rnd.IntN(3)], []string{"ann", "bob"}[rnd.IntN(2)]}
				asked = append(asked, o)
				mk(event.KindChannelInbound, o, o.sender)
			}
		}
		var ranger EventRanger = &fakeRanger{evs}
		if seed%30 == 0 { // the real journal reads backwards from disk
			j, err := journal.Open(t.TempDir(), journal.Options{SegmentBytes: 3000})
			if err != nil {
				t.Fatal(err)
			}
			for _, e := range evs {
				if _, err := j.Append(event.Spec{Subject: "s", Actor: "a", Kind: e.Kind, CorrelationID: e.CorrelationID, Payload: e.Payload}); err != nil {
					t.Fatal(err)
				}
			}
			defer j.Close()
			ranger = j
		}
		for _, sender := range []string{"ann", "bob", "zed", ""} {
			for _, limit := range []int{1, 3, 10, 100} {
				got := ConversationHistory(ranger, "slack", "C1", "", sender, "", limit)
				want := forwardHistory(evs, "slack", "C1", "", sender, limit)
				if got != want {
					t.Fatalf("seed %d sender %q limit %d:\n%s\nwant\n%s", seed, sender, limit, got, want)
				}
			}
		}
	}
}

// "Do the second one", said under an answer that scheduled work had sent.
func TestConversationHistory_KnowsWhatWasSentLater(t *testing.T) {
	r := &fakeRanger{[]*event.Event{
		evFull(event.KindChannelInbound, "slack", "C1", "ann", "every morning, list my open bills", "c1"),
		evFull(event.KindChannelOutbound, "slack", "C1", "", "Will do.", "c1"),
		evFull(event.KindChannelOutbound, "slack", "C1", "", "1. rent 2. power", ""), // the sending itself
		evFull(event.KindChannelAnswered, "slack", "C1", "ann", "1. rent 2. power", ""),
		evFull(event.KindChannelInbound, "slack", "C1", "ann", "pay the second one", "c2"),
		evFull(event.KindChannelInbound, "slack", "C1", "bob", "hello", "c3"),
		evFull(event.KindChannelInbound, "slack", "C1", "bob", "anyone?", "c4"),
	}}
	if got := ConversationHistory(r, "slack", "C1", "", "ann", "", 10); strings.Count(got, "assistant: 1. rent 2. power\nuser: pay the second one") != 1 || strings.Count(got, "rent") != 1 {
		t.Errorf("history does not lead up to the reply:\n%s", got)
	}
	if got := ConversationHistory(r, "slack", "C1", "", "bob", "", 10); strings.Contains(got, "rent") {
		t.Errorf("bob was shown an answer for ann:\n%s", got)
	}
}
