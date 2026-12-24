// SPDX-License-Identifier: MIT

package telegram

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// liveBot is a Bot API the test feeds while the channel polls it.
type liveBot struct {
	mu    sync.Mutex
	queue []tgUpdate
	next  int64
	calls []botCall
}

type botCall struct {
	method string
	body   map[string]any
}

func (b *liveBot) push(u tgUpdate) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.next++
	u.UpdateID = b.next
	b.queue = append(b.queue, u)
}

func (b *liveBot) say(chat int64, text string) {
	b.push(tgUpdate{Message: &tgMessage{Chat: tgChat{ID: chat}, Text: text}})
}

func (b *liveBot) press(user, chat int64, data string) {
	b.push(tgUpdate{Callback: &tgCallback{ID: "q", From: tgUser{ID: user}, Data: data,
		Message: &tgMessage{MessageID: 9, Chat: tgChat{ID: chat}, Text: "old prompt"}}})
}

// find returns the calls of one method whose body contains text.
func (b *liveBot) find(method, text string) (out []map[string]any) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, c := range b.calls {
		raw, _ := json.Marshal(c.body)
		if c.method == method && strings.Contains(string(raw), text) {
			out = append(out, c.body)
		}
	}
	return out
}

func (b *liveBot) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	method := path.Base(r.URL.Path)
	b.mu.Lock()
	defer b.mu.Unlock()
	if method == "getUpdates" {
		batch := b.queue
		b.queue = nil
		if len(batch) == 0 {
			time.Sleep(2 * time.Millisecond)
		}
		_ = json.NewEncoder(w).Encode(getUpdatesResp{OK: true, Result: batch})
		return
	}
	raw, _ := io.ReadAll(r.Body)
	var body map[string]any
	_ = json.Unmarshal(raw, &body)
	b.calls = append(b.calls, botCall{method, body})
	fmt.Fprintf(w, `{"ok":true,"result":{"message_id":%d}}`, 100+len(b.calls))
}

type answers struct {
	mu  sync.Mutex
	got []channel.ApprovalAnswer
	ch  chan struct{}
}

func (a *answers) answer(_ context.Context, ans channel.ApprovalAnswer) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.got = append(a.got, ans)
	if a.ch != nil {
		close(a.ch)
	}
	return nil
}

func (a *answers) all() []channel.ApprovalAnswer {
	a.mu.Lock()
	defer a.mu.Unlock()
	return append([]channel.ApprovalAnswer(nil), a.got...)
}

func startLive(t *testing.T, allow, approvers []string, h channel.InboundHandler, a *answers) (*Channel, *liveBot) {
	t.Helper()
	bot := &liveBot{}
	srv := httptest.NewServer(bot)
	c, _ := newTestChannel(t, srv, channel.NewAllowlist(allow), h)
	for _, id := range approvers {
		c.approvers[id] = true
	}
	c.BindApprovals(a.answer)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { _ = c.Start(ctx); close(done) }()
	t.Cleanup(func() {
		cancel()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Error("Start did not end after its context was cancelled")
		}
		srv.Close()
	})
	return c, bot
}

var shellPrompt = channel.ApprovalPrompt{ID: "appr-1", Capability: "shell", Tool: "shell", Input: `{"command":"echo hi"}`, Rememberable: true}

