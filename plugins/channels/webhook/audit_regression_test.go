// SPDX-License-Identifier: MIT

package webhook

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

func auditSign(secret string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func TestWebhook_RejectsMinInt64TimestampOverflow(t *testing.T) {
	const secret = "wh-secret"
	fixed := time.UnixMilli(1_700_000_000_000)
	ch := New(Config{
		Secret:    secret,
		Allowlist: channel.NewAllowlist([]string{"C1"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			return channel.Reply{Text: "ok"}, nil
		},
	})
	ch.now = func() time.Time { return fixed }

	overflowTS := fixed.UnixMilli() + math.MinInt64
	body := []byte(fmt.Sprintf(`{"channel_id":"C1","sender":"U1","text":"hi","id":"m1","ts_ms":%d}`, overflowTS))
	req := httptest.NewRequest(http.MethodPost, DefaultPath, strings.NewReader(string(body)))
	req.Header.Set("X-Agezt-Signature", auditSign(secret, body))
	rec := httptest.NewRecorder()
	ch.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}
}

func TestWebhook_StrangersDoNotEvictDedup(t *testing.T) {
	const secret = "wh-secret"
	fixed := time.UnixMilli(1_700_000_000_000)
	var ran atomic.Int32
	ch := New(Config{
		Secret:    secret,
		Allowlist: channel.NewAllowlist([]string{"C-allowed"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{Text: "ok"}, nil
		},
	})
	ch.now = func() time.Time { return fixed }

	post := func(cid, id string) {
		body := []byte(fmt.Sprintf(`{"channel_id":%q,"sender":"U1","text":"hi","id":%q,"ts_ms":%d}`, cid, id, fixed.UnixMilli()))
		req := httptest.NewRequest(http.MethodPost, DefaultPath, strings.NewReader(string(body)))
		req.Header.Set("X-Agezt-Signature", auditSign(secret, body))
		rec := httptest.NewRecorder()
		ch.Handler().ServeHTTP(rec, req)
	}
	post("C-allowed", "m-1")
	post("C-allowed", "m-1")
	for i := 0; i < 2*dedupCapacity+10; i++ {
		post("C-stranger", fmt.Sprintf("spam-%d", i))
	}
	post("C-allowed", "m-1")
	if got := ran.Load(); got != 1 {
		t.Fatalf("handler ran %d times, want 1", got)
	}
}
