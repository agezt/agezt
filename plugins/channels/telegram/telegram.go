// SPDX-License-Identifier: MIT

package telegram

// Provenance: Telegram channel: types + lifecycle + receive flow + Send dispatcher +
//             emit helpers. Code extracted from telegram.go during the Day-95
//             god-file split. Public API unchanged.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/platform/netout"
)

// DefaultBaseURL is the public Bot API root.
const DefaultBaseURL = "https://api.telegram.org"

// tgAPIMaxResponseBytes bounds a Telegram Bot API JSON response (getUpdates /
// getFile) so a buggy, compromised, or MITM'd endpoint can't stream an unbounded
// body and OOM the daemon. 8 MiB is far above any legitimate getUpdates batch.
// Mirrors the size cap every other HTTP response in the tree already carries; the
// photo download has its own (tgPhotoMaxRaw).
const tgAPIMaxResponseBytes = 8 << 20

// Config constructs a Channel.
type Config struct {
	Token           string
	BaseURL         string // default DefaultBaseURL; override for tests
	HTTPClient      *http.Client
	Allowlist       channel.Allowlist
	Bus             *bus.Bus
	Handler         channel.InboundHandler
	PollTimeoutSecs int // long-poll seconds; default 25
	// Approvers are the user ids that may answer approval requests, each in
	// their own private chat with the bot. Empty means nobody can from here.
	Approvers []string
}

// Channel is the Telegram channel.
type Channel struct {
	token    string
	base     string
	client   *http.Client
	allow    channel.Allowlist
	bus      *bus.Bus
	handler  channel.InboundHandler
	pollSecs int

	offset int64 // getUpdates offset (last processed update_id + 1)

	approvers map[string]bool
	answer    func(context.Context, channel.ApprovalAnswer) error
	stop      func(runID string) bool // ends a run; nil when nobody bound it
	// stopResumed ends the runs of a chat that a restart cut off and that go on; they are
	// not in running, because no message of this process waits for them.
	stopResumed func(chatID string) bool
	// save puts a file that a person sent into the agent's workspace and returns its path
	// there; nil when nobody bound it.
	save func(name string, data []byte) (path string, err error)

	queues  map[string]chan queued // per chat; only the poll loop touches it
	waiting *channel.Waiting       // the same messages, for after a restart
	tookUp  map[[2]int64]struct{}  // chat and id of the messages that waited at the last stop
	wg      sync.WaitGroup         // chat workers and button presses

	mu      sync.Mutex
	running map[string]*runningMsg // run id → its unfinished message
	prompts map[string]*openPrompt // approval id → what was sent
}

// New builds a Channel from cfg.
func New(cfg Config) *Channel {
	base := cfg.BaseURL
	if base == "" {
		base = DefaultBaseURL
	}
	client := cfg.HTTPClient
	if client == nil {
		// Timeout must exceed the long-poll window so getUpdates isn't
		// cut off mid-poll.
		client = netout.OperatorClient(60 * time.Second)
	}
	poll := cfg.PollTimeoutSecs
	if poll <= 0 {
		poll = 25
	}
	approvers := map[string]bool{}
	for _, id := range cfg.Approvers {
		approvers[id] = true
	}
	return &Channel{
		approvers: approvers,
		queues:    map[string]chan queued{},
		tookUp:    map[[2]int64]struct{}{},
		running:   map[string]*runningMsg{},
		prompts:   map[string]*openPrompt{},

		token:    cfg.Token,
		base:     base,
		client:   client,
		allow:    cfg.Allowlist,
		bus:      cfg.Bus,
		handler:  cfg.Handler,
		pollSecs: poll,
	}
}

// Name implements channel.Channel.
func (c *Channel) Name() string { return "telegram" }

// --- Bot API wire shapes (only the fields we use) -------------------------

type tgUpdate struct {
	UpdateID int64       `json:"update_id"`
	Message  *tgMessage  `json:"message"`
	Callback *tgCallback `json:"callback_query"`
}

type tgMessage struct {
	MessageID int64         `json:"message_id"`
	From      *tgUser       `json:"from"`
	Chat      tgChat        `json:"chat"`
	Date      int64         `json:"date"`
	Text      string        `json:"text"`
	Caption   string        `json:"caption"` // a photo's text rides here, not in Text
	Photo     []tgPhotoSize `json:"photo"`   // ascending sizes; the last is largest
	Voice     *tgVoice      `json:"voice"`   // a voice note (OGG/Opus) — auto-transcribed downstream
	// Forum-topic threading (M885): in a forum supergroup each topic carries
	// message_thread_id + is_topic_message. The flag matters — a plain REPLY in
	// a non-forum chat also sets message_thread_id, and treating that as a
	// conversation boundary would split ordinary chats.
	MessageThreadID int64       `json:"message_thread_id"`
	IsTopicMessage  bool        `json:"is_topic_message"`
	Document        *tgDocument `json:"document"`
	// What the agent cannot be given yet; the sender is told so.
	Video     json.RawMessage `json:"video"`
	VideoNote json.RawMessage `json:"video_note"`
	Audio     json.RawMessage `json:"audio"`
	Sticker   json.RawMessage `json:"sticker"`
	Location  json.RawMessage `json:"location"`
	Contact   json.RawMessage `json:"contact"`
}

