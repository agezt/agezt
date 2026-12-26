// SPDX-License-Identifier: MIT

package zalo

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

func TestZalo_RejectsAPIErrorAndProtectsDedup(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"error": -213, "message": "user inactive"})
	}))
	defer srv.Close()

	var ran atomic.Int32
	ch := New(Config{
		APIBase:   srv.URL,
		Allowlist: channel.NewAllowlist([]string{"U1"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	if err := ch.Send(context.Background(), channel.Outbound{ChannelID: "U1", Text: "hi"}); err == nil {
		t.Fatal("Send must fail on non-zero error code on HTTP 200")
	}
	ctx := context.Background()
	ch.dispatch(ctx, inbound{sender: "U1", id: "Z1", text: "hi"})
	ch.dispatch(ctx, inbound{sender: "U1", id: "Z1", text: "hi"})
	for i := 0; i < dedupCapacity+16; i++ {
		ch.dispatch(ctx, inbound{sender: "U2", id: fmt.Sprintf("S-%d", i), text: "x"})
	}
	ch.dispatch(ctx, inbound{sender: "U1", id: "Z1", text: "hi"})
	if ran.Load() != 1 {
		t.Fatalf("ran = %d, want 1", ran.Load())
	}
}