// The run that waits must hold back neither the button press that ends its
// wait, nor other chats, nor the next message of its own chat.
func TestApprovalWaitBlocksNothing(t *testing.T) {
	a := &answers{ch: make(chan struct{})}
	var c *Channel
	ready := make(chan struct{})
	h := func(ctx context.Context, msg channel.UnifiedMessage, corr string) (channel.Reply, error) {
		if msg.Text != "risky" {
			return channel.Reply{Text: "answer to " + msg.Text}, nil
		}
		<-ready
		p := shellPrompt
		p.RunID = corr
		if err := c.PromptApproval(ctx, p); err != nil {
			return channel.Reply{}, err
		}
		select {
		case <-a.ch:
			return channel.Reply{Text: "risky done"}, nil
		case <-ctx.Done():
			return channel.Reply{}, ctx.Err()
		}
	}
	c, bot := startLive(t, []string{"42", "43"}, []string{"42"}, h, a)
	close(ready)

	bot.say(42, "risky")
	waitFor(t, func() bool { return len(bot.find("sendMessage", "ap|o|appr-1")) == 1 })
	bot.say(42, "second")
	bot.say(43, "other")
	waitFor(t, func() bool {
		return len(bot.find("sendMessage", "answer to second")) == 1 && len(bot.find("sendMessage", "answer to other")) == 1
	})
	if len(bot.find("sendMessage", "risky done")) != 0 {
		t.Fatal("the risky run went on without an answer")
	}
	bot.press(42, 42, "ap|o|appr-1")
	waitFor(t, func() bool { return len(bot.find("sendMessage", "risky done")) == 1 })
	if got := a.all(); len(got) != 1 || got[0] != (channel.ApprovalAnswer{ID: "appr-1", Grant: true, By: "telegram:42"}) {
		t.Fatalf("answers = %+v", got)
	}
}

// Without an approval in the way, one chat's messages are still answered in the
// order they were written.
func TestOneChatIsAnsweredInOrder(t *testing.T) {
	var mu sync.Mutex
	var order []string
	h := func(_ context.Context, msg channel.UnifiedMessage, _ string) (channel.Reply, error) {
		if msg.Text == "0" {
			time.Sleep(30 * time.Millisecond)
		}
		mu.Lock()
		defer mu.Unlock()
		order = append(order, msg.Text)
		return channel.Reply{}, nil
	}
	_, bot := startLive(t, []string{"42"}, nil, h, &answers{})
	for i := range 6 {
		bot.say(42, fmt.Sprint(i))
	}
	waitFor(t, func() bool { mu.Lock(); defer mu.Unlock(); return len(order) == 6 })
	if got := strings.Join(order, ""); got != "012345" {
		t.Fatalf("order = %s", got)
	}
}

func TestOnlyAnApproverInTheirOwnChatMayAnswer(t *testing.T) {
	a := &answers{}
	// 43 may chat with the bot; that does not make 43 an approver.
	c, bot := startLive(t, []string{"42", "43", "-100"}, []string{"42"}, nil, a)
	if err := c.PromptApproval(context.Background(), shellPrompt); err != nil {
		t.Fatal(err)
	}
	if sent := bot.find("sendMessage", "ap|o|"); len(sent) != 1 || sent[0]["chat_id"] != "42" {
		t.Fatalf("the request must go to the approver only: %+v", sent)
	}
	bot.press(43, 43, "ap|o|appr-1")   // allowed to chat, not to approve
	bot.press(43, 42, "ap|o|appr-1")   // somebody else in the approver's chat
	bot.press(42, -100, "ap|o|appr-1") // the approver, but a group's button
	waitFor(t, func() bool { return len(bot.find("answerCallbackQuery", "Not authorized")) == 3 })
	if got := a.all(); len(got) != 0 {
		t.Fatalf("a press that must not count was taken: %+v", got)
	}
}

