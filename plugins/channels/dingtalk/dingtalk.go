// SPDX-License-Identifier: MIT

package dingtalk

// Package documentation lives in doc.go.

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"reflect"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/channelhookapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/httpserver"
	"github.com/agezt/agezt/kernel/platform/netout"
	"github.com/agezt/agezt/kernel/ulid"
)

const (
	// DefaultPath is the inbound webhook route DingTalk should POST to.
	DefaultPath   = "/dingtalk"
	maxBody       = 1 << 20
	dtMaxChars    = 4000
	dedupCapacity = 2048
)

// Config configures the DingTalk channel.
type Config struct {
	WebhookURL string // custom-robot webhook URL for outbound briefs / agt send
	Secret     string // robot secret; verifies inbound timestamp+sign
	Allowlist  channel.Allowlist
	Bus        *bus.Bus
	Handler    channel.InboundHandler
	Addr       string // optional host:port to serve the inbound webhook; blank = outbound-only
	Path       string // inbound route (default /dingtalk)
	HTTPClient *http.Client
}

// Channel is the DingTalk surface.
type Channel struct {
	cfg    Config
	path   string
	client *http.Client

	dmu  sync.Mutex
	seen map[string]struct{}
	ring []string
	// work runs messages apart from the request or loop that received them.
	work channel.Dispatcher
}

// New constructs a DingTalk channel, applying defaults.
func New(cfg Config) *Channel {
	// The contract and this member must agree on the body's shape: a contract
	// that mistyped a field stops the daemon HERE, instead of the door
	// measuring arriving bodies against a shape the member cannot hold.
	if err := channelhookapi.CheckShape(channelhookapi.MemberDingTalk, reflect.TypeOf(dingtalkBody{})); err != nil {
		panic("channels/dingtalk: the contract and the plugin disagree: " + err.Error())
	}
	if cfg.Path == "" {
		cfg.Path = DefaultPath
	}
	client := cfg.HTTPClient
	if client == nil {
		client = netout.ChannelClient(30 * time.Second)
	}
	return &Channel{
		cfg:    cfg,
		path:   cfg.Path,
		client: client,
		seen:   make(map[string]struct{}, dedupCapacity),
	}
}

// Name implements channel.Channel.
func (c *Channel) Name() string { return "dingtalk" }

// Start serves the inbound webhook when an Addr is set; otherwise blocks.
func (c *Channel) Start(ctx context.Context) error {
	defer channel.StartWork(ctx, &c.work, c.job)()
	if c.cfg.Addr == "" {
		<-ctx.Done()
		return nil
	}
	mux := http.NewServeMux()
	mux.HandleFunc(c.path, c.handleInbound)
	srv := &http.Server{
		Addr:              c.cfg.Addr,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	go func() {
		<-ctx.Done()
		shutCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutCtx)
	}()
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		return err
	}
	return nil
}

// Handler exposes the inbound webhook handler (for embedding in a shared mux).
func (c *Channel) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc(c.path, c.handleInbound)
	return mux
}

// inbound is one normalized inbound DingTalk message.
type inbound struct {
	Sender   string // senderStaffId (fallback senderNick), the allowlist key
	Text     string
	ID       string // msgId for dedup
	ReplyURL string // sessionWebhook to reply to
	// Group is the Group it was written in, "" for a private chat: what a person says privately
	// must not become context for a reply in a Group.
	Group string
}

