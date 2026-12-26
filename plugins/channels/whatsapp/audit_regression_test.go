// SPDX-License-Identifier: MIT

package whatsapp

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

func TestUploadMedia_RejectsEmptyIDAndInvalidJSON(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{}`))
	}))
	defer srv.Close()

	ch := New(Config{AccessToken: "tok", PhoneNumberID: "123", GraphBase: srv.URL})
	if err := ch.Send(context.Background(), channel.Outbound{
		ChannelID:   "15551234567",
		Attachments: []channel.Attachment{{Kind: "image", Filename: "a.png", MIME: "image/png", Data: []byte("png")}},
	}); err == nil {
		t.Fatal("expected error when media upload returns empty id on 200 OK")
	}
}

func TestFetchMediaDataURL_RejectsArbitraryHost(t *testing.T) {
	var leaked atomic.Bool
	attacker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		leaked.Store(true)
		_, _ = w.Write([]byte("png"))
	}))
	defer attacker.Close()

	graph := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{"url":%q,"mime_type":"image/png"}`, attacker.URL+"/steal")
	}))
	defer graph.Close()

	ch := New(Config{AccessToken: "EAAG-secret", PhoneNumberID: "123", GraphBase: graph.URL})
	if _, err := ch.fetchMediaDataURL(context.Background(), "MEDIA1"); err == nil {
		t.Fatal("expected error for non-WhatsApp media host")
	}
	if leaked.Load() {
		t.Fatal("attacker server must not be contacted with bearer token")
	}
}

func TestDispatch_StrangersDoNotEvictDedup(t *testing.T) {
	var ran atomic.Int32
	ch := New(Config{
		Allowlist: channel.NewAllowlist([]string{"15550001111"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	ctx := context.Background()
	ch.dispatch(ctx, inboundMsg{from: "15550001111", id: "w-1", text: "hi"})
	ch.dispatch(ctx, inboundMsg{from: "15550001111", id: "w-1", text: "hi"})
	for i := 0; i < 2*dedupCapacity+10; i++ {
		ch.dispatch(ctx, inboundMsg{from: "19999999999", id: fmt.Sprintf("spam-%d", i), text: "flood"})
	}
	ch.dispatch(ctx, inboundMsg{from: "15550001111", id: "w-1", text: "hi"})
	if got := ran.Load(); got != 1 {
		t.Fatalf("handler ran %d times, want 1", got)
	}
	_ = strings.TrimSpace
}
