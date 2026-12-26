// SPDX-License-Identifier: MIT

package line

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

func TestDispatch_StrangersDoNotEvictDedupRing(t *testing.T) {
	const secret = "line-secret"
	var ran atomic.Int32
	ch := New(Config{
		Secret:    secret,
		Allowlist: channel.NewAllowlist([]string{"Uallowed"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	h := ch.Handler()
	post := func(userID, id, text string) {
		body := fmt.Sprintf(`{"events":[{"type":"message","replyToken":"rt","source":{"type":"user","userId":%q},"message":{"id":%q,"type":"text","text":%q}}]}`, userID, id, text)
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte(body))
		sig := base64.StdEncoding.EncodeToString(mac.Sum(nil))
		req := httptest.NewRequest(http.MethodPost, DefaultPath, strings.NewReader(body))
		req.Header.Set("X-Line-Signature", sig)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
	}
	post("Uallowed", "m-1", "hello")
	post("Uallowed", "m-1", "hello")
	for i := 0; i < dedupCapacity+16; i++ {
		post("Ustranger", fmt.Sprintf("spam-%d", i), "flood")
	}
	post("Uallowed", "m-1", "hello")
	if got := ran.Load(); got != 1 {
		t.Fatalf("handler ran %d times, want 1", got)
	}
}

func TestSend_BatchesMessagesPastFiveChunksWithoutTruncation(t *testing.T) {
	var mu sync.Mutex
	var delivered, requests int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Messages []struct {
				Text string `json:"text"`
			} `json:"messages"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		mu.Lock()
		requests++
		for _, m := range body.Messages {
			delivered += len(m.Text)
		}
		mu.Unlock()
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{}`))
	}))
	defer srv.Close()

	ch := New(Config{AccessToken: "tok", APIBase: srv.URL})
	long := strings.Repeat("a", 26000)
	if err := ch.Send(context.Background(), channel.Outbound{ChannelID: "U1", Text: long}); err != nil {
		t.Fatalf("Send: %v", err)
	}
	if delivered != len(long) || requests != 2 {
		t.Fatalf("delivered=%d requests=%d, want %d across 2 requests", delivered, requests, len(long))
	}
}

// The reply token takes one request; the rest of the answer goes to where the
// question was asked.
func TestDispatch_SendsAllOfALongAnswer(t *testing.T) {
	var mu sync.Mutex
	delivered := map[string]int{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			To       string `json:"to"`
			Messages []struct {
				Text string `json:"text"`
			} `json:"messages"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		mu.Lock()
		defer mu.Unlock()
		for _, m := range body.Messages {
			delivered[r.URL.Path+" "+body.To] += len(m.Text)
		}
		_, _ = w.Write([]byte(`{}`))
	}))
	defer srv.Close()
	ch := New(Config{AccessToken: "tok", APIBase: srv.URL, Allowlist: channel.NewAllowlist([]string{"U1"}),
		Handler: func(context.Context, channel.UnifiedMessage, string) (channel.Reply, error) {
			return channel.Reply{Text: strings.Repeat("a", 26000)}, nil
		}})
	ch.dispatch(context.Background(), inbound{userID: "U1", group: "G1", replyToken: "rt", id: "m1", text: "hi"})
	if delivered["/v2/bot/message/reply "] != 25000 || delivered["/v2/bot/message/push G1"] != 1000 {
		t.Fatalf("delivered = %v", delivered)
	}
}