func TestAlwaysTakesTwoPresses(t *testing.T) {
	a := &answers{}
	c, bot := startLive(t, nil, []string{"42"}, nil, a)
	p := shellPrompt
	p.RunID = "run-1"
	if err := c.PromptApproval(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	bot.press(42, 42, "ap|q|appr-1")
	waitFor(t, func() bool { return len(bot.find("editMessageReplyMarkup", "ap|a|appr-1")) == 1 })
	if len(a.all()) != 0 {
		t.Fatal("the first press already decided")
	}
	bot.press(42, 42, "ap|a|appr-1")
	waitFor(t, func() bool { return len(a.all()) == 1 })
	if got := a.all()[0]; !got.Grant || got.Remember != "always" {
		t.Fatalf("answer = %+v", got)
	}
}

func TestSettledRequestLosesItsButtons(t *testing.T) {
	a := &answers{}
	c, bot := startLive(t, nil, []string{"42"}, nil, a)
	if err := c.PromptApproval(context.Background(), shellPrompt); err != nil {
		t.Fatal(err)
	}
	c.CloseApproval(context.Background(), "appr-1", "Denied (operator)")
	// No link preview: Telegram would open a link in the text before anyone agreed.
	for _, m := range append(bot.find("sendMessage", ""), bot.find("editMessageText", "")...) {
		if raw, _ := json.Marshal(m["link_preview_options"]); string(raw) != `{"is_disabled":true}` {
			t.Errorf("preview not switched off: %v", m)
		}
	}
	edits := bot.find("editMessageText", "Denied (operator)")
	if len(edits) != 1 || !strings.Contains(edits[0]["text"].(string), "echo hi") {
		t.Fatalf("edits = %+v", edits)
	}
	if kb, _ := edits[0]["reply_markup"].(map[string]any); fmt.Sprint(kb["inline_keyboard"]) != "[]" {
		t.Fatalf("buttons stayed: %+v", edits[0])
	}
	// A press on an old copy, as after a restart, decides nothing.
	bot.press(42, 42, "ap|o|appr-1")
	waitFor(t, func() bool { return len(bot.find("answerCallbackQuery", "no longer waiting")) == 1 })
	if len(a.all()) != 0 {
		t.Fatal("a settled request was answered again")
	}
}

func TestPromptShowsWhatWillRun(t *testing.T) {
	p := shellPrompt
	p.Input = "rm x\u202e\u200b\r#"
	text, readable := channel.ApprovalText(p)
	if !readable || !strings.Contains(text, `rm x\u{202e}\u{200b}\u{d}#`) {
		t.Fatalf("hidden characters must be spelled out: %q", text)
	}
	if raw, _ := json.Marshal(promptButtons(p, true)); strings.Contains(string(raw), "For this task") {
		t.Error("a request without a run cannot be kept for one")
	}

	hidden := shellPrompt
	hidden.InputHidden = true
	if text, readable := channel.ApprovalText(hidden); readable || !strings.Contains(text, "hidden") {
		t.Errorf("an input with a hidden part must not be grantable here: %q", text)
	}

	// Too long to judge here: the only button is Deny, and a forged press on
	// another verb is refused.
	p.Input = strings.Repeat("a", 12000+1)
	_, readable = channel.ApprovalText(p)
	raw, _ := json.Marshal(promptButtons(p, readable))
	if readable || strings.Contains(string(raw), "ap|o|") || !strings.Contains(string(raw), "ap|d|") {
		t.Fatalf("buttons = %s", raw)
	}
	a := &answers{}
	c, bot := startLive(t, nil, []string{"42"}, nil, a)
	if err := c.PromptApproval(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	bot.press(42, 42, "ap|o|appr-1")
	waitFor(t, func() bool { return len(bot.find("answerCallbackQuery", "console")) == 1 })
	if len(a.all()) != 0 {
		t.Fatal("an unread input was approved")
	}
}

func TestLongInputArrivesWholeWithOneSetOfButtons(t *testing.T) {
	c, bot := startLive(t, nil, []string{"42"}, nil, &answers{})
	p := shellPrompt
	p.Input = strings.Repeat("0123456789 ", 1000) + "THE-END"
	if err := c.PromptApproval(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	var all string
	sent := bot.find("sendMessage", "")
	for i, m := range sent {
		text := m["text"].(string)
		if utf16Units(text) > telegramMaxChars {
			t.Errorf("message %d is over the limit", i)
		}
		if _, has := m["reply_markup"]; has != (i == len(sent)-1) {
			t.Errorf("message %d: buttons=%v", i, has)
		}
		_, part, _ := strings.Cut(text, "\n") // "[part 1 of 3]"
		all += part
	}
	if len(sent) < 3 || !strings.Contains(all, p.Input) {
		t.Fatalf("the input did not arrive whole (%d messages)", len(sent))
	}
}

func TestNoApproverIsSaidOnce(t *testing.T) {
	c, _ := startLive(t, []string{"42"}, nil, nil, &answers{})
	if err := c.PromptApproval(context.Background(), shellPrompt); err != channel.ErrNoApprover {
		t.Fatalf("err = %v", err)
	}
}

func TestCallbackDataFitsTelegramsLimit(t *testing.T) {
	if n := len(callbackData(verbAlways, "appr-01MAH862HEKVFZQWMJVM9Q00J5")); n > 64 {
		t.Fatalf("%d bytes, Telegram allows 64", n)
	}
}
