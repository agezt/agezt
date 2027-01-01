// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// desk is one account, which can be started more than once.
type desk struct {
	t    *testing.T
	dir  string
	mu   sync.Mutex // for did: an urgent message runs beside the others
	told []string
	did  []string
	gate Gate
	work func(ctx context.Context, text string)
	d    *Dispatcher
	stop func()
}

type note struct{ Who, Text string }

func (a *desk) job(n note) Job {
	return Job{Channel: "x", Key: n.Who, Known: n.Who != "stranger", Text: n.Text, Message: n, Run: func(ctx context.Context) {
		a.mu.Lock()
		a.did = append(a.did, n.Text)
		a.mu.Unlock()
		if a.work != nil {
			a.work(ctx, n.Text)
		}
	}}
}

func (a *desk) start() {
	ctx, cancel := context.WithCancel(WithWaiting(a.t.Context(), a.dir, a.gate))
	ctx = Watch(ctx, "x#"+a.t.Name(), func(problem, _ string) { a.told = append(a.told, problem) })
	a.d, a.did = &Dispatcher{}, nil
	wait := StartWork(ctx, a.d, a.job)
	a.stop = func() { cancel(); wait() }
}

func (a *desk) files(kind string) []string {
	f, _ := filepath.Glob(filepath.Join(a.dir, "*", "*"+kind))
	return f
}

func hang(ctx context.Context, text string) {
	if text == "long" {
		<-ctx.Done()
	}
}

func TestWaiting_MessagesOutliveAStop(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := &desk{t: t, dir: t.TempDir(), work: func(ctx context.Context, text string) { HandedOver(ctx); hang(ctx, text) }}
		a.start()
		var want []string
		a.d.Do(t.Context(), a.job(note{"ann", "long"}))
		for i := range chatQueueLen {
			want = append(want, fmt.Sprint(i))
			a.d.Do(t.Context(), a.job(note{"ann", fmt.Sprint(i)}))
		}
		a.d.Do(t.Context(), a.job(note{"stranger", "long"}))
		a.d.Do(t.Context(), a.job(note{"stranger", "let me in"}))
		if a.d.Do(t.Context(), a.job(note{"ann", "one too many"})) {
			t.Error("there was room for one more")
		}
		// One more can wait for room, and the channel cannot read it again.
		go a.d.Wait(t.Context(), a.job(note{"ann", "patient"}))
		synctest.Wait()
		a.stop()
		// Read from the service just before the stop: nobody delivers it again. What a
		// platform pushes, it does.
		gone, cancel := context.WithCancel(t.Context())
		cancel()
		a.d.Wait(gone, a.job(note{"ann", "late"}))
		if a.d.Do(gone, a.job(note{"ann", "pushed"})) {
			t.Error("taken while it stops")
		}
		if n := len(a.files(".json")); n != chatQueueLen+2 {
			t.Errorf("%d messages are kept", n)
		}

		a.start()
		a.d.Wait(t.Context(), a.job(note{"ann", "new"})) // as soon as there is room
		synctest.Wait()
		if want = append(want, "patient", "late", "new"); !slices.Equal(a.did, want) {
			t.Errorf("done after the start: %q", a.did)
		}
		a.stop()
		if left := a.files(""); len(left) != 0 || len(a.told) != 0 {
			t.Errorf("left: %v, told: %q", left, a.told)
		}
	})
}

// Between its turn and its run a message is prepared: a picture is fetched, a voice
// message written down.
func TestWaiting_AMessageIsKeptUntilItsRunStarts(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := &desk{t: t, dir: t.TempDir(), work: hang}
		a.start()
		a.d.Do(t.Context(), a.job(note{"ann", "long"}))
		// Ordinary stops are not the fault of the message, however many.
		for range 2 * maxTries {
			synctest.Wait()
			a.stop()
			if len(a.files(".json")) != 1 || len(a.did) != 1 {
				t.Fatalf("did %q, files %v", a.did, a.files(""))
			}
			a.start()
		}
		synctest.Wait()
		// When AGEZT goes down, the file stays as it is now.
		file := a.files(".json")[0]
		down, err := os.ReadFile(file)
		if err != nil || !strings.Contains(string(down), `"tries":1`) {
			t.Fatalf("%s, %v", down, err)
		}
		a.stop()
		if err := os.WriteFile(file, []byte(strings.Replace(string(down), `"tries":1`, fmt.Sprintf(`"tries":%d`, maxTries), 1)), 0o600); err != nil {
			t.Fatal(err)
		}
		a.start()
		synctest.Wait()
		a.stop()
		if len(a.did) != 0 || len(a.files(".json")) != 0 || len(a.files(".damaged")) != 1 || len(a.told) != 1 {
			t.Errorf("did %q, files %v, told %q", a.did, a.files(""), a.told)
		}
	})
}

func TestWaiting_WhatIsNotKept(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := &desk{t: t, dir: t.TempDir()}
		a.work = func(ctx context.Context, text string) {
			if StillKept(ctx) != (text == "hello" || text == "boom") {
				t.Errorf("%q: kept = %v", text, StillKept(ctx))
			}
			if _, left := LeftSince(ctx); left {
				t.Errorf("%q is new", text)
			}
			if text == "boom" {
				panic("boom")
			}
		}
		a.start()
		for _, text := range []string{"hello", "boom", "/stop", "yes 1234"} {
			a.d.Do(t.Context(), a.job(note{"ann", text}))
		}
		a.d.Do(t.Context(), a.job(note{"stranger", "hi"}))
		synctest.Wait()
		if len(a.did) != 5 || len(a.files("")) != 0 {
			t.Errorf("did %q, files %v", a.did, a.files(""))
		}
		a.stop()
	})
}

