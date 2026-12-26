// SPDX-License-Identifier: MIT

package teams

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

type auditErrRT struct{}

func (auditErrRT) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, errors.New("dial failed")
}

func TestSend_RedactsWebhookURLOnTransportError(t *testing.T) {
	const secretURL = "https://example.invalid/webhook/SECRET_TOKEN_VALUE"
	ch := New(Config{
		Webhooks:   map[string]string{"default": secretURL},
		HTTPClient: &http.Client{Transport: auditErrRT{}},
	})
	err := ch.Send(context.Background(), channel.Outbound{ChannelID: "default", Text: "hi"})
	if err == nil {
		t.Fatal("expected transport error")
	}
	if strings.Contains(err.Error(), "SECRET_TOKEN_VALUE") {
		t.Fatalf("error leaked secret webhook URL: %v", err)
	}
}
