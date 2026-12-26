// SPDX-License-Identifier: MIT

package onebot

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

func TestOneBot_RejectsFailedRetCodeAndProtectsDedup(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"status": "failed", "retcode": 100, "data": nil})
	}))
	defer srv.Close()

	var ran atomic.Int32
	ch := New(Config{
		APIBase:   srv.URL,
		Allowlist: channel.NewAllowlist([]string{"u1"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	if err := ch.Send(context.Background(), channel.Outbound{ChannelID: "private:123", Text: "hi"}); err == nil {
		t.Fatal("Send must fail on status=failed/retcode=100 on HTTP 200")
	}
	ctx := context.Background()
	ch.dispatch(ctx, inbound{sender: "u1", target: "private:u1", id: "M1", text: "hi"})
	ch.dispatch(ctx, inbound{sender: "u1", target: "private:u1", id: "M1", text: "hi"})
	for i := 0; i < dedupCapacity+16; i++ {
		ch.dispatch(ctx, inbound{sender: "u2", target: "private:u2", id: fmt.Sprintf("S-%d", i), text: "x"})
	}
	ch.dispatch(ctx, inbound{sender: "u1", target: "private:u1", id: "M1", text: "hi"})
	if ran.Load() != 1 {
		t.Fatalf("ran = %d, want 1", ran.Load())
	}
}

// A gateway that takes a message in to send it later must not make it go out twice.
func TestOneBot_AsyncIsNoFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"status": "async", "retcode": 1, "data": nil})
	}))
	defer srv.Close()
	if err := New(Config{APIBase: srv.URL}).Send(context.Background(), channel.Outbound{ChannelID: "private:123", Text: "hi"}); err != nil {
		t.Fatalf("Send: %v", err)
	}
}
