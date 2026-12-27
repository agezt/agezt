// SPDX-License-Identifier: MIT

package telegram

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

func TestMarkdownBecomesWhatTelegramReads(t *testing.T) {
	for md, want := range map[string]string{
		"plain text_with_names 2**3":           "plain text_with_names 2**3",
		"## **Big** news":                      "<b>Big news</b>",
		"**a < b** and `x**y**<z>`":            "<b>a &lt; b</b> and <code>x**y**&lt;z&gt;</code>",
		"- one\n  * two":                       "• one\n  • two",
		"[a & b](https://x.test/?q=1&r=\"2\")": `<a href="https://x.test/?q=1&amp;r=&#34;2&#34;">a &amp; b</a>`,
		"```go\nif a < b {}\n```\nend":         "<pre>if a &lt; b {}\n</pre>\nend",
		"## Run `x` **now**":                   "<b>Run x now</b>",
		"**[a](https://x.test)** and **b**":    `<a href="https://x.test">a</a> and <b>b</b>`,
		"[x](javascript:alert)":                "[x](javascript:alert)",
	} {
		if got := toHTML(md); got != want {
			t.Errorf("%q\n got %q\nwant %q", md, got, want)
		}
	}
	parts := closeFences([]string{"text\n```\ncode one\n", "code two\n```\nmore **x**"})
	if got := toHTML(parts[0]); !strings.HasSuffix(got, "</pre>") {
		t.Errorf("first part stays open: %q", got)
	}
	if got := toHTML(parts[1]); !strings.HasPrefix(got, "<pre>code two") || !strings.Contains(got, "<b>x</b>") {
		t.Errorf("second part: %q", got)
	}
}

// bot answers each sendMessage with the next of its replies, then with yes.
type bot struct {
	mu      sync.Mutex
	replies []string
	sent    []map[string]any
	actions int
}

func (b *bot) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.mu.Lock()
	defer b.mu.Unlock()
	raw, _ := io.ReadAll(r.Body)
	switch {
	case strings.HasSuffix(r.URL.Path, "/sendChatAction"):
		b.actions++
	case strings.HasSuffix(r.URL.Path, "/sendMessage"):
		if len(b.replies) > 0 {
			status := http.StatusBadRequest
			if strings.Contains(b.replies[0], "retry_after") {
				status = http.StatusTooManyRequests
			}
			w.WriteHeader(status)
			_, _ = io.WriteString(w, b.replies[0])
			b.replies = b.replies[1:]
			return
		}
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		b.sent = append(b.sent, m)
	}
	_, _ = io.WriteString(w, `{"ok":true,"result":{}}`)
}

func (b *bot) texts() (out []string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, m := range b.sent {
		text, _ := m["text"].(string)
		out = append(out, text)
	}
	return out
}

func TestAnAnswerSurvivesAFloodLimitAndRefusedMarks(t *testing.T) {
	b := &bot{replies: []string{
		`{"ok":false,"description":"Too Many Requests","parameters":{"retry_after":1}}`,
		`{"ok":false,"description":"Bad Request: can't parse entities"}`,
	}}
	srv := httptest.NewServer(b)
	defer srv.Close()
	c, _ := newTestChannel(t, srv, channel.Allowlist{}, nil)
	start := time.Now()
	if err := c.Send(t.Context(), channel.Outbound{ChannelID: "42", Text: "**hi**"}); err != nil {
		t.Fatal(err)
	}
	if got := b.texts(); len(got) != 1 || got[0] != "**hi**" || b.sent[0]["parse_mode"] != nil {
		t.Errorf("sent %v", b.sent)
	}
	if time.Since(start) < time.Second {
		t.Error("the wait that Telegram asked for was not kept")
	}
}

