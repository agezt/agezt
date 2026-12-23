// SPDX-License-Identifier: MIT

package telegram

import (
	"context"
	"strconv"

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
	q := c.queues[chatID]
	if q == nil {
		q = make(chan *tgMessage, chatQueueLen)
		c.queues[chatID] = q
		c.wg.Go(func() { c.serveChat(ctx, q) })
	}
	select {
	case q <- m:
	default:
		c.wg.Go(func() {
			_ = c.send(ctx, channel.Outbound{ChannelID: chatID, Text: "Too many messages are waiting; this one was not taken. Please send it again later."}, "")
		})
	}
}

// serveChat answers one chat's messages in order. A message whose run stops to
// wait for an approval no longer holds the next one back: it finishes, and
// replies, on its own.
func (c *Channel) serveChat(ctx context.Context, q <-chan *tgMessage) {
	for {
		select {
		case <-ctx.Done():
			return
		case m := <-q:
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
				channel.Guard(c.bus, "telegram", func() { c.handleInboundAs(ctx, m, corr) })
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
	first = !r.isPark
	if first {
		r.isPark = true
		close(r.parked)
	}
	return r.chatID, first
}
