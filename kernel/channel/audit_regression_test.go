// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"unicode/utf16"

	"github.com/agezt/agezt/kernel/event"
)

// TestPlainReason_RedactsUserinfoSlashlessQueryAndWebsocket verifies F4:
// plainReason strips credentials in URL userinfo, slashless query strings,
// and ws:// / wss:// URLs.
func TestPlainReason_RedactsUserinfoSlashlessQueryAndWebsocket(t *testing.T) {
	cases := []struct {
		name     string
		err      error
		wantHost string
	}{
		{"userinfo", errors.New(`Post "https://bot:SECRET@api.example.com/send": EOF`), "https://api.example.com"},
		{"slashless-query", errors.New(`Get "https://api.example.com?token=SECRET": EOF`), "https://api.example.com"},
		{"wss-query", errors.New(`dial wss://gateway.example.com/v1?token=SECRET: 401`), "wss://gateway.example.com"},
		{"ws-userinfo", errors.New(`dial ws://u:SECRET@[::1]:9000?k=SECRET: refused`), "ws://[::1]:9000"},
		{"malformed", errors.New(`Get "https://user:SECRET@bad%zz/path": fail`), "https://<redacted>"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := plainReason(tc.err)
			if strings.Contains(got, "SECRET") {
				t.Fatalf("plainReason leaked SECRET: %q", got)
			}
			if !strings.Contains(got, tc.wantHost) {
				t.Fatalf("plainReason = %q, want substring %q", got, tc.wantHost)
			}
		})
	}
}

// TestReplyApprovals_AtomicClaimPreventsConcurrentCorruptClose verifies F5:
// concurrent or back-to-back replies from a second approver cannot claim an
// already-answering/answered prompt or corrupt CloseApproval notifications.
func TestReplyApprovals_AtomicClaimPreventsConcurrentCorruptClose(t *testing.T) {
	codeRe := regexp.MustCompile(`\b(\d{4})\b`)

	var mu sync.Mutex
	var sent []Outbound
	a := NewReplyApprovals("slack", true, []string{"+1", "+2"}, func(_ context.Context, out Outbound) error {
		mu.Lock()
		sent = append(sent, out)
		mu.Unlock()
		return nil
	})

	entered := make(chan struct{})
	release := make(chan struct{})
	var calls atomic.Int32
	a.BindApprovals(func(_ context.Context, _ ApprovalAnswer) error {
		if calls.Add(1) == 1 {
			close(entered)
			<-release
		}
		return nil
	})

	if err := a.PromptApproval(context.Background(), ApprovalPrompt{ID: "ap-race-1", Tool: "rm"}); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	code := codeRe.FindString(sent[0].Text)
	sent = nil
	mu.Unlock()

	done1 := make(chan string, 1)
	go func() {
		rep, _ := a.Reply(context.Background(), UnifiedMessage{Sender: "+1", Text: "yes " + code})
		done1 <- rep
	}()
	<-entered

	// Concurrent second approver while +1 is in flight must be rejected.
	rep2, taken2 := a.Reply(context.Background(), UnifiedMessage{Sender: "+2", Text: "no " + code})
	if !taken2 || rep2 == ApprovalDenied {
		t.Fatalf("concurrent +2 reply = (%q, %v), want rejection", rep2, taken2)
	}

	close(release)
	if got := <-done1; got != ApprovalGranted {
		t.Fatalf("+1 reply = %q, want %q", got, ApprovalGranted)
	}

	// Back-to-back second approver after +1 succeeded and before CloseApproval must also be rejected.
	rep3, taken3 := a.Reply(context.Background(), UnifiedMessage{Sender: "+2", Text: "no " + code})
	if !taken3 || rep3 == ApprovalDenied {
		t.Fatalf("post-answer +2 reply = (%q, %v), want rejection", rep3, taken3)
	}

	a.CloseApproval(context.Background(), "ap-race-1", "Approved")

	if got := calls.Load(); got != 1 {
		t.Fatalf("answer calls = %d, want 1", got)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(sent) != 1 || sent[0].ChannelID != "+2" {
		t.Fatalf("CloseApproval notified %+v, want only +2", sent)
	}
}

type auditCountingRanger struct {
	events  []*event.Event
	visited int
}

func (r *auditCountingRanger) Range(fn func(*event.Event) error) error {
	for _, e := range r.events {
		if err := fn(e); err != nil {
			return err
		}
	}
	return nil
}

func (r *auditCountingRanger) RangeBack(_ string, _ int64, fn func(*event.Event) bool) error {
	for i := len(r.events) - 1; i >= 0; i-- {
		r.visited++
		if !fn(r.events[i]) {
			break
		}
	}
	return nil
}

// TestConversationHistory_SettlesMediaOnlyInbound verifies F25: empty-text
// inbound events settle pending outbound correlations before skipping.
func TestConversationHistory_SettlesMediaOnlyInbound(t *testing.T) {
	mk := func(seq int64, kind event.Kind, corr string, pl map[string]any) *event.Event {
		raw, _ := json.Marshal(pl)
		return &event.Event{Seq: seq, Kind: kind, CorrelationID: corr, Payload: raw}
	}
	var events []*event.Event
	for i := 0; i < 40; i++ {
		c := "old-" + string(rune('a'+i%26))
		events = append(events,
			mk(int64(i*2+1), event.KindChannelInbound, c, map[string]any{"channel_kind": "telegram", "channel_id": "42", "sender": "alice", "text": "hi"}),
			mk(int64(i*2+2), event.KindChannelOutbound, c, map[string]any{"channel_kind": "telegram", "channel_id": "42", "text": "ok"}),
		)
	}
	events = append(events,
		mk(101, event.KindChannelInbound, "c-photo", map[string]any{"channel_kind": "telegram", "channel_id": "42", "sender": "alice", "text": ""}),
		mk(102, event.KindChannelOutbound, "c-photo", map[string]any{"channel_kind": "telegram", "channel_id": "42", "text": "Receipt total is $42."}),
		mk(103, event.KindChannelInbound, "c-next", map[string]any{"channel_kind": "telegram", "channel_id": "42", "sender": "alice", "text": "Log that expense"}),
	)
	r := &auditCountingRanger{events: events}
	out := ConversationHistory(r, "telegram", "42", "", "alice", "", 4)
	if !strings.Contains(out, "assistant: Receipt total is $42.") {
		t.Fatalf("missing reply to media-only inbound: %q", out)
	}
	if r.visited >= len(events) {
		t.Fatalf("unbounded scan visited all %d events", r.visited)
	}
}

// TestSplitText_UTF16LimitWithCarryIntoSurrogatePair verifies F26: carrying
// limit-1 units into a 2-unit UTF-16 rune never exceeds limit.
func TestSplitText_UTF16LimitWithCarryIntoSurrogatePair(t *testing.T) {
	in := " " + strings.Repeat("a", 4095) + "😀"
	pieces := SplitText(in, 4096)
	if strings.Join(pieces, "") != in {
		t.Fatal("rejoin mismatch")
	}
	for i, p := range pieces {
		u := 0
		for _, r := range p {
			if l := utf16.RuneLen(r); l > 0 {
				u += l
			} else {
				u++
			}
		}
		if u > 4096 {
			t.Fatalf("piece %d has %d UTF-16 units > 4096", i, u)
		}
	}
}
