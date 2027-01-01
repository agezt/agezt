// SPDX-License-Identifier: MIT

package sms

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// Twilio waits 15 seconds. A later answer goes out as a message of its own, once.
func TestInbound_ASlowAnswerIsSentAsItsOwnMessage(t *testing.T) {
	sent := make(chan string, 4)
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		f, _ := url.ParseQuery(string(b))
		sent <- f.Get("To") + " " + f.Get("Body")
		w.WriteHeader(http.StatusCreated)
	}))
	defer api.Close()
	think := make(chan struct{})
	c, j := newTestChannel(t, Config{AccountSID: "AC1", AuthToken: "tok", From: "+15550000000", APIBase: api.URL, HTTPClient: api.Client(),
		Allowlist: channel.NewAllowlist([]string{"+15551230001"}),
		Handler: func(_ context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
			if m.Text == "slow" {
				<-think
			}
			return channel.Reply{Text: "answer to " + m.Text}, nil
		}})
	c.patience = 100 * time.Millisecond
	ctx, stop := context.WithCancel(context.Background())
	wait := c.work.Start(ctx)
	defer func() { stop(); wait() }()
	ask := func(text string) string {
		rec := httptest.NewRecorder()
		c.Handler().ServeHTTP(rec, signedRequest("tok", url.Values{"From": {"+15551230001"}, "Body": {text}, "MessageSid": {"SM" + text}}))
		return rec.Body.String()
	}

	if got := ask("slow"); strings.Contains(got, "answer") {
		t.Fatalf("answered %q before there was an answer", got)
	}
	close(think)
	select {
	case got := <-sent:
		if got != "+15551230001 answer to slow" {
			t.Errorf("sent %q", got)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the slow answer never went out")
	}
	c.patience = time.Minute
	if got := ask("quick"); !strings.Contains(got, "<Message>answer to quick</Message>") {
		t.Errorf("quick answer = %q, want it in the response", got)
	}
	if len(sent) != 0 {
		t.Errorf("the quick answer was sent twice: %q", <-sent)
	}
	if h := channel.ConversationHistory(j, "sms", "+15551230001", "", "+15551230001", "", 10); !strings.Contains(h, "assistant: answer to slow") {
		t.Errorf("the agent does not remember its answer:\n%s", h)
	}
}
