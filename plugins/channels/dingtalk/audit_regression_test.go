// SPDX-License-Identifier: MIT

package dingtalk

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

func TestDispatch_StrangersDoNotEvictDedup(t *testing.T) {
	var ran atomic.Int32
	ch := New(Config{
		Allowlist: channel.NewAllowlist([]string{"allowed"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	ctx := context.Background()
	ch.dispatch(ctx, inbound{sender: "allowed", id: "m1", text: "hi"})
	ch.dispatch(ctx, inbound{sender: "allowed", id: "m1", text: "hi"})
	for i := 0; i < dedupCapacity+16; i++ {
		ch.dispatch(ctx, inbound{sender: "stranger", id: fmt.Sprintf("s-%d", i), text: "x"})
	}
	ch.dispatch(ctx, inbound{sender: "allowed", id: "m1", text: "hi"})
	if ran.Load() != 1 {
		t.Fatalf("ran = %d, want 1", ran.Load())
	}
}

func TestSend_RejectsNonZeroErrCodeOn200(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"errcode": 310000, "errmsg": "sign not match"})
	}))
	defer srv.Close()

	ch := New(Config{WebhookURL: srv.URL})
	if err := ch.Send(context.Background(), channel.Outbound{ChannelID: "u1", Text: "hi"}); err == nil {
		t.Fatal("Send must fail on non-zero errcode on HTTP 200")
	}
}
