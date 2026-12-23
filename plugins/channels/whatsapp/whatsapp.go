// SPDX-License-Identifier: MIT

package whatsapp

// Package documentation lives in doc.go.

import (
	"context"
	"crypto/subtle"
	"io"
	"net/http"
	"reflect"
	"strings"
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
	// DefaultPath is the inbound route Meta calls (verification + deliveries).
	DefaultPath = "/whatsapp"
	// DefaultGraphBase is the Meta Graph API root for outbound sends.
	DefaultGraphBase = "https://graph.facebook.com/v21.0"
	// maxBody bounds an inbound request body.
	maxBody = 1 << 20
	// waMaxChars caps each outbound text message (WhatsApp allows 4096).
	waMaxChars = 4000
	// dedupCapacity bounds the replay-guard set of recently-seen message ids.
	dedupCapacity = 4096
)

// Config configures a WhatsApp Channel.
type Config struct {
	// Addr is the local address to serve the inbound route on, typically fronted
	// by a tunnel/reverse proxy. Empty → outbound-only.
	Addr string
	// Path is the inbound route; empty defaults to DefaultPath.
	Path string
	// VerifyToken is the secret echoed back during Meta's GET verification
	// handshake. Empty disables the handshake (returns 403).
	VerifyToken string
	// AppSecret signs inbound deliveries (X-Hub-Signature-256). Empty disables
	// inbound deliveries (fail closed — no unsigned commands).
	AppSecret string
	// AccessToken is the Bearer token for outbound Graph API sends.
	AccessToken string
	// PhoneNumberID is the WhatsApp business phone-number id outbound posts to.
	PhoneNumberID string
	// Allowlist gates which sender numbers may drive the agent.
	Allowlist channel.Allowlist
	// Bus journals channel.inbound/outbound events. May be nil.
	Bus *bus.Bus
	// Handler runs the agent for an inbound message. Required for inbound.
	Handler channel.InboundHandler
	// GraphBase overrides the Graph API root (tests point it at a mock). Empty →
	// DefaultGraphBase.
	GraphBase string
	// HTTPClient is used for outbound sends; nil → a 30s-timeout client.
	HTTPClient *http.Client
}

// Channel is the WhatsApp Cloud API messaging surface.
type Channel struct {
	addr        string
	path        string
	verifyToken string
	appSecret   string
	accessToken string
	phoneID     string
	allow       channel.Allowlist
	bus         *bus.Bus
	handler     channel.InboundHandler
	graphBase   string
	client      *http.Client
	dedup       *dedup
	// work runs messages apart from the request or loop that received them.
	work channel.Dispatcher
}

// New constructs a WhatsApp Channel from cfg.
func New(cfg Config) *Channel {
	// The contract and this member must agree on the body's shape: a contract
	// that mistyped a field stops the daemon HERE, instead of the door
	// measuring arriving bodies against a shape the member cannot hold.
	if err := channelhookapi.CheckShape(channelhookapi.MemberWhatsApp, reflect.TypeOf(waWebhook{})); err != nil {
		panic("channels/whatsapp: the contract and the plugin disagree: " + err.Error())
	}
	path := cfg.Path
	if path == "" {
		path = DefaultPath
	}
	client := cfg.HTTPClient
	if client == nil {
		client = netout.OperatorClient(30 * time.Second)
	}
	graphBase := strings.TrimRight(cfg.GraphBase, "/")
	if graphBase == "" {
		graphBase = DefaultGraphBase
	}
	return &Channel{
		addr:        cfg.Addr,
		path:        path,
		verifyToken: cfg.VerifyToken,
		appSecret:   cfg.AppSecret,
		accessToken: cfg.AccessToken,
		phoneID:     cfg.PhoneNumberID,
		allow:       cfg.Allowlist,
		bus:         cfg.Bus,
		handler:     cfg.Handler,
		graphBase:   graphBase,
		client:      client,
		dedup:       newDedup(dedupCapacity),
	}
}

// Name implements channel.Channel.
func (c *Channel) Name() string { return "whatsapp" }

// Handler exposes the inbound HTTP handler so the daemon (or a test) can mount it.
func (c *Channel) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc(c.path, c.handleInbound)
	return mux
}

