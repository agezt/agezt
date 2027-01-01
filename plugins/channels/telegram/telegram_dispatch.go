// SPDX-License-Identifier: MIT

package telegram

import (
	"context"
	"encoding/json"
	"strconv"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/ulid"
)

// chatQueueLen is how many messages one chat may have waiting. Past it the
// sender is told, instead of the poll loop blocking for everyone.
const chatQueueLen = 32

// dispatch hands one message to its chat's worker. Messages of one chat are
// answered in order; chats do not wait for each other, and the poll loop waits
// for none of them, so the answer to an approval can always be read.
func (c *Channel) dispatch(ctx context.Context, m *tgMessage) {
	chatID := strconv.FormatInt(m.Chat.ID, 10)
	if !c.allow.Allows(chatID) {
		// Strangers get no worker: only allowlisted chats can add goroutines.
		channel.Guard(c.bus, "telegram", func() { c.handleInbound(ctx, m) })
		return
	}
	if channel.Command(m.Text) == "stop" && c.stop != nil { // must not wait behind what it stops
		c.wg.Go(func() { channel.Guard(c.bus, "telegram", func() { c.stopChat(ctx, chatID, m) }) })
		return
	}
	if _, again := c.tookUp[[2]int64{m.Chat.ID, m.MessageID}]; again && m.MessageID != 0 {
		return // Telegram had not heard yet that it arrived
	}
	kept := c.waiting.Keep(m)
	select {
	case c.queue(ctx, chatID, 0) <- queued{m, kept}:
	default:
		kept.Drop()
		c.wg.Go(func() {
			_ = c.send(ctx, channel.Outbound{ChannelID: chatID, Text: "Too many messages are waiting; this one was not taken. Please send it again later."}, "")
		})
	}
}

// queued is a message that waits for its turn.
type queued struct {
	m    *tgMessage
	kept *channel.Kept
}

// queue is where the worker of a chat takes its messages from. A new one has room for
// extra messages more than usual.
func (c *Channel) queue(ctx context.Context, chatID string, extra int) chan queued {
	q := c.queues[chatID]
	if q == nil {
		q = make(chan queued, chatQueueLen+extra)
		c.queues[chatID] = q
		c.wg.Go(func() { c.serveChat(ctx, q) })
	}
	return q
}

// takeUp queues the messages that waited when AGEZT stopped. Telegram does not send them
// again.
func (c *Channel) takeUp(ctx context.Context) {
	left := c.waiting.Left()
	for _, k := range left {
		m := &tgMessage{}
		if err := json.Unmarshal(k.Message, m); err != nil {
			k.SetAside(err)
			continue
		}
		chatID := strconv.FormatInt(m.Chat.ID, 10)
		if !c.allow.Allows(chatID) { // not any more
			k.Drop()
			continue
		}
		c.tookUp[[2]int64{m.Chat.ID, m.MessageID}] = struct{}{}
		c.queue(ctx, chatID, len(left)) <- queued{m, k}
	}
}

// serveChat answers one chat's messages in order. A message whose run stops to
// wait for an approval no longer holds the next one back: it finishes, and
// replies, on its own.
func (c *Channel) serveChat(ctx context.Context, q <-chan queued) {
	for {
		select {
		case <-ctx.Done():
			return
		case next := <-q:
			if ctx.Err() != nil {
				return
			}
			m := next.m
			corr := "chan-" + ulid.New()
			parked := make(chan struct{})
			c.mu.Lock()
			c.running[corr] = &runningMsg{chatID: strconv.FormatInt(m.Chat.ID, 10), parked: parked}
			c.mu.Unlock()
			done := make(chan struct{})
			c.wg.Go(func() {
				defer close(done)
				defer func() {
					c.mu.Lock()
					delete(c.running, corr)
					c.mu.Unlock()
				}()
				channel.Guard(c.bus, "telegram", func() {
					next.kept.Work(ctx, strconv.FormatInt(m.Chat.ID, 10), func(ctx context.Context) { c.handleInboundAs(ctx, m, corr) })
				})
			})
			select {
			case <-done:
			case <-parked:
			}
		}
	}
}

// runningMsg is a message whose run has not finished yet.
type runningMsg struct {
	chatID string
	parked chan struct{} // closed once, when the run first waits for an approval
	isPark bool
	waits  bool // for an approval, now
	quiet  bool // /stop ended it and answers for it
}

// park lets the chat behind runID go on with its next message. It returns that
// chat, and whether this is the first time the run waits.
func (c *Channel) park(runID string) (chatID string, first bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	r := c.running[runID]
	if r == nil {
		return "", false
	}
	r.waits = true
	first = !r.isPark
	if first {
		r.isPark = true
		close(r.parked)
	}
	return r.chatID, first
}

// BindStop sets how a run is ended; /stop in a chat ends the runs of that chat.
func (c *Channel) BindStop(stop, stopResumed func(string) bool) {
	c.stop, c.stopResumed = stop, stopResumed
}

func (c *Channel) stopChat(ctx context.Context, chatID string, m *tgMessage) {
	c.mu.Lock()
	var runs []string
	for id, r := range c.running {
		if r.chatID == chatID {
			r.quiet = true
			runs = append(runs, id)
		}
	}
	c.mu.Unlock()
	text := "Nothing is running."
	if c.stopResumed != nil && c.stopResumed(chatID) {
		text = "Stopped."
	}
	for _, id := range runs {
		if c.stop(id) {
			text = "Stopped."
		}
	}
	out := channel.Outbound{ChannelID: chatID, Text: text}
	if m.IsTopicMessage {
		out.ThreadID = strconv.FormatInt(m.MessageThreadID, 10)
	}
	_ = c.send(ctx, out, "")
}

// showTyping keeps "typing…" in the chat while the agent works. It pauses while the run
// waits for an approval: then nobody is typing.
func (c *Channel) showTyping(ctx context.Context, chatID string, m *tgMessage, corr string) {
	fields := map[string]any{"chat_id": chatID, "action": "typing"}
	if m.IsTopicMessage && m.MessageThreadID != 0 {
		fields["message_thread_id"] = m.MessageThreadID
	}
	body, err := json.Marshal(fields)
	if err != nil {
		return
	}
	for tick := time.NewTicker(4 * time.Second); ; { // Telegram shows it for five
		c.mu.Lock()
		r := c.running[corr]
		waits := r != nil && r.waits
		c.mu.Unlock()
		if !waits {
			_, _, _ = c.post(ctx, "sendChatAction", body)
		}
		select {
		case <-ctx.Done():
			tick.Stop()
			return
		case <-tick.C:
		}
	}
}
