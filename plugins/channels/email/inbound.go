// SPDX-License-Identifier: MIT

package email

// Provenance: Email channel: inbound lifecycle (startInbound + prime + poll +
//             dispatch + emit + seenBefore) + mail parsing (parseMail + extractText
//             + decodeBody). Code extracted from inbound.go during the Day-125
//             god-file split. Public API unchanged.

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/ulid"
)

const (
	inboxPollDefault = 60 * time.Second
	maxInboxBytes    = 1 << 20  // how much of a message is read as text
	maxMailBytes     = 30 << 20 // a bigger one is not fetched
	maxHeldBytes     = 64 << 20 // about how much mail is held at a time
	dedupCap         = 2048
)

// inboundMail is one fetched message, normalized.
type inboundMail struct {
	From      string // bare sender address (allowlist + reply target)
	Subject   string
	Body      string
	MessageID string
	Automatic bool   // an out-of-office note or the like
	Raw       []byte // all of it, which is what a signature covers
}

// startInbound polls the configured mailbox until ctx is cancelled. Returns
// immediately (caller falls back to blocking) when no inbox is configured.
func (c *Channel) startInbound(ctx context.Context) bool {
	if c.inboxAddr == "" || c.handler == nil {
		return false
	}
	// Until the backlog is noted nothing is fetched: it would be taken for new mail.
	primed := c.prime(ctx) == nil
	t := time.NewTicker(c.pollEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return true
		case <-t.C:
			if c.held.Load() > maxHeldBytes {
				continue // earlier mail waits behind a long run; take no more yet
			}
			if !primed {
				primed = c.prime(ctx) == nil
				continue
			}
			mails, err := c.poll(ctx)
			c.report(ctx, err)
			if err != nil {
				continue // retry next tick
			}
			for _, m := range mails {
				if !c.verify || !c.allow.Allows(m.From) {
					m.Raw = nil // it is not going to be checked
				}
				c.work.Wait(ctx, c.job(m))
			}
		}
	}
}

// job is the work on one mail. It is held from now on.
func (c *Channel) job(m inboundMail) channel.Job {
	c.held.Add(int64(len(m.Raw)))
	return channel.Job{
		Publisher: c.bus,
		Channel:   "email",
		Key:       m.From,
		Known:     c.allow.Allows(m.From),
		Message:   m,
		Run:       func(ctx context.Context) { c.dispatchInbound(ctx, m) },
	}
}

// report passes on how a visit to the mailbox went. A server may repeat the password
// in its refusal.
func (c *Channel) report(ctx context.Context, err error) {
	if err != nil && c.inboxPass != "" {
		if msg := err.Error(); strings.Contains(msg, c.inboxPass) {
			err = errors.New(strings.ReplaceAll(msg, c.inboxPass, "<redacted>"))
		}
	}
	channel.ReportAttempt(ctx, err)
}

func (c *Channel) prime(ctx context.Context) error {
	if c.inboxProto == "pop3" {
		// Record the UIDLs already present so only mail arriving from now on is read.
		uidls, err := c.popUIDLs(ctx)
		c.report(ctx, err)
		if err == nil {
			c.smu.Lock()
			for _, u := range uidls {
				c.seen[u] = struct{}{}
			}
			c.smu.Unlock()
		}
		return err
	}
	return nil // IMAP: SEARCH UNSEEN + \Seen marking is the cursor
}

func (c *Channel) poll(ctx context.Context) ([]inboundMail, error) {
	if c.inboxProto == "pop3" {
		return c.pollPOP3(ctx)
	}
	return c.pollIMAP(ctx)
}

