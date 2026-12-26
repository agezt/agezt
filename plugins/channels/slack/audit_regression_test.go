// SPDX-License-Identifier: MIT

package slack

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

func TestBaseCtx_NoRaceBetweenStartAndHandleEvents(t *testing.T) {
	const secret = "test-signing-secret"
	ch := New(Config{
		SigningSecret: secret,
		Allowlist:     channel.NewAllowlist([]string{"C1"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			return channel.Reply{}, nil
		},
	})

	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Millisecond)
			defer cancel()
			_ = ch.Start(ctx)
		}()
	}
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	for i := 0; i < 16; i++ {
		body := fmt.Sprintf(`{"type":"event_callback","event":{"type":"message","channel":"C1","user":"U1","text":"hi","ts":"%d.%06d"}}`, time.Now().Unix(), i)
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte("v0:" + ts + ":" + body))
		sig := "v0=" + hex.EncodeToString(mac.Sum(nil))
		req := httptest.NewRequest(http.MethodPost, EventsPath, strings.NewReader(body))
		req.Header.Set("X-Slack-Request-Timestamp", ts)
		req.Header.Set("X-Slack-Signature", sig)
		rec := httptest.NewRecorder()
		ch.Handler().ServeHTTP(rec, req)
	}
	wg.Wait()
}

func TestFetchFileDataURL_RejectsNonSlackHostAndRedirect(t *testing.T) {
	var hit atomic.Bool
	attacker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hit.Store(true)
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte("png"))
	}))
	defer attacker.Close()

	ch := New(Config{Token: "xoxb-secret", HTTPClient: attacker.Client()})
	if _, err := ch.fetchFileDataURL(context.Background(), attacker.URL+"/steal", "image/png"); err == nil {
		t.Fatal("expected non-Slack URL to be rejected")
	}
	if hit.Load() {
		t.Fatal("attacker server must not be contacted")
	}
}

func TestSendFile_RejectsNon2xxStatus(t *testing.T) {
	var getStatus, completeStatus int
	var srvURL string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/files.getUploadURLExternal"):
			w.WriteHeader(getStatus)
			_, _ = w.Write([]byte(`{"ok":true,"upload_url":"` + srvURL + `/upload","file_id":"F1"}`))
		case strings.HasSuffix(r.URL.Path, "/upload"):
			w.WriteHeader(http.StatusOK)
		case strings.HasSuffix(r.URL.Path, "/files.completeUploadExternal"):
			w.WriteHeader(completeStatus)
			_, _ = w.Write([]byte(`{"ok":true}`))
		default:
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"ok":true}`))
		}
	}))
	defer srv.Close()
	srvURL = srv.URL

	ch := New(Config{Token: "xoxb-tok", BaseURL: srv.URL})
	att := []channel.Attachment{{Kind: "image", Filename: "a.png", MIME: "image/png", Data: []byte("png")}}

	getStatus, completeStatus = http.StatusUnauthorized, http.StatusOK
	if err := ch.Send(context.Background(), channel.Outbound{ChannelID: "C1", Attachments: att}); err == nil || !strings.Contains(err.Error(), "status 401") {
		t.Fatalf("getUploadURLExternal err = %v, want status 401", err)
	}
	getStatus, completeStatus = http.StatusOK, http.StatusInternalServerError
	if err := ch.Send(context.Background(), channel.Outbound{ChannelID: "C1", Attachments: att}); err == nil || !strings.Contains(err.Error(), "status 500") {
		t.Fatalf("completeUploadExternal err = %v, want status 500", err)
	}
}
