// SPDX-License-Identifier: MIT

package whatsappgw

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

func TestDispatch_StrangersDoNotEvictDedupRing(t *testing.T) {
	const secret = "wa-secret"
	var ran atomic.Int32
	ch := New(Config{
		Secret:    secret,
		Allowlist: channel.NewAllowlist([]string{"15550001111"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	h := ch.Handler()
	post := func(from, id, text string) {
		body := fmt.Sprintf(`{"event":"message","payload":{"from":%q,"body":%q,"id":%q,"fromMe":false}}`, from+"@c.us", text, id)
		req := httptest.NewRequest(http.MethodPost, DefaultPath, strings.NewReader(body))
		req.Header.Set("X-Webhook-Secret", secret)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
	}
	post("15550001111", "msg-1", "hello")
	post("15550001111", "msg-1", "hello")
	for i := 0; i < dedupCapacity+16; i++ {
		post("19999999999", fmt.Sprintf("spam-%d", i), "flood")
	}
	post("15550001111", "msg-1", "hello")
	if got := ran.Load(); got != 1 {
		t.Fatalf("handler ran %d times, want 1", got)
	}
}
