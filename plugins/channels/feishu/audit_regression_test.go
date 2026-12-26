// SPDX-License-Identifier: MIT

package feishu

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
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
	ch.dispatch(ctx, inbound{sender: "allowed", chatID: "oc_1", id: "m1", text: "hi"})
	ch.dispatch(ctx, inbound{sender: "allowed", chatID: "oc_1", id: "m1", text: "hi"})
	for i := 0; i < dedupCapacity+16; i++ {
		ch.dispatch(ctx, inbound{sender: "stranger", chatID: "oc_2", id: fmt.Sprintf("s-%d", i), text: "x"})
	}
	ch.dispatch(ctx, inbound{sender: "allowed", chatID: "oc_1", id: "m1", text: "hi"})
	if ran.Load() != 1 {
		t.Fatalf("ran = %d, want 1", ran.Load())
	}
}

func TestSendAndToken_RejectNonZeroCodeOn200(t *testing.T) {
	var tokenCode atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/tenant_access_token/internal") {
			_ = json.NewEncoder(w).Encode(map[string]any{"code": tokenCode.Load(), "tenant_access_token": "tok", "expire": 7200})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"code": 99991663, "msg": "invalid token"})
	}))
	defer srv.Close()

	tokenCode.Store(10003)
	ch1 := New(Config{AppID: "a", AppSecret: "s", APIBase: srv.URL})
	if _, err := ch1.tenantToken(context.Background()); err == nil {
		t.Fatal("tenantToken must fail on non-zero code")
	}
	tokenCode.Store(0)
	ch2 := New(Config{AppID: "a", AppSecret: "s", APIBase: srv.URL})
	if err := ch2.Send(context.Background(), channel.Outbound{ChannelID: "oc_1", Text: "hi"}); err == nil {
		t.Fatal("Send must fail on non-zero code on HTTP 200")
	}
}
