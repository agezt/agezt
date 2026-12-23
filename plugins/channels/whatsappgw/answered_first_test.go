// SPDX-License-Identifier: MIT

package whatsappgw

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// The platform hangs up after a few seconds: it must have its answer before the
// agent has one, and hanging up must not end the run.
func TestTheWebhookIsAnsweredBeforeTheAgentIsDone(t *testing.T) {
	think, ran := make(chan struct{}), make(chan error, 1)
	cfg := Config{Backend: BackendWAHA, Secret: doorSecret, Allowlist: channel.NewAllowlist([]string{"12345"})}
	cfg.Handler = func(ctx context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
		<-think
		ran <- ctx.Err()
		return channel.Reply{}, nil
	}
	c := New(cfg)
	ctx, stop := context.WithCancel(context.Background())
	wait := c.work.Start(ctx)
	defer func() { stop(); wait() }()
	code := make(chan int, 1)
	go func() {
		code <- doorPost(t, c, `{"event":"message","payload":{"from":"12345@c.us","body":"hi there","id":"AAA","fromMe":false}}`).Code
	}()
	select {
	case got := <-code:
		if got != 200 {
			t.Fatalf("status %d, want 200", got)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the platform has to wait for the agent")
	}
	close(think)
	select {
	case err := <-ran:
		if err != nil {
			t.Fatalf("the run ended with the request: %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the agent never ran")
	}
}

// Without a secret anyone could write in the approver's name, so nothing gets in.
func TestWithoutASecretNothingComesIn(t *testing.T) {
	c := New(Config{Backend: BackendWAHA, Allowlist: channel.NewAllowlist([]string{"12345"}),
		Handler: func(context.Context, channel.UnifiedMessage, string) (channel.Reply, error) {
			t.Error("took a message nobody vouches for")
			return channel.Reply{}, nil
		}})
	for _, header := range []string{"", doorSecret} {
		req := httptest.NewRequest(http.MethodPost, DefaultPath, strings.NewReader(`{"event":"message","payload":{"from":"12345@c.us","body":"yes 1234","id":"AAA","fromMe":false}}`))
		req.Header.Set("X-Webhook-Secret", header)
		rec := httptest.NewRecorder()
		c.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Errorf("status %d, want 403", rec.Code)
		}
	}
}