// tgPhotoSize is one rendition of an inbound photo. Telegram sends several
// sizes; the agent wants the largest for the clearest vision input.
type tgPhotoSize struct {
	FileID   string `json:"file_id"`
	Width    int    `json:"width"`
	Height   int    `json:"height"`
	FileSize int    `json:"file_size"`
}

// tgVoice is an inbound Telegram voice note (OGG/Opus). Only the file_id is
// needed to resolve the bytes via getFile (mirrors a photo).
type tgVoice struct {
	FileID   string `json:"file_id"`
	Duration int    `json:"duration"`
	MimeType string `json:"mime_type"`
	FileSize int    `json:"file_size"`
}

// tgDocument is a file that a person sent as a file.
type tgDocument struct {
	FileID   string `json:"file_id"`
	FileName string `json:"file_name"`
	MimeType string `json:"mime_type"`
	FileSize int64  `json:"file_size"`
}

type tgUser struct {
	ID       int64  `json:"id"`
	Username string `json:"username"`
}

type tgChat struct {
	ID int64 `json:"id"`
}

type getUpdatesResp struct {
	OK          bool       `json:"ok"`
	Description string     `json:"description"`
	Result      []tgUpdate `json:"result"`
}

// Start implements channel.Channel: long-poll getUpdates until ctx is
// cancelled. Per-iteration errors back off briefly and retry (a flaky network
// shouldn't kill the channel); ctx cancellation ends the loop cleanly, after the
// messages in progress ended.
func (c *Channel) Start(ctx context.Context) error {
	defer c.wg.Wait()
	// The menu beside the text field. Only a help: without it the commands still work.
	c.wg.Go(func() {
		_, _ = c.call(ctx, "setMyCommands", map[string]any{"commands": []map[string]string{
			{"command": "stop", "description": "Stop what you are doing"},
			{"command": "new", "description": "Start a new conversation"},
			{"command": "help", "description": "What you can write here"},
		}})
	})
	c.waiting = channel.WaitingOf(ctx)
	c.takeUp(ctx)
	for {
		if err := ctx.Err(); err != nil {
			return nil
		}
		updates, err := c.getUpdates(ctx)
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
		for _, u := range updates {
			c.offset = u.UpdateID + 1
			if u.Callback != nil {
				c.wg.Go(func() {
					channel.Guard(c.bus, "telegram", func() { c.handleCallback(ctx, u.Callback) })
				})
				continue
			}
			if dispatchable(u.Message) {
				c.dispatch(ctx, u.Message)
			}
		}
	}
}

// dispatchable reports whether an inbound update carries content worth handling.
// A photo rides its text in Caption (not Text) and may have no text at all, so
// gating only on Text != "" silently dropped photo/caption-only messages before
// they reached handleInbound — killing the inbound-image path (M247) on the live
// poll loop, even though handleInbound fully supports it. (M476)
func dispatchable(m *tgMessage) bool {
	return m != nil && (m.Text != "" || m.Caption != "" || len(m.Photo) > 0 || m.Voice != nil || m.Document != nil || m.unreadable())
}

// unreadable reports content that the agent cannot be given.
func (m *tgMessage) unreadable() bool {
	for _, part := range []json.RawMessage{m.Video, m.VideoNote, m.Audio, m.Sticker, m.Location, m.Contact} {
		if len(part) > 0 && string(part) != "null" {
			return true
		}
	}
	return false
}

// scrubToken removes the bot token from an error message. http.Client.Do returns
// a *url.Error whose text embeds the full request URL, and the Telegram API puts
// the token in the URL path (/bot<token>/…) — so a transport failure (DNS,
// refused, timeout) would otherwise carry the secret into any log/journal that
// records the error. Applied at every Do() error return.
func (c *Channel) scrubToken(err error) error {
	if err == nil || c.token == "" {
		return err
	}
	var failed *url.Error
	if errors.As(err, &failed) && !strings.Contains(failed.Err.Error(), c.token) { // keep what went wrong
		return &url.Error{Op: failed.Op, URL: strings.ReplaceAll(failed.URL, c.token, "<redacted>"), Err: failed.Err}
	}
	if msg := err.Error(); strings.Contains(msg, c.token) {
		return errors.New(strings.ReplaceAll(msg, c.token, "<redacted>"))
	}
	return err
}
