// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/modules/runs/resume"
	"github.com/agezt/agezt/kernel/modules/work/workboard"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/plugins/providers/mock"
)

func TestFinishedRunPaysWhatItsCallerOwed(t *testing.T) {
	chat := &resume.Ticket{Intent: "q", AnswerTo: &ownerChat}
	sched := &resume.Ticket{Intent: "check the shop" + scheduledChatNote, AnswerTo: &ownerChat, WakeScheduleID: "s1"}
	quietSched := &resume.Ticket{Intent: "digest", WakeScheduleID: "s2"}
	order := &resume.Ticket{Intent: "watch", WakeStandingID: "o1"}
	task := &resume.Ticket{Intent: "menu", WakeSource: "workboard", WakeTriggerSubject: "workboard.t1"}
	live := context.Background()
	stopping, stop := context.WithCancel(live)
	stop()

	for _, c := range []struct {
		name   string
		ctx    context.Context
		t      *resume.Ticket
		answer string
		err    error
		want   string // what the chat, the notifier or the brief received
	}{
		{"chat answer", live, chat, " 42 ", nil, "42"},
		{"chat failure", live, chat, "", errors.New("boom"), "sorry — that failed: boom"},
		{"scheduled answer", live, sched, "it is open", nil, "it is open"},
		{"scheduled, nothing to say", live, sched, "NOTHING TO REPORT", nil, ""},
		{"scheduled failure names the task", live, sched, "", errors.New("boom"), "check the shop\n\nboom"},
		{"schedule without a chat", live, quietSched, "news", nil, "notify s2 news"},
		{"standing order", live, order, "seen", nil, "brief o1 seen"},
		{"a failed order has no brief", live, order, "", errors.New("boom"), ""},
		{"board task", live, task, "done", nil, "settle t1 menu done <nil>"},
		{"board task that failed", live, task, "", errors.New("boom"), "settle t1 menu  boom"},
		{"board task cut off again", stopping, task, "", context.Canceled, ""},
		{"cut off again: still owed", stopping, chat, "", context.Canceled, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			reply, p, _ := newReply(t)
			var got []string
			cut := &interruptedRuns{
				reply:       reply,
				onScheduled: func(_ context.Context, id, a string) { got = append(got, "notify "+id+" "+a) },
				settleTask: func(_, id, intent, a string, err error) {
					got = append(got, fmt.Sprintf("settle %s %s %s %v", id, intent, a, err))
				},
				brief: func(_ context.Context, id, a string) { got = append(got, "brief "+id+" "+a) },
			}
			cut.finished(c.ctx, c.t, c.answer, c.err)
			for _, o := range p.sent {
				got = append(got, o.Text)
			}
			all := strings.Join(got, "|")
			if (c.want == "") != (all == "") || !strings.HasSuffix(all, c.want) || len(got) > 1 {
				t.Fatalf("delivered %q, want %q", all, c.want)
			}
			if strings.Contains(all, "NOTHING TO REPORT") {
				t.Errorf("the note for the model reached the chat: %q", all)
			}
		})
	}
}

// A one-shot whose run a restart cut off must run once in total: the engine
// waits for the resumed run, and drops the entry when that run ends.
func TestResumedOneShotIsNotFiredAgain(t *testing.T) {
	for _, c := range []struct {
		name  string
		end   func(*interruptedRuns, *resume.Ticket)
		fires int
	}{
		{"finished", func(r *interruptedRuns, t *resume.Ticket) { r.finished(context.Background(), t, "done", nil) }, 0},
		{"gave up", func(r *interruptedRuns, t *resume.Ticket) { r.dropped(context.Background(), t, true) }, 0},
		{"cannot be resumed", func(r *interruptedRuns, t *resume.Ticket) { r.dropped(context.Background(), t, false) }, 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			store, err := cadence.OpenStore(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			now := time.Now()
			e, err := store.AddOnce("send the mail", now.Add(-time.Second), "", cadence.SourceOperator, now.Add(-time.Minute))
			if err != nil {
				t.Fatal(err)
			}
			fired := make(chan struct{}, 9)
			eng := cadence.NewEngine(store, func(context.Context, string, string, string) error {
				fired <- struct{}{}
				return nil
			}, 5*time.Millisecond, nil)
			ticket := &resume.Ticket{Corr: "r", Intent: "send the mail", WakeScheduleID: e.ID}
			cut := &interruptedRuns{tickets: []*resume.Ticket{ticket}}
			cut.hold(eng)
			ctx, cancel := context.WithCancel(context.Background())
			defer func() { cancel(); eng.Wait() }()
			eng.Start(ctx)
			time.Sleep(60 * time.Millisecond)
			if len(fired) != 0 {
				t.Fatal("fired beside the run that is being resumed")
			}
			c.end(cut, ticket)
			time.Sleep(100 * time.Millisecond)
			if len(fired) != c.fires || store.Count() != 0 {
				t.Fatalf("fired %d times, want %d; %d entries left", len(fired), c.fires, store.Count())
			}
		})
	}
}

