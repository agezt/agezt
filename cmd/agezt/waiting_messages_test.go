// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/modules/runs/resume"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/plugins/providers/mock"
)

type line struct{ Text string }

type said struct {
	text string
	err  error
}

// room is a chat account served by handler. Its answers arrive in said.
type room struct {
	d    *channel.Dispatcher
	job  func(line) channel.Job
	said chan said
	stop func()
}

func openRoom(t *testing.T, dir string, gate channel.Gate, handler channel.InboundHandler) *room {
	r := &room{d: &channel.Dispatcher{}, said: make(chan said, 9)}
	r.job = func(m line) channel.Job {
		corr := "chan-" + strings.ReplaceAll(m.Text, " ", "-")
		return channel.Job{Channel: "telegram", Key: "42", Known: true, Message: m, Run: func(ctx context.Context) {
			rep, err := handler(channel.WithInstance(ctx, "telegram"), channel.UnifiedMessage{ChannelKind: "telegram", ChannelID: "42", Sender: "o", Text: m.Text}, corr)
			r.said <- said{rep.Text, err}
		}}
	}
	ctx, cancel := context.WithCancel(t.Context())
	wait := channel.StartWork(channel.Watch(channel.WithWaiting(ctx, waitingDir(dir), gate), "telegram", nil), r.d, r.job)
	r.stop = func() { cancel(); wait() }
	return r
}

func (r *room) next(t *testing.T) said {
	t.Helper()
	select {
	case s := <-r.said:
		return s
	case <-time.After(10 * time.Second):
		t.Fatal("no answer")
		return said{}
	}
}

func (r *room) silent(t *testing.T) {
	t.Helper()
	select {
	case s := <-r.said:
		t.Fatalf("answered already: %+v", s)
	case <-time.After(150 * time.Millisecond):
	}
}

func keptMessages(dir string) []string {
	f, _ := filepath.Glob(filepath.Join(waitingDir(dir), "*", "*.json"))
	return f
}

// The whole way: one message is being worked on and one waits when AGEZT stops. The next
// start answers the second after the first.
func TestAWaitingMessageSurvivesARestart(t *testing.T) {
	dir := t.TempDir()
	prov := &resumeBlockingProvider{started: make(chan llm.CompletionRequest, 1)}
	first, err := kernelruntime.Open(withRoster(t, kernelruntime.Config{BaseDir: dir, Provider: prov, ResumeEnabled: true}))
	if err != nil {
		t.Fatal(err)
	}
	before := newTurns(first.LifecycleService().Suspending)
	close(before.resumed)
	r := openRoom(t, dir, before.gate, before.leftOver(before.untilStopped(makeChannelHandler(first))))
	r.d.Do(t.Context(), r.job(line{"bake a cake"}))
	<-prov.started
	r.d.Do(t.Context(), r.job(line{"a blue one"}))
	if n := len(keptMessages(dir)); n != 1 {
		t.Fatalf("%d messages are kept; the first has a ticket", n)
	}
	// As the daemon does it: the runs end before the channels do.
	first.Suspend("test")
	first.LifecycleService().HaltForShutdown()
	if s := r.next(t); s.err == nil {
		t.Fatalf("the first was answered: %+v", s)
	}
	r.silent(t) // the second does not start now, and is not told "halted"
	r.stop()
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	if n := len(keptMessages(dir)); n != 1 {
		t.Fatalf("%d messages are kept after the stop", n)
	}

	second, err := kernelruntime.Open(withRoster(t, kernelruntime.Config{BaseDir: dir, Provider: mock.New(mock.FinalText("red"), mock.FinalText("blue")), ResumeEnabled: true}))
	if err != nil {
		t.Fatal(err)
	}
	defer second.Close()
	cut := findInterruptedRuns(second)
	reply, _, _ := newReply(t)
	out := chanSender{sent: make(chan channel.Outbound, 2)}
	reply.live["telegram"] = out
	after := newTurns(second.LifecycleService().Suspending)
	cut.reply, cut.turns = reply, after
	r = openRoom(t, dir, after.gate, after.leftOver(after.untilStopped(makeChannelHandler(second))))
	r.silent(t) // the interrupted run has not been taken up yet
	buildResumer(t.Context(), second, cut)
	close(after.resumed)
	if s := r.next(t); s.err != nil || s.text != "blue" {
		t.Errorf("answer to the message that waited: %+v", s)
	}
	select {
	case o := <-out.sent:
		if o.Text != "red" {
			t.Errorf("answer to the interrupted one: %q", o.Text)
		}
	default:
		t.Error("the message that waited went first")
	}
	r.stop()
	if n := len(keptMessages(dir)); n != 0 {
		t.Errorf("%d messages are still kept", n)
	}
}

