// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func forget(t *testing.T, key string) {
	t.Cleanup(func() { mu.Lock(); delete(links, key); mu.Unlock() })
}

func TestTroubleComesAndGoes(t *testing.T) {
	const key = "zztrouble#a"
	forget(t, key)
	start := time.Now()
	at := func(s int) time.Time { return start.Add(time.Duration(s) * time.Second) }
	refused := errors.New("login refused")
	for _, step := range []struct {
		second int
		err    error
		shown  bool // to whoever looks
		told   bool // journaled
	}{
		{0, refused, true, false}, // never got in: shown at once
		{30, refused, true, false},
		{61, refused, true, true},
		{120, refused, true, false}, // once is enough
		{130, nil, false, false},
		{140, refused, false, false}, // a drop may be over in a moment
		{190, refused, false, false},
		{201, refused, true, true},
		{210, nil, false, false},
	} {
		_, told := noteAttempt(key, step.err, at(step.second))
		tr, shown := troubleAt(key, at(step.second))
		if told != step.told || shown != step.shown {
			t.Errorf("second %d: told %v shown %v, want %v %v", step.second, told, shown, step.told, step.shown)
		}
		if shown && tr.Reason != "login refused" {
			t.Errorf("reason %q", tr.Reason)
		}
	}
	if _, ok := TroubleOf("zznever"); ok {
		t.Error("an account that reported nothing has trouble")
	}
}

func TestShutdownIsNoTrouble(t *testing.T) {
	const key = "zzshutdown"
	forget(t, key)
	ctx, cancel := context.WithCancel(context.Background())
	watched := Watch(ctx, key, func(string, string) { t.Error("told") })
	cancel()
	ReportAttempt(watched, errors.New("canceled"))
	ReportAttempt(context.Background(), errors.New("nobody watches"))
	if _, ok := TroubleOf(key); ok {
		t.Error("the end of the daemon counts as trouble")
	}
}

func TestReasonHoldsNoAddress(t *testing.T) {
	_, err := http.Get("http://127.0.0.1:1/botSECRET/getUpdates?x=SECRET")
	if got := plainReason(err); strings.Contains(got, "SECRET") || !strings.HasPrefix(got, "127.0.0.1:1: ") {
		t.Errorf("reason %q", got)
	}
	if got := plainReason(errors.New("status 401")); got != "the service refused the password or token (status 401)" {
		t.Errorf("reason %q", got)
	}
	if got := plainReason(errors.New("a\r\n\x1b[31mb" + strings.Repeat("x", 500))); strings.ContainsAny(got, "\r\n\x1b") || len(got) > 310 {
		t.Errorf("reason %q", got)
	}
}

func TestLostAnswers(t *testing.T) {
	const key = "zzanswers"
	forget(t, key)
	old := deliverPauses
	deliverPauses = []time.Duration{time.Millisecond, time.Millisecond}
	t.Cleanup(func() { deliverPauses = old })
	var told []string
	ctx := Watch(context.Background(), key, func(problem, corr string) { told = append(told, corr+" "+problem) })
	unreachable := &url.Error{Op: "Post", URL: "http://x.example/botSECRET", Err: &net.OpError{Op: "dial", Err: errors.New("refused")}}
	for _, tc := range []struct {
		errs  []error // of each try
		lost  bool
		tries int
	}{
		{[]error{nil}, false, 1},
		{[]error{unreachable, fmt.Errorf("irc: %w", ErrNotConnected), nil}, false, 3},
		{[]error{unreachable, unreachable, unreachable}, true, 3},
		{[]error{&net.OpError{Op: "read", Err: errors.New("reset")}}, true, 1}, // it may have arrived
		{[]error{errors.New("status 500 from https://x.example/hook?key=SECRET")}, true, 1},
		{[]error{nil}, false, 1},
	} {
		told = nil
		tries := 0
		Deliver(ctx, "run1", func() error { tries++; return tc.errs[tries-1] })
		tr, bad := TroubleOf(key)
		if tries != tc.tries || bad != tc.lost || tr.Unsent != tc.lost || (len(told) == 1) != tc.lost {
			t.Errorf("%v: %d tries, trouble %+v, told %q", tc.errs, tries, tr, told)
		}
		if got := strings.Join(told, ""); strings.Contains(got, "SECRET") || tc.lost && !strings.HasPrefix(got, "run1 a message was not delivered: ") {
			t.Errorf("told %q", got)
		}
	}
	told = nil
	for port := range 3 {
		ReportAnswer(key, "", fmt.Errorf("read 127.0.0.1:%d: reset", port))
	}
	if len(told) != 1 {
		t.Errorf("an alert that cannot be sent is told %d times", len(told))
	}
	if _, bad := troubleAt(key, time.Now().Add(25*time.Hour)); bad {
		t.Error("counts for ever")
	}
}

