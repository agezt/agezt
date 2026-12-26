// SPDX-License-Identifier: MIT

package telegram

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/channel"
)

// noPreview keeps Telegram from fetching a link in the text. Otherwise asking
// about a request to some address would already send one there.
var noPreview = map[string]any{"is_disabled": true}

// Callback verbs. Telegram allows 64 bytes of callback data; "ap|x|" plus an
// approval id is about 36.
const (
	verbOnce      = "o"
	verbRun       = "r"
	verbAskAlways = "q" // shows the confirmation, decides nothing
	verbAlways    = "a"
	verbBack      = "b"
	verbDeny      = "d"
)

type tgCallback struct {
	ID      string     `json:"id"`
	From    tgUser     `json:"from"`
	Message *tgMessage `json:"message"`
	Data    string     `json:"data"`
}

type tgButton struct {
	Text string `json:"text"`
	Data string `json:"callback_data"`
}

// sentPrompt is one approver's copy of a request.
type sentPrompt struct {
	chatID    string
	messageID int64
	text      string
}

type openPrompt struct {
	prompt channel.ApprovalPrompt
	copies []sentPrompt
}

// BindApprovals implements channel.ApprovalChannel.
func (c *Channel) BindApprovals(answer func(context.Context, channel.ApprovalAnswer) error) {
	c.answer = answer
}

// PromptApproval implements channel.ApprovalChannel. The request goes to each
// approver's private chat and never to a group: everyone in a group could press
// the button.
func (c *Channel) PromptApproval(ctx context.Context, p channel.ApprovalPrompt) error {
	asker, first := c.park(p.RunID)
	if asker != "" && first && !c.approvers[asker] {
		_ = c.send(ctx, channel.Outbound{ChannelID: asker, Text: "This needs the owner's approval. I will go on when it is answered; you can keep writing meanwhile."}, "")
	}
	if len(c.approvers) == 0 || c.answer == nil {
		return channel.ErrNoApprover
	}
	c.mu.Lock()
	c.prompts[p.ID] = &openPrompt{prompt: p}
	c.mu.Unlock()

	body, readable := channel.ApprovalText(p)
	chunks := channel.ApprovalPieces(body, telegramMaxChars)
	var errs []error
	for chatID := range c.approvers {
		var sent sentPrompt
		var err error
		for i, chunk := range chunks {
			fields := map[string]any{"chat_id": chatID, "text": chunk, "link_preview_options": noPreview}
			if i == len(chunks)-1 {
				fields["reply_markup"] = promptButtons(p, readable)
			}
			var id int64
			if id, err = c.callMessage(ctx, "sendMessage", fields); err != nil {
				break
			}
			sent = sentPrompt{chatID: chatID, messageID: id, text: chunk}
		}
		if err != nil {
			errs = append(errs, err)
			continue
		}
		c.mu.Lock()
		if o := c.prompts[p.ID]; o != nil {
			o.copies = append(o.copies, sent)
		}
		c.mu.Unlock()
	}
	return errors.Join(errs...)
}

// CloseApproval implements channel.ApprovalChannel.
func (c *Channel) CloseApproval(ctx context.Context, id, outcome string) {
	c.mu.Lock()
	o := c.prompts[id]
	delete(c.prompts, id)
	if o != nil {
		if r := c.running[o.prompt.RunID]; r != nil {
			r.waits = false
		}
	}
	c.mu.Unlock()
	if o == nil {
		return
	}
	for _, s := range o.copies {
		c.finishMessage(ctx, s.chatID, s.messageID, s.text, outcome)
	}
}

// finishMessage writes the outcome under a prompt and removes its buttons.
func (c *Channel) finishMessage(ctx context.Context, chatID string, messageID int64, text, outcome string) {
	chunks := channel.SplitText(text, telegramMaxChars-len(outcome)-8)
	if len(chunks) > 1 {
		text = "…" + chunks[len(chunks)-1]
	}
	_, _ = c.callMessage(ctx, "editMessageText", map[string]any{
		"chat_id": chatID, "message_id": messageID, "text": text + "\n\n" + outcome,
		"link_preview_options": noPreview,
		"reply_markup":         keyboard(),
	})
}

// handleCallback answers one button press. Only an approver, in their own
// private chat with the bot, may answer.
func (c *Channel) handleCallback(ctx context.Context, q *tgCallback) {
	reply := func(text string) {
		_, _ = c.call(ctx, "answerCallbackQuery", map[string]any{"callback_query_id": q.ID, "text": text})
	}
	verb, id, ok := parseCallback(q.Data)
	if !ok {
		reply("")
		return
	}
	from := strconv.FormatInt(q.From.ID, 10)
	if !c.approvers[from] || c.answer == nil || q.Message == nil || q.Message.Chat.ID != q.From.ID {
		reply("Not authorized")
		return
	}
	c.mu.Lock()
	o := c.prompts[id]
	var prompt channel.ApprovalPrompt
	if o != nil {
		prompt = o.prompt
	}
	c.mu.Unlock()
	if o == nil {
		// Settled long ago, or asked before the daemon restarted.
		reply("This request is no longer waiting")
		c.finishMessage(ctx, from, q.Message.MessageID, q.Message.Text, "No longer waiting.")
		return
	}

	ans := channel.ApprovalAnswer{ID: id, By: "telegram:" + from}
	switch verb {
	case verbAskAlways:
		if prompt.Rememberable {
			reply("Every " + clip(prompt.Capability, 60) + " action from now on, not only this one")
			c.setKeyboard(ctx, from, q.Message.MessageID, keyboard(
				[]tgButton{{"Yes, always allow " + clip(prompt.Capability, 40), callbackData(verbAlways, id)}},
				[]tgButton{{"Back", callbackData(verbBack, id)}}))
		}
		return
	case verbBack:
		reply("")
		_, readable := channel.ApprovalText(prompt)
		c.setKeyboard(ctx, from, q.Message.MessageID, promptButtons(prompt, readable))
		return
	case verbOnce, verbRun, verbAlways:
		if _, readable := channel.ApprovalText(prompt); !readable {
			reply("Read the full input in the console first")
			return
		}
		ans.Grant = true
		ans.Remember = map[string]string{verbRun: "run", verbAlways: "always"}[verb]
	case verbDeny:
	default:
		reply("")
		return
	}
	if err := c.answer(ctx, ans); err != nil {
		reply(clip(err.Error(), 180))
		return
	}
	// The buttons go away when the daemon announces the decision.
	reply(map[bool]string{true: "Approved", false: "Denied"}[ans.Grant])
}

