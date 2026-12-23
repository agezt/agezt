// SPDX-License-Identifier: MIT

package line

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// Through the real webhook: the approver's "yes" arrives while a run of their
// own is waiting for it.
func TestAnApprovalComesInWhileTheRunWaits(t *testing.T) {
	prompts := make(chan string, 4)
	code := regexp.MustCompile(`yes (\d{4})`)
	api := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if m := code.FindSubmatch(b); m != nil {
			prompts <- string(m[1])
		}
	}))
	defer api.Close()
	granted, finished := make(chan struct{}), make(chan struct{})
	var desk *channel.ReplyApprovals
	c := New(Config{Secret: doorSecret, AccessToken: "tok", APIBase: api.URL, Allowlist: channel.NewAllowlist([]string{"U1"}),
		Handler: func(ctx context.Context, m channel.UnifiedMessage, corr string) (channel.Reply, error) {
			if reply, taken := desk.Reply(ctx, m); taken {
				return channel.Reply{Text: reply}, nil
			}
			defer desk.Running(ctx, m, corr)()
			_ = desk.PromptApproval(ctx, channel.ApprovalPrompt{ID: "ap-1", Capability: "shell", RunID: corr})
			<-granted
			close(finished)
			return channel.Reply{}, nil
		}})
	desk = channel.NewReplyApprovals("line", true, []string{"U1"}, c.Send)
	desk.BindApprovals(func(_ context.Context, a channel.ApprovalAnswer) error {
		if a.Grant && a.By == "line:U1" {
			close(granted)
		}
		return nil
	})
	ctx, stop := context.WithCancel(context.Background())
	wait := c.work.Start(ctx)
	defer func() { stop(); wait() }()

	say := func(id, text string) {
		body := `{"events":[{"type":"message","source":{"userId":"U1"},"message":{"type":"text","id":"` + id + `","text":"` + text + `"}}]}`
		if rec := doorPost(t, c, body); rec.Code != http.StatusOK {
			t.Fatalf("status %d", rec.Code)
		}
	}
	say("1", "delete it")
	select {
	case code := <-prompts:
		say("2", "Yes "+code)
	case <-time.After(10 * time.Second):
		t.Fatal("no request was sent")
	}
	select {
	case <-finished:
	case <-time.After(10 * time.Second):
		t.Fatal("the answer did not get through")
	}
}