func (c *Channel) dispatchInbound(ctx context.Context, m inboundMail) {
	release := sync.OnceFunc(func() { c.held.Add(-int64(len(m.Raw))); m.Raw = nil })
	defer release()
	if m.From == "" || strings.TrimSpace(m.Body) == "" && strings.TrimSpace(m.Subject) == "" {
		return
	}
	text := m.Subject
	if strings.TrimSpace(m.Body) != "" {
		if text != "" {
			text += "\n\n"
		}
		text += m.Body
	}
	msg := channel.UnifiedMessage{
		ChannelKind:  "email",
		ChannelID:    m.From,
		Sender:       m.From,
		Text:         text,
		PlatformTSMS: time.Now().UnixMilli(),
	}
	corr := "chan-" + ulid.New()
	allowed := c.allow.Allows(m.From)
	if !allowed {
		c.emitInbound(msg, corr, "", "sender not allowed")
		return
	}
	if c.verify && !channel.Begun(ctx) { // what had begun was checked
		r := c.checkSender(ctx, m)
		release() // the run may take long
		if r != nil && ctx.Err() != nil && channel.StillKept(ctx) {
			return // AGEZT stops; it is checked at the next start
		}
		if r != nil {
			c.emitInbound(msg, corr, "", "sender not verified: "+r.Error())
			if !m.Automatic {
				c.tellRefused(ctx, m.From, r)
			}
			return
		}
	}
	ref := mailRef(m)        // only now: anybody can write an id that somebody else is about to use
	if !channel.Begun(ctx) { // otherwise it is this mail that is in the journal
		if again, err := c.actedOn(ref); err != nil {
			c.emitInbound(msg, corr, "", "not known whether it came before: "+err.Error())
			return
		} else if again {
			return
		}
	}
	if m.Automatic {
		c.emitInbound(msg, corr, ref, "sent by a machine")
		return
	}
	channel.Begin(ctx)
	c.emitInbound(msg, corr, ref, "")
	ctx = channel.WithExchange(ctx, msg, corr)
	rep, err := c.handler(ctx, msg, corr)
	if err != nil {
		rep = channel.Reply{Text: "sorry — that failed: " + err.Error()}
	}
	if strings.TrimSpace(rep.Text) == "" {
		return
	}
	// Reply over SMTP to the sender (who is allowlisted). Subject threads as Re:.
	channel.Deliver(ctx, corr, func() error {
		return c.Send(ctx, channel.Outbound{
			ChannelID: m.From,
			Text:      rep.Text,
			Priority:  channel.PriorityNotify,
		})
	})
}

// emitInbound journals a message; ref is its mailRef once the sender is known, and
// refused says why it goes no further, or is empty.
func (c *Channel) emitInbound(msg channel.UnifiedMessage, corr, ref, refused string) {
	if c.bus == nil {
		return
	}
	payload := map[string]any{
		"channel_kind": "email", "channel_id": msg.ChannelID,
		"sender": msg.Sender, "text": msg.Text, "allowed": refused == "",
	}
	if refused != "" {
		payload["reason"] = refused
	}
	if ref != "" {
		payload["mail_ref"] = ref
	}
	_, _ = c.bus.Publish(event.Spec{
		Subject:       "channel.inbound.email",
		Kind:          event.KindChannelInbound,
		Actor:         "channel-email",
		CorrelationID: corr,
		Payload:       payload,
	})
}

func (c *Channel) seenBefore(id string) bool {
	c.smu.Lock()
	defer c.smu.Unlock()
	if _, ok := c.seen[id]; ok {
		return true
	}
	c.seen[id] = struct{}{}
	c.ring = append(c.ring, id)
	if len(c.ring) > dedupCap {
		old := c.ring[0]
		c.ring = c.ring[1:]
		delete(c.seen, old)
	}
	return false
}

// takeBySize picks, from the front, the messages to fetch now by their sizes, and
// those that are too big to be fetched at all. At least one is picked if any can be.
func takeBySize(sizes []int64) (take, tooBig []int) {
	var total int64
	for i, n := range sizes {
		if n > maxMailBytes {
			tooBig = append(tooBig, i)
			continue
		}
		if total += n; total > maxHeldBytes && len(take) > 0 {
			break
		}
		take = append(take, i)
	}
	return take, tooBig
}

// --- IMAP -----------------------------------------------------------------
