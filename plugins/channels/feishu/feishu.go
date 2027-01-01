// SPDX-License-Identifier: MIT

package feishu

// Provenance: Feishu channel: types + lifecycle + receive + send + emit + helpers.
//             Code extracted from feishu.go during the Day-119 god-file split.
//             Public API unchanged.

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"io"
	"net/http"
	"reflect"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/channelhookapi"
	"github.com/agezt/agezt/kernel/httpserver"
	"github.com/agezt/agezt/kernel/platform/netout"
	"github.com/agezt/agezt/kernel/ulid"
)

const (
	// DefaultPath is the inbound event route Feishu should POST to.
	DefaultPath    = "/feishu"
	defaultAPIBase = "https://open.feishu.cn"
	maxBody        = 1 << 20
	feishuMaxChars = 4000
	dedupCapacity  = 2048
)

// Config configures the Feishu channel.
type Config struct {
	AppID       string // app id (fetches tenant_access_token)
	AppSecret   string // app secret
	VerifyToken string // event "token" (verifies inbound)
	DefaultChat string // chat_id for proactive briefs / agt send without a target
	Allowlist   channel.Allowlist
	Bus         *bus.Bus
	Handler     channel.InboundHandler
	Addr        string // optional host:port to serve the inbound webhook; blank = outbound-only
	Path        string // inbound route (default /feishu)
	APIBase     string // Feishu API base (default https://open.feishu.cn); overridable for tests
	HTTPClient  *http.Client
}

// Channel is the Feishu surface.
type Channel struct {
	cfg     Config
	path    string
	apiBase string
	client  *http.Client

	tmu      sync.Mutex
	token    string
	tokenExp time.Time

	dmu  sync.Mutex
	seen map[string]struct{}
	ring []string
	// work runs messages apart from the request or loop that received them.
	work channel.Dispatcher
}

// New constructs a Feishu channel, applying defaults.
func New(cfg Config) *Channel {
	// The contract and this member must agree on the body's shape: a contract
	// that mistyped a field stops the daemon HERE, instead of the door
	// measuring arriving bodies against a shape the member cannot hold.
	if err := channelhookapi.CheckShape(channelhookapi.MemberFeishu, reflect.TypeOf(feishuWebhook{})); err != nil {
		panic("channels/feishu: the contract and the plugin disagree: " + err.Error())
	}
	if cfg.Path == "" {
		cfg.Path = DefaultPath
	}
	base := strings.TrimRight(cfg.APIBase, "/")
	if base == "" {
		base = defaultAPIBase
	}
	client := cfg.HTTPClient
	if client == nil {
		client = netout.ChannelClient(30 * time.Second)
	}
	return &Channel{
		cfg:     cfg,
		path:    cfg.Path,
		apiBase: base,
		client:  client,
		seen:    make(map[string]struct{}, dedupCapacity),
	}
}

// Name implements channel.Channel.
func (c *Channel) Name() string { return "feishu" }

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

type inbound struct {
	Sender    string // open_id, the allowlist key
	ChatID    string // reply target
	Text      string
	ID        string // event/message id for dedup
	MessageID string // message_id, for the resources endpoint
	FileKey   string // image_key / file_key of an inbound media message
	MediaType string // "image" | "audio"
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
	// The token is INSIDE the body — the handshake's top-level "token", the
	// event's "header.token" — so it is read from the RAW bytes before the
	// body is decoded, and it is verified BEFORE the door: a body is only
	// measured by someone who proved they may send it.
	//
	// A body that is not JSON at all carries no token, so there is nothing to
	// verify, and the door is what refuses it ("bad json", the member's own
	// voice).
	tok, readable := feishuToken(body)
	if readable && !c.validToken(tok) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	// The door: the body's shape is named in the contract
	// (kernel/contract/channelhookapi) and measured HERE — after the token is
	// verified, and before the plugin reads the body and before any answer is
	// written. A mistyped field is refused with the operation registry's
	// words; the member keeps its own voice for a body that is not JSON at
	// all: "bad json", a NEW voice for this member — such a body used to be
	// answered 403, because it carried no token to verify.
	shape, _ := channelhookapi.Body(channelhookapi.MemberFeishu)
	var wh feishuWebhook
	if err := httpserver.CheckJSONBody(body, shape, channelhookapi.MemberFeishu, &wh); err != nil {
		httpserver.RefuseJSONBody(w, err, "bad json")
		return
	}
	// url_verification handshake: echo the challenge.
	if challenge, ok := urlVerification(wh); ok {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"challenge": challenge})
		return
	}
	m, _, ok := parseEvent(wh)
	taken := true
	if ok {
		taken = c.work.Do(r.Context(), c.job(m))
	}
	channel.Acknowledge(w, taken)
}

// validToken constant-time compares the event's "token" against the configured
// verification token. An empty configured token fails closed (no unverified
// inbound) — an operator who set an ADDR but skipped AGEZT_FEISHU_VERIFY_TOKEN
// must not end up accepting anonymous events.
func (c *Channel) validToken(tok string) bool {
	if c.cfg.VerifyToken == "" || tok == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(tok), []byte(c.cfg.VerifyToken)) == 1
}

// job is the work on one message.
func (c *Channel) job(m inbound) channel.Job {
	return channel.Job{
		Publisher: c.cfg.Bus,
		Channel:   c.Name(),
		Key:       m.ChatID + " " + m.Sender,
		Known:     c.cfg.Allowlist.Allows(m.Sender),
		Message:   m,
		Run:       func(ctx context.Context) { c.dispatch(ctx, m) },
	}
}

func (c *Channel) dispatch(ctx context.Context, m inbound) {
	if m.Sender == "" || (strings.TrimSpace(m.Text) == "" && m.FileKey == "") {
		return
	}
	allowed := c.cfg.Allowlist.Allows(m.Sender)
	if allowed && m.ID != "" && c.seenBefore(m.ID) {
		return
	}
	msg := channel.UnifiedMessage{
		ChannelKind:  "feishu",
		ChannelID:    m.ChatID,
		Sender:       m.Sender,
		Text:         m.Text,
		PlatformTSMS: time.Now().UnixMilli(),
	}
	corr := "chan-" + ulid.New()
	// Inbound media: fetch the message resource (allowlisted senders only) so an
	// image reaches a vision model and a voice clip is transcribed.
	if allowed && m.FileKey != "" {
		if du := c.fetchResource(ctx, m.MessageID, m.FileKey, m.MediaType); du != "" {
			if m.MediaType == "audio" {
				msg.Audio = []string{du}
			} else {
				msg.Images = []string{du}
			}
		}
	}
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
	channel.Deliver(ctx, corr, func() error {
		return c.Send(ctx, channel.Outbound{ChannelID: m.ChatID, Text: reply, Priority: channel.PriorityNotify})
	})
}

// Send posts out.Text to a Feishu chat (out.ChannelID, else the default chat).
