package matrix

// Provenance: SPDX-License-Identifier: MIT Matrix channel: types + lifecycle +
//             receive path (const block + Config + Channel + New + Name + whoamiResp
//             + syncResp + roomEvent + Start + dispatchable +
//             resolveWhoami + prime + sync + handleInbound). The send path (Send +
//             send + fetchMXC) lives in matrix_send.go. Extracted from matrix.go
//             during the Day-208 god-file split. Public API unchanged.

import (
	"context"
	"errors"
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

// matrixSyncMaxBytes bounds a /sync JSON response so a buggy, compromised, or
// MITM'd homeserver can't stream an unbounded body and OOM the daemon. The sync
// is filtered to a small per-room timeline (see syncFilter), so 8 MiB is far
// above any legitimate incremental batch. Mirrors every other HTTP response cap.
const matrixSyncMaxBytes = 8 << 20

// matrixMaxChars chunks an outbound message. Matrix caps a single event's total
// size at ~64 KiB on most homeservers; 32 KiB of body leaves ample headroom for
// the JSON envelope, and a longer answer is split rather than rejected.
const matrixMaxChars = 32 << 10

// syncFilter bounds each /sync: only m.room.message timeline events, capped per
// room, and no presence/account spam. URL-encoded into the sync request so even
// the initial full sync stays small.
const syncFilter = `{"room":{"timeline":{"limit":20,"types":["m.room.message"]},` +
	`"ephemeral":{"types":[]},"account_data":{"types":[]}},` +
	`"presence":{"types":[]},"account_data":{"types":[]}}`

// Config constructs a Channel.
type Config struct {
	Homeserver      string // base URL, e.g. https://matrix.org (no trailing /_matrix)
	Token           string // access token (operator-provisioned bot account)
	Allowlist       channel.Allowlist
	Bus             *bus.Bus
	Handler         channel.InboundHandler
	HTTPClient      *http.Client
	PollTimeoutSecs int // /sync long-poll seconds; default 30
}

// Channel is the Matrix channel.
type Channel struct {
	base     string
	token    string
	client   *http.Client
	allow    channel.Allowlist
	bus      *bus.Bus
	handler  channel.InboundHandler
	pollSecs int

	userID string // the bot's own MXID, resolved at Start; own events are skipped
	since  string // /sync next_batch cursor
	// work runs messages apart from the request or loop that received them.
	work     channel.Dispatcher
	approval approvalRooms
}

// New builds a Channel from cfg.
func New(cfg Config) *Channel {
	client := cfg.HTTPClient
	if client == nil {
		// Timeout must exceed the long-poll window so /sync isn't cut off mid-poll.
		client = netout.OperatorClient(60 * time.Second)
	}
	poll := cfg.PollTimeoutSecs
	if poll <= 0 {
		poll = 30
	}
	return &Channel{
		base:     strings.TrimRight(cfg.Homeserver, "/"),
		token:    cfg.Token,
		client:   client,
		allow:    cfg.Allowlist,
		bus:      cfg.Bus,
		handler:  cfg.Handler,
		pollSecs: poll,
	}
}

// Name implements channel.Channel.
func (c *Channel) Name() string { return "matrix" }

// --- Client-Server API wire shapes (only the fields we use) ----------------

type whoamiResp struct {
	UserID string `json:"user_id"`
}

type syncResp struct {
	NextBatch string `json:"next_batch"`
	Rooms     struct {
		Join map[string]struct {
			Timeline struct {
				Events []roomEvent `json:"events"`
			} `json:"timeline"`
		} `json:"join"`
	} `json:"rooms"`
}

type roomEvent struct {
	Type    string `json:"type"`
	Sender  string `json:"sender"`
	EventID string `json:"event_id"`
	TS      int64  `json:"origin_server_ts"`
	Content struct {
		MsgType string `json:"msgtype"`
		Body    string `json:"body"`
		URL     string `json:"url"` // mxc:// URI for m.image/m.audio/m.video/m.file
		Info    struct {
			MimeType string `json:"mimetype"`
		} `json:"info"`
	} `json:"content"`
}

const firstPause = 2 * time.Second

// Start implements channel.Channel: resolve the bot's own MXID, prime the sync
// cursor (skipping backlog so a restart doesn't replay old messages), then
// long-poll /sync until ctx is cancelled. Per-iteration errors back off briefly
// and retry; ctx cancellation ends the loop cleanly.
func (c *Channel) Start(ctx context.Context) error {
	defer channel.StartWork(ctx, &c.work, c.job)()
	pause := firstPause
	wait := func() { // after a failure, longer each time
		select {
		case <-ctx.Done():
		case <-time.After(pause):
		}
		pause = min(2*pause, 30*time.Second)
	}
	// First the bot's own MXID, so that it never answers its own messages: an
	// allowlisted room would loop for ever. Then the cursor: an initial /sync gives
	// next_batch, and its timeline is the backlog, which is not handled.
	for {
		err := c.resolveWhoami(ctx)
		if err == nil {
			err = c.prime(ctx)
		}
		channel.ReportAttempt(ctx, err)
		if ctx.Err() != nil {
			return nil
		}
		if err == nil {
			break
		}
		wait()
	}

	for {
		if ctx.Err() != nil {
			return nil
		}
		batch, err := c.sync(ctx)
		channel.ReportAttempt(ctx, err)
		if err != nil {
			wait()
			continue
		}
		pause = firstPause
		for roomID, room := range batch.Rooms.Join {
			for _, ev := range room.Timeline.Events {
				if !c.dispatchable(ev) {
					continue
				}
				c.work.Wait(ctx, c.job(written{roomID, ev}))
			}
		}
		if batch.NextBatch != "" {
			c.since = batch.NextBatch
		}
	}
}

// written is a message and the room it was written in.
type written struct {
	Room  string
	Event roomEvent
}

// job is the work on one message.
func (c *Channel) job(m written) channel.Job {
	return channel.Job{
		Publisher: c.bus,
		Channel:   "matrix",
		Key:       m.Room + " " + m.Event.Sender,
		Known:     c.allow.Allows(m.Room) || c.mayAnswer(m.Event),
		Text:      textOf(m.Event),
		Message:   m,
		Run:       func(ctx context.Context) { c.handleInbound(ctx, m.Room, m.Event) },
	}
}

// dispatchable reports whether a timeline event is an inbound message we handle
// (text, or an image/voice with a downloadable mxc:// URI) from someone other
// than the bot itself.
func (c *Channel) dispatchable(ev roomEvent) bool {
	if ev.Type != "m.room.message" || ev.Sender == c.userID {
		return false
	}
	switch ev.Content.MsgType {
	case "m.text":
		return strings.TrimSpace(ev.Content.Body) != ""
	case "m.image", "m.audio", "m.video":
		return strings.HasPrefix(ev.Content.URL, "mxc://")
	}
	return false
}

// resolveWhoami fetches the bot's own MXID.
func (c *Channel) resolveWhoami(ctx context.Context) error {
	var out whoamiResp
	if err := c.getJSON(ctx, "/_matrix/client/v3/account/whoami", &out); err != nil {
		return err
	}
	if out.UserID == "" {
		return errors.New("empty user_id")
	}
	c.userID = out.UserID
	return nil
}

// prime does one /sync to capture next_batch without processing the backlog.
func (c *Channel) prime(ctx context.Context) error {
	q := url.Values{}
	q.Set("timeout", "0")
	q.Set("filter", syncFilter)
	var out syncResp
	if err := c.getJSON(ctx, "/_matrix/client/v3/sync?"+q.Encode(), &out); err != nil {
		return err
	}
	if out.NextBatch == "" {
		return errors.New("empty next_batch")
	}
	c.since = out.NextBatch
	return nil
}

// sync performs one long-poll /sync from the current cursor.
func (c *Channel) sync(ctx context.Context) (*syncResp, error) {
	q := url.Values{}
	q.Set("timeout", fmt.Sprintf("%d", c.pollSecs*1000))
	q.Set("filter", syncFilter)
	if c.since != "" {
		q.Set("since", c.since)
	}
	var out syncResp
	if err := c.getJSON(ctx, "/_matrix/client/v3/sync?"+q.Encode(), &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// handleInbound normalizes one message, enforces the allowlist, runs the
// handler, and replies. All steps journaled so `agt why` can reconstruct it.
func (c *Channel) handleInbound(ctx context.Context, roomID string, ev roomEvent) {
	msg := channel.UnifiedMessage{
		ChannelKind:  "matrix",
		ChannelID:    roomID,
		Sender:       ev.Sender,
		Text:         textOf(ev),
		PlatformTSMS: ev.TS,
		PlatformMeta: map[string]string{"event_id": ev.EventID},
	}
	corr := "chan-" + ulid.New()
	answer := c.answersHere(ctx, roomID, ev)
	msg.Public = !answer // any other room may have more people in it
	allowed := answer || c.allow.Allows(roomID)
	// Inbound media: download the mxc:// content (allowlisted rooms only — never
	// dereference media from an unauthorized room) so an image reaches a vision
	// model and a voice clip is transcribed by the ambient STT path.
	if allowed && strings.HasPrefix(ev.Content.URL, "mxc://") {
		if du := c.fetchMXC(ctx, ev.Content.URL, ev.Content.Info.MimeType); du != "" {
			if ev.Content.MsgType == "m.audio" {
				msg.Audio = []string{du}
			} else {
				msg.Images = []string{du}
			}
		}
	}
	c.emitInbound(msg, corr, allowed)

	if !allowed {
		// Fail-closed: a non-allowlisted room cannot drive the agent. Tell it once
		// so it isn't a silent black hole.
		_ = c.send(ctx, channel.Outbound{ChannelID: roomID, Text: "not authorized"}, "")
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
	if reply == "" && len(rep.Attachments) == 0 {
		return
	}
	channel.Deliver(ctx, corr, func() error {
		return c.send(ctx, channel.Outbound{ChannelID: roomID, Text: reply, Attachments: rep.Attachments, Priority: channel.PriorityNotify}, corr)
	})
}
