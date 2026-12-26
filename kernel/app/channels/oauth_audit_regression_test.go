// SPDX-License-Identifier: MIT

package channels

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type gatedOAuthHTTP struct {
	calls   atomic.Int32
	entered chan struct{}
	release chan struct{}
}

func (g *gatedOAuthHTTP) Do(*http.Request) (*http.Response, error) {
	n := g.calls.Add(1)
	if g.entered != nil && n == 1 {
		close(g.entered)
		<-g.release
	}
	return &http.Response{
		StatusCode: 200,
		Body:       io.NopCloser(strings.NewReader(fmt.Sprintf(`{"ok":true,"access_token":"token-%d"}`, n))),
		Header:     http.Header{},
	}, nil
}

type memAccountStore struct {
	mu   sync.Mutex
	data map[string]string
}

func (v *memAccountStore) Load() error { return nil }
func (v *memAccountStore) Set(k, val string) {
	v.mu.Lock()
	if v.data == nil {
		v.data = map[string]string{}
	}
	v.data[k] = val
	v.mu.Unlock()
}
func (v *memAccountStore) Remove(string) bool { return true }
func (v *memAccountStore) Save() error        { return nil }

// TestOAuthCallback_SingleUseAndConcurrentRace verifies F6: OAuth state tokens
// cannot be replayed after completion or raced by concurrent Callback calls.
func TestOAuthCallback_SingleUseAndConcurrentRace(t *testing.T) {
	h := &gatedOAuthHTTP{entered: make(chan struct{}), release: make(chan struct{})}
	v := &memAccountStore{}
	svc := NewOAuth(NewOAuthMemory(
		func(time.Duration) OAuthHTTPClient { return h },
		func() AccountStore { return v },
	))

	started, err := svc.Start(context.Background(), OAuthStartInput{
		Kind:         "slack",
		Label:        "work",
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "https://example.test/cb",
	})
	if err != nil {
		t.Fatal(err)
	}

	err1Ch := make(chan error, 1)
	go func() {
		_, err := svc.Callback(context.Background(), OAuthCallbackInput{Code: "code-1", State: started.State})
		err1Ch <- err
	}()
	<-h.entered

	// Concurrent callback with the same state must be rejected atomically.
	if _, err := svc.Callback(context.Background(), OAuthCallbackInput{Code: "code-2", State: started.State}); err == nil {
		t.Fatal("concurrent Callback with same state succeeded, want error")
	}

	close(h.release)
	if err := <-err1Ch; err != nil {
		t.Fatalf("first Callback failed: %v", err)
	}

	// Post-completion replay must also be rejected without clobbering token or status.
	if _, err := svc.Callback(context.Background(), OAuthCallbackInput{Code: "code-3", State: started.State}); err == nil {
		t.Fatal("replayed Callback after done succeeded, want error")
	}
	status, err := svc.Status(context.Background(), OAuthStatusInput{State: started.State})
	if err != nil || status.Status != "done" {
		t.Fatalf("Status = (%+v, %v), want done", status, err)
	}
	if h.calls.Load() != 1 {
		t.Fatalf("Exchange calls = %d, want 1", h.calls.Load())
	}
	v.mu.Lock()
	gotToken := v.data["AGEZT_SLACK_TOKEN#work"]
	v.mu.Unlock()
	if gotToken != "token-1" {
		t.Fatalf("vault token = %q, want token-1", gotToken)
	}
}
