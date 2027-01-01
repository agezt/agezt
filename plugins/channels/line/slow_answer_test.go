// SPDX-License-Identifier: MIT

package line

import (
	"context"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/journal"
)

// LINE hangs up on a webhook after a moment and voids the reply token after a
// minute. An answer slower than both must still arrive, and the agent must know
// afterwards that it gave it.
func TestASlowAnswerArrivesAndIsRemembered(t *testing.T) {
	posts := make(chan string, 8)
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		posts <- r.URL.Path + " " + string(b)
		if strings.HasSuffix(r.URL.Path, "/reply") {
			http.Error(w, `{"message":"Invalid reply token"}`, http.StatusBadRequest)
		}
	}))
	defer api.Close()
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	b := bus.New(j)
	defer func() { b.Close(); j.Close() }()

	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	_ = l.Close()
	think, cancelled := make(chan struct{}), make(chan error, 1)
	c := New(Config{Secret: doorSecret, AccessToken: "tok", APIBase: api.URL, Addr: addr, Bus: b, Allowlist: channel.NewAllowlist([]string{"U1"}),
		Handler: func(ctx context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			<-think
			cancelled <- ctx.Err()
			return channel.Reply{Text: "the slow answer"}, ctx.Err()
		}})
	ctx, stop := context.WithCancel(context.Background())
	ended := make(chan struct{})
	go func() { _ = c.Start(ctx); close(ended) }()
	defer func() { stop(); <-ended }()

	body := `{"events":[{"type":"message","replyToken":"rt","source":{"userId":"U1"},"message":{"type":"text","id":"1","text":"hi"}}]}`
	platform := &http.Client{Timeout: 5 * time.Second}
	for try := 0; ; try++ {
		req, _ := http.NewRequest(http.MethodPost, "http://"+addr+DefaultPath, strings.NewReader(body))
		req.Header.Set("X-Line-Signature", sign(doorSecret, []byte(body)))
		resp, err := platform.Do(req)
		if err == nil { // answered while the agent still thinks
			_ = resp.Body.Close()
			break
		}
		if try == 50 || strings.Contains(err.Error(), "Client.Timeout") {
			t.Fatalf("the webhook was not answered at once: %v", err)
		}
		time.Sleep(50 * time.Millisecond) // not listening yet
	}
	platform.CloseIdleConnections()
	close(think)
	if err := <-cancelled; err != nil {
		t.Fatalf("the run ended with the request: %v", err)
	}
	for _, want := range []string{"/v2/bot/message/reply", "/v2/bot/message/push"} {
		select {
		case got := <-posts:
			if !strings.HasPrefix(got, want) || !strings.Contains(got, "the slow answer") {
				t.Fatalf("sent %q, want the answer to %s", got, want)
			}
		case <-time.After(10 * time.Second):
			t.Fatalf("nothing was sent to %s", want)
		}
	}
	for try := 0; ; try++ {
		if strings.Contains(channel.ConversationHistory(j, "line", "U1", "", "U1", "", 10), "assistant: the slow answer") {
			break
		}
		if try == 100 {
			t.Fatal("the agent does not remember its answer")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// The same person in private and in a group: two conversations, and a late
// answer to the group goes to the group.
func TestPrivateWordsStayOutOfAGroup(t *testing.T) {
	var last string
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		last = r.URL.Path + " " + string(b)
	}))
	defer api.Close()
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	b := bus.New(j)
	defer func() { b.Close(); j.Close() }()
	c := New(Config{Secret: doorSecret, AccessToken: "tok", APIBase: api.URL, Bus: b, Allowlist: channel.NewAllowlist([]string{"U1"}),
		Handler: func(_ context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
			return channel.Reply{Text: "re " + m.Text}, nil
		}})
	c.dispatch(context.Background(), inbound{UserID: "U1", Text: "my secret", ID: "1"})
	c.dispatch(context.Background(), inbound{UserID: "U1", Group: "G1", Text: "hello all", ID: "2"})
	if !strings.Contains(last, "/push") || !strings.Contains(last, `"to":"G1"`) {
		t.Errorf("the group's answer went out as %q", last)
	}
	group := channel.ConversationHistory(j, "line", "U1", "G1", "U1", "", 10)
	if strings.Contains(group, "secret") || !strings.Contains(group, "assistant: re hello all") {
		t.Errorf("group history:\n%s", group)
	}
	if h := channel.ConversationHistory(j, "line", "U1", "", "U1", "", 10); !strings.Contains(h, "assistant: re my secret") || strings.Contains(h, "hello all") {
		t.Errorf("private history:\n%s", h)
	}
}
