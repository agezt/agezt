// SPDX-License-Identifier: MIT

package matrix

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// TestSync_EmptyNextBatchPreservesCursorAndPrimeRejectsEmpty verifies F7:
// an empty next_batch from prime() is rejected, and an empty next_batch from
// /sync does not wipe c.since back to "".
func TestSync_EmptyNextBatchPreservesCursorAndPrimeRejectsEmpty(t *testing.T) {
	// Prime rejects empty next_batch.
	primeSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"next_batch":""}`))
	}))
	defer primeSrv.Close()
	pc := New(Config{Homeserver: primeSrv.URL, Token: "tok", HTTPClient: primeSrv.Client()})
	if err := pc.prime(context.Background()); err == nil {
		t.Fatal("prime with empty next_batch succeeded, want error")
	}

	// Main /sync loop preserves previous cursor when next_batch is empty.
	var step atomic.Int32
	var mu sync.Mutex
	var sinces []string
	done := make(chan struct{})
	var once sync.Once
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/_matrix/client/v3/account/whoami":
			_, _ = w.Write([]byte(`{"user_id":"@bot:test"}`))
		case "/_matrix/client/v3/sync":
			if r.URL.Query().Get("timeout") == "0" {
				_, _ = w.Write([]byte(`{"next_batch":"s-1"}`))
				return
			}
			n := step.Add(1)
			mu.Lock()
			sinces = append(sinces, r.URL.Query().Get("since"))
			mu.Unlock()
			switch n {
			case 1:
				_ = json.NewEncoder(w).Encode(map[string]any{"next_batch": ""})
			case 2:
				_ = json.NewEncoder(w).Encode(map[string]any{"next_batch": "s-2"})
				once.Do(func() { close(done) })
			default:
				<-r.Context().Done()
			}
		}
	}))
	defer srv.Close()

	c := New(Config{
		Homeserver: srv.URL, Token: "tok", HTTPClient: srv.Client(),
		Allowlist: channel.NewAllowlist([]string{"!r:test"}), PollTimeoutSecs: 1,
	})
	ctx, cancel := context.WithCancel(context.Background())
	stopped := make(chan struct{})
	go func() { defer close(stopped); _ = c.Start(ctx) }()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		cancel()
		<-stopped
		t.Fatal("timed out waiting for sync")
	}
	cancel()
	<-stopped

	mu.Lock()
	defer mu.Unlock()
	if len(sinces) < 2 || sinces[0] != "s-1" || sinces[1] != "s-1" {
		t.Fatalf("sinces = %v, want [s-1 s-1 ...]", sinces)
	}
}

// TestFetchMXC_RejectsTraversalAndNonMXCScheme verifies F8: fetchMXC requires
// the mxc:// prefix and rejects "." / ".." / extra "/" segments.
func TestFetchMXC_RejectsTraversalAndNonMXCScheme(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("secret"))
	}))
	defer srv.Close()

	c := New(Config{Homeserver: srv.URL, Token: "tok", HTTPClient: srv.Client()})
	for _, bad := range []string{
		"mxc://../config",
		"mxc://home.test/..",
		"mxc://./config",
		"mxc://home.test/.",
		"mxc://home.test/a/b",
		"https://evil.test/x",
	} {
		if got := c.fetchMXC(context.Background(), bad, ""); got != "" {
			t.Errorf("fetchMXC(%q) = %q, want empty", bad, got)
		}
	}
	if n := hits.Load(); n != 0 {
		t.Fatalf("rejected mxc URIs issued %d HTTP requests, want 0", n)
	}
}

// TestRateLimit_LargeRetryAfterFailsFastAndTinyWaitBounded verifies F9:
// Retry-After >= 86400 fails fast without falling through, and tiny
// retry_after_ms retries are capped.
func TestRateLimit_LargeRetryAfterFailsFastAndTinyWaitBounded(t *testing.T) {
	if got := limitWait("86400", []byte(`{"retry_after_ms":1}`)); got != 24*time.Hour {
		t.Fatalf("limitWait(86400) = %v, want 24h", got)
	}
	if got := limitWait("", []byte(`{"retry_after_ms":86400000}`)); got != 24*time.Hour {
		t.Fatalf("limitWait(86400000ms) = %v, want 24h", got)
	}

	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = w.Write([]byte(`{"retry_after_ms":1}`))
	}))
	defer srv.Close()

	c := New(Config{
		Homeserver: srv.URL, Token: "tok", HTTPClient: srv.Client(),
		Allowlist: channel.NewAllowlist([]string{"!r:test"}),
	})
	if err := c.Send(context.Background(), channel.Outbound{ChannelID: "!r:test", Text: "hi"}); err == nil {
		t.Fatal("expected 429 error")
	}
	if n := hits.Load(); n > 11 {
		t.Fatalf("1ms 429 retry storm sent %d requests, want <= 11", n)
	}
}