func callbackData(verb, id string) string { return "ap|" + verb + "|" + id }

func parseCallback(data string) (verb, id string, ok bool) {
	rest, ok := strings.CutPrefix(data, "ap|")
	if !ok {
		return "", "", false
	}
	verb, id, ok = strings.Cut(rest, "|")
	return verb, id, ok && verb != "" && id != ""
}

func keyboard(rows ...[]tgButton) map[string]any {
	if rows == nil {
		rows = [][]tgButton{}
	}
	return map[string]any{"inline_keyboard": rows}
}

func promptButtons(p channel.ApprovalPrompt, readable bool) map[string]any {
	deny := tgButton{"Deny", callbackData(verbDeny, p.ID)}
	if !readable {
		return keyboard([]tgButton{deny})
	}
	rows := [][]tgButton{{{"Approve once", callbackData(verbOnce, p.ID)}, deny}}
	if p.Rememberable {
		var more []tgButton
		if p.RunID != "" {
			more = append(more, tgButton{"For this task", callbackData(verbRun, p.ID)})
		}
		rows = append(rows, append(more, tgButton{"Always…", callbackData(verbAskAlways, p.ID)}))
	}
	return keyboard(rows...)
}

func clip(s string, max int) string {
	if r := []rune(s); len(r) > max {
		return string(r[:max])
	}
	return s
}

func (c *Channel) setKeyboard(ctx context.Context, chatID string, messageID int64, markup map[string]any) {
	_, _ = c.call(ctx, "editMessageReplyMarkup", map[string]any{"chat_id": chatID, "message_id": messageID, "reply_markup": markup})
}

func (c *Channel) callMessage(ctx context.Context, method string, fields map[string]any) (int64, error) {
	raw, err := c.call(ctx, method, fields)
	if err != nil {
		return 0, err
	}
	var m struct {
		MessageID int64 `json:"message_id"`
	}
	_ = json.Unmarshal(raw, &m)
	return m.MessageID, nil
}

// maxFloodWait is the longest pause Telegram may ask for before a message is given up.
const maxFloodWait = time.Minute

// refusal is an answer of the Bot API that says no.
type refusal struct {
	method, why string
	status      int
}

func (r *refusal) Error() string {
	text := fmt.Sprintf("telegram %s: status %d", r.method, r.status)
	if r.status == http.StatusUnauthorized || r.status == http.StatusForbidden || r.why == "" {
		return text // package channel puts these two in words
	}
	return fmt.Sprintf("telegram %s: %s (status %d)", r.method, r.why, r.status)
}

// call posts one Bot API method and returns its result. Telegram limits how fast a bot
// may write and says how long to wait; that wait is kept, or the rest of a long answer
// would be lost.
func (c *Channel) call(ctx context.Context, method string, fields map[string]any) (json.RawMessage, error) {
	body, err := json.Marshal(fields)
	if err != nil {
		return nil, err
	}
	for try := 0; ; try++ {
		raw, wait, err := c.post(ctx, method, body)
		if wait <= 0 || wait > maxFloodWait || try == 3 {
			return raw, err
		}
		select {
		case <-ctx.Done():
			return nil, err
		case <-time.After(wait):
		}
	}
}

func (c *Channel) post(ctx context.Context, method string, body []byte) (raw json.RawMessage, wait time.Duration, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, fmt.Sprintf("%s/bot%s/%s", c.base, c.token, method), bytes.NewReader(body))
	if err != nil {
		return nil, 0, c.scrubToken(err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.client.Do(req)
	if err != nil {
		return nil, 0, c.scrubToken(err)
	}
	defer resp.Body.Close()
	var out struct {
		OK          bool            `json:"ok"`
		Result      json.RawMessage `json:"result"`
		Description string          `json:"description"`
		Parameters  struct {
			RetryAfter int `json:"retry_after"`
		} `json:"parameters"`
	}
	derr := json.NewDecoder(io.LimitReader(resp.Body, tgAPIMaxResponseBytes)).Decode(&out)
	if resp.StatusCode/100 != 2 || derr == nil && !out.OK {
		if resp.StatusCode == http.StatusTooManyRequests {
			wait = time.Duration(max(out.Parameters.RetryAfter, 1)) * time.Second
		}
		return nil, wait, c.scrubToken(&refusal{method: method, why: out.Description, status: resp.StatusCode})
	}
	if derr != nil && !errors.Is(derr, io.EOF) {
		return nil, 0, derr
	}
	return out.Result, 0, nil
}