func TestWhatWaitedIsNotAlwaysActedOn(t *testing.T) {
	dir := t.TempDir()
	home := filepath.Join(waitingDir(dir), "telegram")
	if err := os.MkdirAll(home, 0o700); err != nil {
		t.Fatal(err)
	}
	put := func(name, text string, age time.Duration) {
		raw := `{"at":"` + time.Now().Add(-age).Format(time.RFC3339) + `","message":{"Text":"` + text + `"}}`
		if err := os.WriteFile(filepath.Join(home, name), []byte(raw), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	put("1.json", "open the door", 25*time.Hour)
	put("2.json", "/stop", time.Minute)
	put("3.json", "yes 1234", time.Minute)
	put("4.json", "close it", 23*time.Hour)
	turns := newTurns(func() bool { return false })
	close(turns.resumed)
	var ran []string
	r := openRoom(t, dir, turns.gate, turns.leftOver(func(_ context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
		ran = append(ran, m.Text)
		return channel.Reply{Text: "done"}, nil
	}))
	if s := r.next(t); !strings.Contains(s.text, "more than a day ago") || !strings.Contains(s.text, "open the door") {
		t.Errorf("the old one: %+v", s)
	}
	for range 2 {
		if s := r.next(t); s != (said{}) {
			t.Errorf("a command from before the stop: %+v", s)
		}
	}
	if s := r.next(t); s.text != "done" || len(ran) != 1 || ran[0] != "close it" {
		t.Errorf("the recent one: %+v, ran %q", s, ran)
	}
	r.stop()
}

func TestTheGateOpensForEachConversation(t *testing.T) {
	var stopping atomic.Bool
	turns := newTurns(stopping.Load)
	endAnn := turns.begin("r1", toolapi.Conversation{Channel: "slack", ChatID: "room", Sender: "Ann B"})
	defer turns.begin("r2", toolapi.Conversation{Channel: "slack", Account: "slack#b", ChatID: "room"})()
	defer endAnn() // twice does no harm
	open := func(account, key string, left bool) bool {
		ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
		defer cancel()
		return turns.gate(ctx, account, key, left) == nil
	}
	if open("slack", "bob", true) || !open("slack", "bob", false) {
		t.Error("what waited goes on only after the interrupted runs do")
	}
	close(turns.resumed)
	for _, key := range []string{"room", "room Ann B", "room bob", "Ann B", "target Ann B"} {
		if open("slack", key, true) || !open("slack", key, false) || !open("slack#c", key, true) {
			t.Errorf("gate for %q", key)
		}
	}
	for _, key := range []string{"bob", "rooms", "room2 bob", "B"} {
		if !open("slack", key, true) {
			t.Errorf("%q waits for somebody else", key)
		}
	}
	turns.letGo("r1") // it asks for an approval
	if !open("slack", "room Ann B", true) || open("slack#b", "room", true) {
		t.Error("the gate after the first run let go")
	}
	stopping.Store(true)
	if open("slack", "bob", false) {
		t.Error("a message started while AGEZT stops")
	}
}

// An update that is given up lets the messages go on.
func TestAStopThatIsGivenUp(t *testing.T) {
	var stopping atomic.Bool
	stopping.Store(true)
	turns := newTurns(stopping.Load)
	r := openRoom(t, t.TempDir(), nil, turns.untilStopped(func(context.Context, channel.UnifiedMessage, string) (channel.Reply, error) {
		if stopping.Load() {
			return channel.Reply{}, kernelruntime.ErrHalted
		}
		return channel.Reply{Text: "done"}, nil
	}))
	r.d.Do(t.Context(), r.job(line{"hello"}))
	r.silent(t)
	stopping.Store(false)
	if s := r.next(t); s.text != "done" {
		t.Errorf("%+v", s)
	}
	r.stop()
}

func TestOnStartIsCalledWithAndWithoutATicket(t *testing.T) {
	for _, enabled := range []bool{true, false} {
		k, err := kernelruntime.Open(withRoster(t, kernelruntime.Config{BaseDir: t.TempDir(), Provider: mock.New(mock.FinalText("x")), ResumeEnabled: enabled}))
		if err != nil {
			t.Fatal(err)
		}
		calls := 0
		ctx := resume.WithOnStart(t.Context(), func() {
			calls++
			if s := k.ResumeStore(); s != nil {
				if _, ok, _ := s.Get("r"); ok != enabled {
					t.Errorf("ticket = %v", ok)
				}
			}
		})
		if _, err := k.RunnerService().RunWith(ctx, "r", "hi"); err != nil || calls != 1 {
			t.Errorf("resume %v: %d calls, err %v", enabled, calls, err)
		}
		_ = k.Close()
	}
}
