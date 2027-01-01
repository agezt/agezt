// SPDX-License-Identifier: MIT

package signal

// Package documentation lives in doc.go.

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/platform/netout"
	"github.com/agezt/agezt/kernel/ulid"
)

// signalReceiveMaxBytes bounds a /v1/receive JSON response so a buggy or MITM'd
// API server can't stream an unbounded body and OOM the daemon. A drained queue
// of text envelopes is tiny; 8 MiB is far above any legitimate batch. Mirrors
// every other HTTP response cap in the channel set.
const signalReceiveMaxBytes = 8 << 20

// signalMaxChars chunks an outbound message. Signal carries large messages fine,
// but a very long agent answer is split into readable parts rather than sent as
// one wall of text; 2000 chars per part is a comfortable, conservative size.
const signalMaxChars = 2000

// signalMinPollInterval floors the poll rate. signal-cli-rest-api honours
// ?timeout= and blocks for it, so a healthy server already paces us; this only
// kicks in if a server returns empty immediately (older/misconfigured), so we
// never busy-spin and hammer the local API.
const signalMinPollInterval = time.Second

// Config constructs a Channel.
type Config struct {
	APIURL          string // signal-cli-rest-api base URL, e.g. http://127.0.0.1:8080
	Number          string // the registered Signal number this bot is, E.164 (+1…)
	Token           string // optional bearer token (a reverse proxy fronting the API)
	Allowlist       channel.Allowlist
	Bus             *bus.Bus
	Handler         channel.InboundHandler
	HTTPClient      *http.Client
	PollTimeoutSecs int // /v1/receive long-poll seconds; default 10
}

// Channel is the Signal channel.
type Channel struct {
	base     string
	number   string
	token    string
	client   *http.Client
	allow    channel.Allowlist
	bus      *bus.Bus
	handler  channel.InboundHandler
	pollSecs int
	// work runs messages apart from the request or loop that received them.
	work channel.Dispatcher
}

// New builds a Channel from cfg.
func New(cfg Config) *Channel {
	client := cfg.HTTPClient
	poll := cfg.PollTimeoutSecs
	if poll <= 0 {
		poll = 10
	}
	if client == nil {
		// Timeout must exceed the long-poll window so /v1/receive isn't cut off
		// mid-poll (poll seconds + a margin for the round trip).
		client = netout.ChannelClient(time.Duration(poll+30) * time.Second)
	}
	return &Channel{
		base:     strings.TrimRight(cfg.APIURL, "/"),
		number:   strings.TrimSpace(cfg.Number),
		token:    cfg.Token,
		client:   client,
		allow:    cfg.Allowlist,
		bus:      cfg.Bus,
		handler:  cfg.Handler,
		pollSecs: poll,
	}
}

// Name implements channel.Channel.
func (c *Channel) Name() string { return "signal" }

// --- signal-cli-rest-api wire shapes (only the fields we use) --------------

// envelope is one received message. signal-cli-rest-api returns an array of
// these from GET /v1/receive/{number}; we read the source and the text body.
type envelope struct {
	Envelope struct {
		Source      string `json:"source"`
		Timestamp   int64  `json:"timestamp"`
		DataMessage struct {
			Message   string `json:"message"`
			Timestamp int64  `json:"timestamp"`
			GroupInfo struct {
				GroupID string `json:"groupId"`
			} `json:"groupInfo"`
		} `json:"dataMessage"`
	} `json:"envelope"`
}

