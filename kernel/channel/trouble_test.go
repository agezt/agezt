// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"errors"
	"net/http"
	"strings"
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
	watched := WatchAttempts(ctx, key, func(string) { t.Error("told") })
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
