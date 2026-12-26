// SPDX-License-Identifier: MIT

package discord

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

type auditRTFunc func(*http.Request) (*http.Response, error)

func (f auditRTFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFetchAttachmentDataURL_BlocksDisallowedRedirect(t *testing.T) {
	var secretHit atomic.Bool
	secretSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		secretHit.Store(true)
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte("SECRET"))
	}))
	defer secretSrv.Close()

	var cdnHit atomic.Bool
	cdnSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cdnHit.Store(true)
		http.Redirect(w, r, secretSrv.URL+"/internal", http.StatusFound)
	}))
	defer cdnSrv.Close()

	rt := auditRTFunc(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host == "cdn.discordapp.com" {
			clone := req.Clone(req.Context())
			u := *req.URL
			u.Scheme = "http"
			u.Host = strings.TrimPrefix(cdnSrv.URL, "http://")
			clone.URL = &u
			return http.DefaultTransport.RoundTrip(clone)
		}
		return http.DefaultTransport.RoundTrip(req)
	})

	ch := New(Config{HTTPClient: &http.Client{Transport: rt}})
	_, err := ch.fetchAttachmentDataURL(context.Background(), discordAttachment{
		URL:         "https://cdn.discordapp.com/attachments/1/2/a.png",
		ContentType: "image/png",
	})
	if err == nil {
		t.Fatal("expected redirect to non-CDN host to be rejected")
	}
	if !cdnHit.Load() || secretHit.Load() {
		t.Fatalf("cdnHit=%v secretHit=%v, want cdnHit=true secretHit=false", cdnHit.Load(), secretHit.Load())
	}
}

func TestVerify_RejectsMinInt64OverflowTimestamp(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("GenerateKey: %v", err)
	}
	now := time.Unix(1_700_000_000, 0)
	ch := New(Config{PublicKey: hex.EncodeToString(pub)})
	ch.now = func() time.Time { return now }

	body := []byte(`{"type":1}`)
	overflowTS := strconv.FormatInt(now.Unix()-math.MinInt64, 10)
	sig := hex.EncodeToString(ed25519.Sign(priv, append([]byte(overflowTS), body...)))
	if ch.verify(overflowTS, sig, body) {
		t.Fatal("overflow timestamp must be rejected")
	}
}

func TestSend_SkipsWhitespaceOnlyChunks(t *testing.T) {
	var posted int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Content string `json:"content"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		posted++
		if strings.TrimSpace(body.Content) == "" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	ch := New(Config{Token: "tok", BaseURL: srv.URL})
	text := strings.Repeat("a", 1998) + "\n\n" + strings.Repeat(" ", 20)
	if err := ch.Send(context.Background(), channel.Outbound{ChannelID: "123", Text: text}); err != nil {
		t.Fatalf("Send returned unexpected error: %v", err)
	}
	if posted != 1 {
		t.Fatalf("posted %d chunks, want 1", posted)
	}
}