type chanSender struct {
	channel.Channel
	sent chan channel.Outbound
}

func (c chanSender) Send(_ context.Context, o channel.Outbound) error { c.sent <- o; return nil }

// The whole way: a chat message is being answered, the daemon goes down, the
// next one answers it. A message that arrives while that one boots is left alone.
func TestChatAnswerSurvivesARestart(t *testing.T) {
	reply, _, _ := newReply(t)
	dir := t.TempDir()
	prov := &resumeBlockingProvider{started: make(chan llm.CompletionRequest, 1)}
	open := func(p kernelruntime.Config) *kernelruntime.Kernel {
		k, err := kernelruntime.Open(withRoster(t, p))
		if err != nil {
			t.Fatal(err)
		}
		return k
	}
	first := open(kernelruntime.Config{BaseDir: dir, Provider: prov, ResumeEnabled: true})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := makeChannelHandler(first)(channel.WithInstance(ctx, "telegram"), channel.UnifiedMessage{ChannelKind: "telegram", ChannelID: "42", ThreadID: "7", Sender: "o", Text: "how is it going?"}, "chan-1")
		done <- err
	}()
	<-prov.started
	first.Suspend("test")
	cancel()
	<-done
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}

	second := open(kernelruntime.Config{BaseDir: dir, Provider: mock.New(mock.FinalText("fine")), ResumeEnabled: true})
	defer second.Close()
	cut := findInterruptedRuns(second)
	if err := second.ResumeStore().Put(&resume.Ticket{Corr: "chan-2", Intent: "new", Kind: resume.KindRun, Resumable: true}); err != nil {
		t.Fatal(err)
	}
	out := chanSender{sent: make(chan channel.Outbound, 2)}
	reply.live["telegram"] = out
	cut.reply = reply
	if got := buildResumer(context.Background(), second, cut); got != "1 run(s) resumed" {
		t.Fatalf("resumer: %s", got)
	}
	select {
	case o := <-out.sent:
		if o.ChannelID != "42" || o.ThreadID != "7" || o.Text != "fine" {
			t.Fatalf("answer = %+v", o)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the answer never reached the chat")
	}
	if _, ok, _ := second.ResumeStore().Get("chan-2"); !ok {
		t.Error("a run of this boot was taken for unfinished work")
	}
}

// A task that an agent was given, whose run nothing goes on with, must not stay "running".
// What people and agents outside took is theirs.
func TestLostBoardTasksAreFound(t *testing.T) {
	board, err := workboard.OpenStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	add := func(title, run string, dispatched bool) string {
		task, _, err := board.Create(workboard.CreateSpec{Title: title}, now)
		if err == nil && run != "" {
			_, err = board.Claim(task.ID, "cook", run, now)
		}
		if err == nil && dispatched {
			_, err = board.Link(task.ID, "run", run, now)
		}
		if err != nil {
			t.Fatal(err)
		}
		return task.ID
	}
	lost := add("lost", "run-1", true)
	add("goes on", "run-2", true)
	add("taken by hand", "run-3", false)
	add("free", "", false)
	got := lostTasks(board, []*resume.Ticket{{Corr: "run-2"}})
	if len(got) != 1 || got[0] != (lostTask{corr: "run-1", id: lost}) {
		t.Errorf("%+v", got)
	}
}

func TestAnOrderThatGoesOnIsNotStartedBesideItself(t *testing.T) {
	first, second := &resume.Ticket{Corr: "a", WakeStandingID: "order"}, &resume.Ticket{Corr: "c", WakeStandingID: "order"}
	c := &interruptedRuns{tickets: []*resume.Ticket{first, {Corr: "b"}, second}}
	held := c.holdOrders()
	if !held("order") || held("other") {
		t.Error("not the order that goes on is held")
	}
	c.dropped(context.Background(), first, false)
	if !held("order") {
		t.Error("its other run still goes on")
	}
	c.finished(context.Background(), second, "done", nil)
	if held("order") {
		t.Error("it is held for ever")
	}
}