func TestANoticeIsSentAgain(t *testing.T) {
	old := noticePauses
	noticePauses = []time.Duration{time.Millisecond, time.Millisecond}
	t.Cleanup(func() { noticePauses = old })
	unreachable := &net.OpError{Op: "dial", Err: errors.New("no route")}
	for name, tc := range map[string]struct {
		errs  []error
		now   bool // refused at once
		lost  bool
		tries int32
	}{
		"arrives":           {[]error{nil}, false, false, 1},
		"arrives later":     {[]error{unreachable, unreachable, nil}, false, false, 3},
		"never arrives":     {[]error{unreachable, unreachable, unreachable}, false, true, 3},
		"is refused":        {[]error{errors.New("status 400")}, true, true, 1},
		"is refused later":  {[]error{unreachable, errors.New("status 400")}, false, true, 2},
		"panics when alone": {[]error{unreachable, nil, nil}, false, true, 2},
	} {
		key := "zznotice#" + name
		forget(t, key)
		var tries, told atomic.Int32
		ctx := Watch(context.Background(), key, func(string, string) { told.Add(1) })
		err := DeliverNotice(ctx, key, func() error {
			n := tries.Add(1)
			if name == "panics when alone" && n == 2 {
				panic("bug")
			}
			return tc.errs[n-1]
		})
		if (err != nil) != tc.now {
			t.Errorf("%s: %v", name, err)
		}
		waiting := func() int { mu.RLock(); defer mu.RUnlock(); return links[key].waiting }
		for end := time.Now().Add(5 * time.Second); waiting() > 0 && time.Now().Before(end); {
			time.Sleep(time.Millisecond)
		}
		if _, lost := TroubleOf(key); lost != tc.lost || (told.Load() == 1) != tc.lost || tries.Load() != tc.tries {
			t.Errorf("%s: lost %v, told %d, %d tries", name, lost, told.Load(), tries.Load())
		}
	}

	// A long outage does not pile them up, and the end of the daemon ends the waiting.
	noticePauses = []time.Duration{time.Hour}
	const key = "zznotice#many"
	forget(t, key)
	ctx, cancel := context.WithCancel(context.Background())
	refused := 0
	for range maxWaiting + 3 {
		if DeliverNotice(ctx, key, func() error { return unreachable }) != nil {
			refused++
		}
	}
	if tr, shown := TroubleOf(key); !shown || !strings.Contains(tr.Reason, "no route") {
		t.Errorf("the outage is hidden while they wait: %+v", tr)
	}
	if refused != 3 {
		t.Errorf("%d not taken, want 3", refused)
	}
	cancel()
	for end := time.Now().Add(5 * time.Second); ; time.Sleep(time.Millisecond) {
		mu.RLock()
		n := links[key].waiting
		mu.RUnlock()
		if n == 0 {
			break
		}
		if time.Now().After(end) {
			t.Fatalf("%d still wait", n)
		}
	}
}