// Start implements channel.Channel: serve the inbound endpoint on cfg.Addr until
// ctx is cancelled. Empty Addr → outbound-only (blocks until ctx is done).
func (c *Channel) Start(ctx context.Context) error {
	defer c.work.Start(ctx)()
	if c.addr == "" {
		<-ctx.Done()
		return nil
	}
	srv := &http.Server{
		Addr:              c.addr,
		Handler:           c.Handler(),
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

// --- inbound --------------------------------------------------------------

func (c *Channel) handleInbound(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		c.handleVerify(w, r)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBody))
	if err != nil {
		http.Error(w, "bad body", http.StatusBadRequest)
		return
	}
	if !c.verify(r.Header.Get("X-Hub-Signature-256"), body) {
		http.Error(w, "bad signature", http.StatusUnauthorized)
		return
	}

	var wh waWebhook
	// The body's shape is named in the contract (kernel/contract/channelhookapi)
	// and measured here, before the plugin reads it: a mistyped field is
	// refused with the operation registry's words, in the plugin's own plain
	// text. The signature is checked FIRST — a body is only read by someone
	// who proved they may send it.
	shape, _ := channelhookapi.Body(channelhookapi.MemberWhatsApp)
	if err := httpserver.CheckJSONBody(body, shape, channelhookapi.MemberWhatsApp, &wh); err != nil {
		httpserver.RefuseJSONBody(w, err, "bad json")
		return
	}
	// Acknowledge promptly (Meta retries on non-2xx / slow), then process each
	// text message. The dedup guard makes a retried delivery a no-op.
	taken := true
	for _, msg := range wh.messages() {
		taken = c.work.Do(r.Context(), channel.Job{Publisher: c.bus, Channel: c.Name(), Key: msg.from, Known: c.allow.Allows(msg.from), Text: msg.text, Run: func(ctx context.Context) { c.dispatch(ctx, msg) }}) && taken
	}
	channel.Acknowledge(w, taken)
}

// handleVerify answers Meta's GET subscription handshake: echo hub.challenge when
// hub.verify_token matches the configured token.
func (c *Channel) handleVerify(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if c.verifyToken != "" && q.Get("hub.mode") == "subscribe" &&
		subtle.ConstantTimeCompare([]byte(q.Get("hub.verify_token")), []byte(c.verifyToken)) == 1 {
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, q.Get("hub.challenge"))
		return
	}
	http.Error(w, "verification failed", http.StatusForbidden)
}

// dispatch runs one inbound text message through the allowlist + handler and sends
// the reply back via the Graph API.
func (c *Channel) dispatch(ctx context.Context, m inboundMsg) {
	if m.from == "" || (strings.TrimSpace(m.text) == "" && m.audioID == "" && m.imageID == "") {
		return
	}
	if m.id != "" && c.dedup.seenBefore(m.id) {
		return
	}
	msg := channel.UnifiedMessage{
		ChannelKind: "whatsapp",
		ChannelID:   m.from,
		Sender:      m.from,
		Text:        m.text,
	}
	corr := "chan-" + ulid.New()
	allowed := c.allow.Allows(m.from)
	// Inbound voice note: fetch the audio as a data: URL so the daemon can
	// transcribe it (auto-STT). Only for allowlisted senders — never dereference
	// a media id from an unauthorized sender.
	if allowed && m.audioID != "" {
		if du, err := c.fetchMediaDataURL(ctx, m.audioID); err == nil && du != "" {
			msg.Audio = []string{du}
		}
	}
	// Inbound image: fetch as a data: URL so a vision model can see it
	// (allowlisted senders only — never dereference an unauthorized media id).
	if allowed && m.imageID != "" {
		if du, err := c.fetchMediaDataURL(ctx, m.imageID); err == nil && du != "" {
			msg.Images = []string{du}
		}
	}
	c.emitInbound(msg, corr, allowed)
	if !allowed || c.handler == nil {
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
	if err := c.send(ctx, channel.Outbound{ChannelID: m.from, Text: reply, Attachments: rep.Attachments, Priority: channel.PriorityNotify}, corr); err != nil && c.bus != nil {
		_, _ = c.bus.Publish(event.Spec{
			Subject: "channel.error.whatsapp", Kind: event.KindChannelOutbound, Actor: "channel-whatsapp",
			CorrelationID: corr, Payload: map[string]any{"error": err.Error(), "channel_id": m.from},
		})
	}
}
