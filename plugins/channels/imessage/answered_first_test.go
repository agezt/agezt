// SPDX-License-Identifier: MIT

package imessage

import (
	"context"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// The platform hangs up after a few seconds: it must have its answer before the
// agent has one, and hanging up must not end the run.
func TestTheWebhookIsAnsweredBeforeTheAgentIsDone(t *testing.T) {
	think, ran := make(chan struct{}), make(chan error, 1)
	cfg := Config{Secret: doorSecret, Allowlist: channel.NewAllowlist([]string{"+15551234"})}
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
		code <- doorPost(t, c, `{"type":"new-message","data":{"guid":"MSG1","text":"hi","handle":{"address":"+15551234"},"chats":[{"guid":"iMessage;-;+15551234"}]}}`).Code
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