// Start implements channel.Channel: long-poll /v1/receive until ctx is
// cancelled. Per-iteration errors back off briefly and retry; ctx cancellation
// ends the loop cleanly. signal-cli-rest-api drains the queue on each receive, so
// no cursor is needed — every message is returned exactly once.
func (c *Channel) Start(ctx context.Context) error {
	defer channel.StartWork(ctx, &c.work, c.job)()
	for {
		if ctx.Err() != nil {
			return nil
		}
		start := time.Now()
		msgs, err := c.receive(ctx)
		channel.ReportAttempt(ctx, err)
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(2 * time.Second):
			}
			continue
		}
		for _, ev := range msgs {
			if !c.dispatchable(ev) {
				continue
			}
			c.work.Wait(ctx, c.job(ev))
		}
		// If the server returned an empty batch faster than the floor (i.e. it
		// did not honour ?timeout), pace the next poll so we never busy-spin.
		// When it blocked for the timeout, or there were messages to drain, this
		// is a no-op and we poll again immediately.
		if len(msgs) == 0 {
			if rem := signalMinPollInterval - time.Since(start); rem > 0 {
				select {
				case <-ctx.Done():
					return nil
				case <-time.After(rem):
				}
			}
		}
	}
}

// dispatchable reports whether an envelope is an inbound text message from
// someone other than this account itself.
func (c *Channel) dispatchable(ev envelope) bool {
	return strings.TrimSpace(ev.Envelope.DataMessage.Message) != "" &&
		ev.Envelope.Source != "" &&
		ev.Envelope.Source != c.number
}

// receive performs one long-poll GET /v1/receive/{number}.
func (c *Channel) receive(ctx context.Context) ([]envelope, error) {
	q := url.Values{}
	q.Set("timeout", fmt.Sprintf("%d", c.pollSecs))
	path := "/v1/receive/" + url.PathEscape(c.number) + "?" + q.Encode()
	var out []envelope
	if err := c.getJSON(ctx, path, &out); err != nil {
		return nil, err
	}
	return out, nil
}

// job is the work on one message.
func (c *Channel) job(ev envelope) channel.Job {
	return channel.Job{
		Publisher: c.bus,
		Channel:   "signal",
		Key:       ev.Envelope.Source,
		Known:     c.allow.Allows(ev.Envelope.Source),
		Text:      ev.Envelope.DataMessage.Message,
		Message:   ev,
		Run:       func(ctx context.Context) { c.handleInbound(ctx, ev) },
	}
}

// handleInbound normalizes one message, enforces the allowlist, runs the
// handler, and replies. All steps journaled so `agt why` can reconstruct it.
func (c *Channel) handleInbound(ctx context.Context, ev envelope) {
	sender := ev.Envelope.Source
	msg := channel.UnifiedMessage{
		ChannelKind:  "signal",
		ChannelID:    sender,                                    // reply goes back to the sender's number
		ThreadID:     ev.Envelope.DataMessage.GroupInfo.GroupID, // what is written in a group is no private word
		Sender:       sender,
		Text:         ev.Envelope.DataMessage.Message,
		PlatformTSMS: ev.Envelope.Timestamp,
	}
	corr := "chan-" + ulid.New()
	allowed := c.allow.Allows(sender)
	c.emitInbound(msg, corr, allowed)

	if !allowed {
		// Fail-closed: a non-allowlisted sender cannot drive the agent. Tell them
		// once so it isn't a silent black hole.
		_ = c.send(ctx, channel.Outbound{ChannelID: sender, Text: "not authorized"}, "")
		return
	}
	if c.handler == nil {
		return
	}
	rep, err := c.handler(ctx, msg, corr)
	if err != nil {
		rep = channel.Reply{Text: "sorry — that failed: " + err.Error()}
	}
	reply := rep.Text
	if reply == "" {
		return
	}
	channel.Deliver(ctx, corr, func() error {
		return c.send(ctx, channel.Outbound{ChannelID: sender, ThreadID: msg.ThreadID, Text: reply, Priority: channel.PriorityNotify}, corr)
	})
}

// Send implements channel.Channel (used by the Pulse→Signal sink and any
// out-of-band sender). Journaled under no correlation.
func (c *Channel) Send(ctx context.Context, out channel.Outbound) error {
	return c.send(ctx, out, "")
}
