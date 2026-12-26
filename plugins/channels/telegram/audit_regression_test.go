// SPDX-License-Identifier: MIT

package telegram

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

func TestSend_RejectsBotAPIOkFalseOn200(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":false,"error_code":400,"description":"Bad Request: chat not found"}`))
	}))
	defer srv.Close()

	ch := New(Config{Token: "12345:SECRETTOKEN", BaseURL: srv.URL})
	if err := ch.Send(context.Background(), channel.Outbound{ChannelID: "42", Text: "hello"}); err == nil || !strings.Contains(err.Error(), "chat not found") {
		t.Fatalf("sendMessage err = %v, want error containing 'chat not found'", err)
	}
	if err := ch.Send(context.Background(), channel.Outbound{
		ChannelID: "42",
		Attachments: []channel.Attachment{{
			Kind:     "image",
			Filename: "a.png",
			MIME:     "image/png",
			Data:     []byte("png"),
		}},
	}); err == nil || !strings.Contains(err.Error(), "chat not found") {
		t.Fatalf("sendPhoto err = %v, want error containing 'chat not found'", err)
	}
}

func TestGetUpdates_RejectsNon2xxStatus(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"ok":true,"result":[]}`))
	}))
	defer srv.Close()

	ch := New(Config{Token: "12345:SECRETTOKEN", BaseURL: srv.URL})
	_, err := ch.getUpdates(context.Background())
	if err == nil || !strings.Contains(err.Error(), "status 401") {
		t.Fatalf("getUpdates err = %v, want error containing 'status 401'", err)
	}
}

func TestNewRequestErrorsScrubToken(t *testing.T) {
	const secret = "987654:SUPERSECRETTOKENVALUE"
	ch := New(Config{Token: secret, BaseURL: "http://example.invalid/\x7f"})

	if _, err := ch.getUpdates(context.Background()); err == nil || strings.Contains(err.Error(), secret) {
		t.Fatalf("getUpdates err = %v, must be non-nil and not leak token", err)
	}
	if err := ch.Send(context.Background(), channel.Outbound{ChannelID: "42", Text: "hi"}); err == nil || strings.Contains(err.Error(), secret) {
		t.Fatalf("Send err = %v, must be non-nil and not leak token", err)
	}
	if err := ch.Send(context.Background(), channel.Outbound{
		ChannelID:   "42",
		Attachments: []channel.Attachment{{Kind: "image", Filename: "a.png", MIME: "image/png", Data: []byte("png")}},
	}); err == nil || strings.Contains(err.Error(), secret) {
		t.Fatalf("sendAttachment err = %v, must be non-nil and not leak token", err)
	}
}

// The reason Telegram gives is what tells a person that the token was revoked.
func TestGetUpdates_KeepsTheReasonOfARefusal(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"ok":false,"error_code":401,"description":"Unauthorized"}`))
	}))
	defer srv.Close()
	_, err := New(Config{Token: "12345:SECRETTOKEN", BaseURL: srv.URL}).getUpdates(context.Background())
	if err == nil || err.Error() != "telegram: Unauthorized" {
		t.Fatalf("getUpdates err = %v", err)
	}
}
