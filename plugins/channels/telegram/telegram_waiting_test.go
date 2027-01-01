// SPDX-License-Identifier: MIT

package telegram

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// Telegram gives a message once. Those that wait behind a run when AGEZT stops are
// answered after the next start, in order; a chat that is not allowed any more is not.
func TestWaitingMessagesOutliveAStop(t *testing.T) {
	dir := t.TempDir()
	serve := func(updates string, allowed []string, handler channel.InboundHandler) (stop func()) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasSuffix(r.URL.Path, "/getUpdates") && r.URL.Query().Get("offset") == "" {
				_, _ = io.WriteString(w, `{"ok":true,"result":[`+updates+`]}`)
				return
			}
			if strings.HasSuffix(r.URL.Path, "/getUpdates") {
				select {
				case <-r.Context().Done():
				case <-time.After(20 * time.Millisecond):
				}
			}
			_, _ = io.WriteString(w, `{"ok":true,"result":[]}`)
		}))
		ctx, cancel := context.WithCancel(t.Context())
		done := make(chan struct{})
		c := New(Config{Token: "t", BaseURL: srv.URL, Allowlist: channel.NewAllowlist(allowed), Handler: handler})
		go func() {
			defer close(done)
			_ = c.Start(channel.Watch(channel.WithWaiting(ctx, dir, nil), "telegram", nil))
		}()
		return func() { cancel(); <-done; srv.Close() }
	}
	update := func(id int, chat, text string) string {
		m, _ := json.Marshal(text)
		return `{"update_id":` + string(rune('0'+id)) + `,"message":{"message_id":` + string(rune('0'+id)) + `,"chat":{"id":` + chat + `},"video":null,"text":` + string(m) + `}}`
	}
	files := func() int { f, _ := filepath.Glob(filepath.Join(dir, "*", "*.json")); return len(f) }

	stop := serve(strings.Join([]string{update(1, "42", "one"), update(2, "42", "two"), update(3, "42", "three"), update(4, "43", "gone"), update(5, "99", "let me in")}, ","),
		[]string{"42", "43"}, func(ctx context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			<-ctx.Done()
			return channel.Reply{}, ctx.Err()
		})
	for deadline := time.Now().Add(10 * time.Second); files() != 4; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("%d messages are kept", files())
		}
	}
	stop()
	if files() != 4 {
		t.Fatalf("%d messages are kept after the stop", files())
	}
	if err := os.WriteFile(filepath.Join(dir, "telegram", "0.json"), []byte(`{"message":"x"}`), 0o600); err != nil {
		t.Fatal(err)
	}

	got := make(chan string, 9)
	stop = serve(update(2, "42", "two")+","+update(6, "42", "new"), []string{"42"}, func(_ context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
		got <- m.Text
		return channel.Reply{}, nil
	})
	var texts []string
	for range 4 {
		select {
		case s := <-got:
			texts = append(texts, s)
		case <-time.After(10 * time.Second):
			t.Fatalf("only %q", texts)
		}
	}
	stop()
	if !slices.Equal(texts, []string{"one", "two", "three", "new"}) || files() != 0 || len(got) != 0 {
		t.Errorf("answered %q, %d still kept", texts, files())
	}
}