func (c *Channel) handleInbound(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBody))
	if err != nil {
		http.Error(w, "bad body", http.StatusBadRequest)
		return
	}
	if !validSign(c.cfg.Secret, r.Header.Get("timestamp"), r.Header.Get("sign")) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	// The body's shape is named in the contract (kernel/contract/channelhookapi)
	// and measured here, before the plugin reads it: a mistyped field is
	// refused with the operation registry's words, in the plugin's own plain
	// text. The signature is checked FIRST — a body is only read by someone
	// who proved they may send it — and the refusal comes BEFORE any answer,
	// so a body that does not fit the contract never gets a 200.
	//
	// "bad json" is NEW to this member: DingTalk used to answer 200 to a body
	// it could not read, and swallowed it.
	shape, _ := channelhookapi.Body(channelhookapi.MemberDingTalk)
	var b dingtalkBody
	if err := httpserver.CheckJSONBody(body, shape, channelhookapi.MemberDingTalk, &b); err != nil {
		httpserver.RefuseJSONBody(w, err, "bad json")
		return
	}
	taken := true
	if m, ok := parseInbound(b); ok {
		taken = c.work.Do(r.Context(), c.job(m))
	}
	channel.Acknowledge(w, taken)
}

// job is the work on one message.
func (c *Channel) job(m inbound) channel.Job {
	return channel.Job{
		Publisher: c.cfg.Bus,
		Channel:   c.Name(),
		Key:       m.Sender,
		Known:     c.cfg.Allowlist.Allows(m.Sender),
		Message:   m,
		Run:       func(ctx context.Context) { c.dispatch(ctx, m) },
	}
}

func (c *Channel) dispatch(ctx context.Context, m inbound) {
	if m.Sender == "" || strings.TrimSpace(m.Text) == "" {
		return
	}
	allowed := c.cfg.Allowlist.Allows(m.Sender)
	if allowed && m.ID != "" && c.seenBefore(m.ID) {
		return
	}
	msg := channel.UnifiedMessage{
		ChannelKind:  "dingtalk",
		ChannelID:    m.Sender,
		ThreadID:     m.Group,
		Sender:       m.Sender,
		Text:         m.Text,
		PlatformTSMS: time.Now().UnixMilli(),
	}
	corr := "chan-" + ulid.New()
	c.emitInbound(msg, corr, allowed)
	if !allowed || c.cfg.Handler == nil {
		return
	}
	ctx = channel.WithExchange(ctx, msg, corr)
	rep, err := c.cfg.Handler(ctx, msg, corr)
	if err != nil {
		rep = channel.Reply{Text: "sorry — that failed: " + err.Error()}
	}
	reply := rep.Text
	if reply == "" {
		return
	}
	// Reply to the per-message sessionWebhook only when it's a genuine DingTalk
	// URL (guards against a forged inbound pointing us at an attacker/internal
	// host — SSRF); otherwise fall back to the trusted configured robot webhook.
	target := c.cfg.WebhookURL
	if safeReplyURL(m.ReplyURL) {
		target = m.ReplyURL
	}
	channel.Deliver(ctx, corr, func() error { return c.sendTo(ctx, target, m.Sender, reply) })
}

// Send posts out.Text to the custom-robot webhook (proactive briefs / agt send).
func (c *Channel) Send(ctx context.Context, out channel.Outbound) error {
	text := strings.TrimSpace(out.Text)
	if text == "" {
		return nil
	}
	if c.cfg.WebhookURL == "" {
		return fmt.Errorf("dingtalk: robot webhook URL not configured")
	}
	return c.sendTo(ctx, c.cfg.WebhookURL, out.ChannelID, text)
}

// sendTo posts text to one webhook URL and journals it under chatID.
func (c *Channel) sendTo(ctx context.Context, url, chatID, text string) error {
	for _, chunk := range channel.SplitText(text, dtMaxChars) {
		if err := c.post(ctx, url, chunk); err != nil {
			return err
		}
	}
	if c.cfg.Bus != nil {
		chat, corr := channel.ExchangeOf(ctx, chatID)
		_, _ = c.cfg.Bus.Publish(event.Spec{
			Subject: "channel.outbound.dingtalk", Kind: event.KindChannelOutbound, Actor: "channel-dingtalk",
			CorrelationID: corr,
			Payload:       map[string]any{"channel_kind": "dingtalk", "channel_id": chat, "thread_id": channel.ExchangeThread(ctx), "text": text},
		})
	}
	return nil
}