func TestWaiting_ADamagedFileIsSetAside(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := &desk{t: t, dir: t.TempDir()}
		at := time.Now().Add(-time.Hour)
		a.work = func(ctx context.Context, _ string) {
			if since, left := LeftSince(ctx); !left || !since.Equal(at) {
				t.Errorf("left since %v, %v", since, left)
			}
		}
		a.start()
		a.stop()
		room := (&Waiting{dir: filepath.Join(a.dir, "x%23"+strings.ReplaceAll(t.Name(), "/", "%2F"))}).dir
		if err := os.MkdirAll(filepath.Join(room, "0.json"), 0o700); err != nil { // a folder is not looked at
			t.Fatal(err)
		}
		good := `{"at":"` + at.Format(time.RFC3339Nano) + `","message":{"Who":"ann","Text":"fine"}}`
		for name, text := range map[string]string{"1.json": "{", "2.json": "{}", "3.json": `{"message":7}`, "3a.json": good, "3a.json.done": "", "4.json": good, "5.tmp": "x"} {
			if err := os.WriteFile(filepath.Join(room, name), []byte(text), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		a.start()
		synctest.Wait()
		a.stop()
		if !slices.Equal(a.did, []string{"fine"}) || len(a.files(".damaged")) != 3 || len(a.told) != 3 {
			t.Errorf("did %q, files %v, told %q", a.did, a.files(""), a.told)
		}

		SweepWaiting(a.dir, time.Hour)
		if len(a.files(".damaged")) != 3 {
			t.Error("the sweep took new files")
		}
		SweepWaiting(a.dir, -1000000*time.Hour) // the files carry the real time
		if len(a.files(".damaged")) != 0 {
			t.Error("the sweep left old files")
		}
	})
}

func TestWaiting_AMessageThatCannotBeKeptIsWorkedOn(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		blocked := filepath.Join(t.TempDir(), "file")
		if err := os.WriteFile(blocked, nil, 0o600); err != nil {
			t.Fatal(err)
		}
		a := &desk{t: t, dir: blocked}
		a.start()
		a.told = nil
		a.d.Do(t.Context(), a.job(note{"ann", "hello"}))
		synctest.Wait()
		a.stop()
		if len(a.did) != 1 || len(a.told) != 1 {
			t.Errorf("did %q, told %q", a.did, a.told)
		}
	})
}

// An update ends AGEZT without ending ctx. What stands still meanwhile is not to blame.
func TestWaiting_APauseIsNoTry(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := &desk{t: t, dir: t.TempDir(), work: hang}
		a.start()
		a.d.Do(t.Context(), a.job(note{"ann", "long"}))
		synctest.Wait()
		a.stop()
		var tries []string
		look := func() {
			raw, _ := os.ReadFile(a.files(".json")[0])
			tries = append(tries, fmt.Sprint(strings.Contains(string(raw), `"tries":1`)))
		}
		a.work = func(ctx context.Context, text string) {
			look()
			goOn := Pause(ctx)
			look()
			goOn()
			look()
			HandedOver(ctx)
			Pause(ctx)()
		}
		a.start()
		synctest.Wait()
		a.stop()
		if !slices.Equal(tries, []string{"true", "false", "true"}) || len(a.files("")) != 0 {
			t.Errorf("counted as a try: %v, files %v", tries, a.files(""))
		}
		Pause(t.Context())()
	})
}

// The gate comes first: what waits at it has left no trace, and does so again.
func TestWaiting_NothingIsBegunBeforeTheGateOpens(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := &desk{t: t, dir: t.TempDir()}
		var asked []string
		a.gate = func(ctx context.Context, account, key string, left bool) error {
			asked = append(asked, fmt.Sprint(strings.HasPrefix(account, "x#"), key, left))
			<-ctx.Done()
			return ctx.Err()
		}
		a.start()
		a.d.Do(t.Context(), a.job(note{"ann", "hello"}))
		synctest.Wait()
		a.stop()
		if len(a.did) != 0 || len(a.files(".json")) != 1 {
			t.Errorf("did %q, files %v", a.did, a.files(""))
		}
		a.start()
		synctest.Wait()
		a.stop()
		if !slices.Equal(asked, []string{"true ann false", "true ann true"}) && !slices.Equal(asked, []string{"trueannfalse", "trueanntrue"}) {
			t.Errorf("asked %q", asked)
		}
	})
}

// A message that is cut off is worked on again, so there is nothing to say about it yet.
func TestWaiting_NoAnswerToWhatIsStillKept(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := &desk{t: t, dir: t.TempDir()}
		sent, begun := 0, []bool{}
		a.work = func(ctx context.Context, text string) {
			begun = append(begun, Begun(ctx))
			Begin(ctx)
			if text == "handed over" {
				HandedOver(ctx)
			}
			<-ctx.Done()
			Deliver(ctx, "c", func() error { sent++; return nil })
		}
		a.start()
		a.d.Do(t.Context(), a.job(note{"ann", "kept"}))
		synctest.Wait()
		a.stop()
		if sent != 0 {
			t.Error("it was answered")
		}
		a.start()
		synctest.Wait()
		a.stop()
		if !slices.Equal(begun, []bool{false, true}) {
			t.Errorf("begun = %v", begun)
		}
		a.dir = t.TempDir()
		a.start()
		a.d.Do(t.Context(), a.job(note{"ann", "handed over"}))
		synctest.Wait()
		a.stop()
		if sent != 1 {
			t.Error("an answer that was ready is lost")
		}
	})
}