func TestARefusalSaysWhy(t *testing.T) {
	b := &bot{replies: []string{`{"ok":false,"description":"Bad Request: chat not found"}`}}
	srv := httptest.NewServer(b)
	defer srv.Close()
	c, _ := newTestChannel(t, srv, channel.Allowlist{}, nil)
	if err := c.Send(t.Context(), channel.Outbound{ChannelID: "42", Text: "hi"}); err == nil || !strings.Contains(err.Error(), "chat not found") {
		t.Errorf("%v", err)
	}
}

func TestStopEndsTheRunsOfThisChatOnly(t *testing.T) {
	b := &bot{}
	srv := httptest.NewServer(b)
	defer srv.Close()
	runs := map[string]context.CancelFunc{}
	var mu sync.Mutex
	started := make(chan struct{}, 2)
	c, _ := newTestChannel(t, srv, channel.NewAllowlist([]string{"42", "43", "44"}), func(ctx context.Context, _ channel.UnifiedMessage, corr string) (channel.Reply, error) {
		run, cancel := context.WithCancel(ctx)
		mu.Lock()
		runs[corr] = cancel
		mu.Unlock()
		started <- struct{}{}
		<-run.Done()
		return channel.Reply{}, run.Err()
	})
	var stopped int
	c.BindStop(func(id string) bool {
		mu.Lock()
		defer mu.Unlock()
		stopped++
		runs[id]()
		return true
	}, func(chatID string) bool { return chatID == "44" }) // 44 has a run that a restart cut off
	ctx, cancel := context.WithCancel(t.Context())
	defer func() { cancel(); c.wg.Wait() }()
	c.dispatch(ctx, &tgMessage{Chat: tgChat{ID: 42}, Text: "work"})
	c.dispatch(ctx, &tgMessage{Chat: tgChat{ID: 43}, Text: "work"})
	<-started
	<-started
	waitFor(t, func() bool { b.mu.Lock(); defer b.mu.Unlock(); return b.actions >= 2 }) // both chats see "typing…"
	c.dispatch(ctx, &tgMessage{Chat: tgChat{ID: 42}, Text: "/stop"})                    // while its chat is busy
	waitFor(t, func() bool { return len(b.texts()) > 0 })
	time.Sleep(50 * time.Millisecond) // a second answer would come now
	if got := b.texts(); len(got) != 1 || got[0] != "Stopped." || stopped != 1 {
		t.Errorf("said %q, stopped %d", got, stopped)
	}
	c.dispatch(ctx, &tgMessage{Chat: tgChat{ID: 44}, Text: "/stop"})
	waitFor(t, func() bool { return len(b.texts()) > 1 })
	if got := b.texts(); got[1] != "Stopped." || stopped != 1 {
		t.Errorf("the resumed run: said %q, stopped %d", got, stopped)
	}
}

func TestWhatCannotBeOpenedIsSaid(t *testing.T) {
	b := &bot{}
	srv := httptest.NewServer(b)
	defer srv.Close()
	var got []string
	c, _ := newTestChannel(t, srv, channel.NewAllowlist([]string{"42"}), func(_ context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
		got = append(got, m.Text)
		return channel.Reply{Text: "ok"}, nil
	})
	file := json.RawMessage(`{"file_id":"x"}`)
	if !dispatchable(&tgMessage{Document: file}) || dispatchable(&tgMessage{}) {
		t.Fatal("a file is passed over in silence, or nothing is taken for something")
	}
	c.handleInbound(t.Context(), &tgMessage{Chat: tgChat{ID: 42}, Document: file})
	c.handleInbound(t.Context(), &tgMessage{Chat: tgChat{ID: 42}, Document: file, Caption: "read this"})
	if texts := b.texts(); len(texts) != 2 || !strings.Contains(texts[0], "cannot open files") {
		t.Errorf("said %q", texts)
	}
	if len(got) != 1 || !strings.Contains(got[0], "read this") || !strings.Contains(got[0], "cannot be opened") {
		t.Errorf("the agent got %q", got)
	}
}
