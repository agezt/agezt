// SPDX-License-Identifier: MIT

package onebot

// Provenance: OneBot channel: Config + Channel + New + Name + Start + Handler +
//             receive + Send + emit + splitTarget. Code extracted from onebot.go
//             during the Day-137 god-file split. Public API unchanged.

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"time"

	"encoding/json"
	"net/http"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/channelhookapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/httpserver"
	"github.com/agezt/agezt/kernel/netguard"
	"github.com/agezt/agezt/kernel/platform/netout"
	"github.com/agezt/agezt/kernel/ulid"
)

const (
	maxBody       = 1 << 20
	obMaxChars    = 4000
	dedupCapacity = 2048
)

// Config configures a OneBot channel.
type Config struct {
	Kind        string // "qq" or "wechat" (channel name only)
	APIBase     string // gateway HTTP API base, e.g. http://localhost:5700
	AccessToken string // optional bearer token for the gateway API + inbound
	Secret      string // optional HMAC-SHA1 secret verifying inbound X-Signature
	Allowlist   channel.Allowlist
	Bus         *bus.Bus
	Handler     channel.InboundHandler
	Addr        string // optional host:port to serve the inbound webhook; blank = outbound-only
	Path        string // inbound route (default /<kind>)
	HTTPClient  *http.Client
}

// Channel is the OneBot surface.
type Channel struct {
	cfg     Config
	path    string
	apiBase string
	client  *http.Client
	// mediaClient fetches attacker-supplied CQ media URLs. It is SSRF-guarded
	// (blocks loopback/private/link-local/metadata, re-validates every redirect
	// hop) because, unlike apiBase, the URL comes straight from an inbound message.
	mediaClient *http.Client

	dmu  sync.Mutex
	seen map[string]struct{}
	ring []string
	// work runs messages apart from the request or loop that received them.
	work channel.Dispatcher
}

// New constructs a OneBot channel, applying defaults.
func New(cfg Config) *Channel {
	// The contract and this member must agree on the body's shape: a contract
	// that mistyped a field stops the daemon HERE, instead of the door
	// measuring arriving bodies against a shape the member cannot hold.
	if err := channelhookapi.CheckShape(channelhookapi.MemberOneBot, reflect.TypeOf(onebotBody{})); err != nil {
		panic("channels/onebot: the contract and the plugin disagree: " + err.Error())
	}
	cfg.Kind = strings.TrimSpace(strings.ToLower(cfg.Kind))
	if cfg.Kind == "" {
		cfg.Kind = "qq"
	}
	if cfg.Path == "" {
		cfg.Path = "/" + cfg.Kind
	}
	client := cfg.HTTPClient
	if client == nil {
		client = netout.ChannelClient(30 * time.Second)
	}
	return &Channel{
		cfg:         cfg,
		path:        cfg.Path,
		apiBase:     strings.TrimRight(cfg.APIBase, "/"),
		client:      client,
		mediaClient: netguard.New().HTTPClient(30 * time.Second),
		seen:        make(map[string]struct{}, dedupCapacity),
	}
}

// Name implements channel.Channel.
func (c *Channel) Name() string { return c.cfg.Kind }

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
	Sender string // user_id, the allowlist key
	Target string // reply target: "private:<id>" or "group:<id>"
	Text   string
	ID     string // message_id for dedup
	Media  []obMedia
}

// obMedia is one inbound media segment extracted from CQ codes.
type obMedia struct {
	Kind string // "image" | "audio"
	URL  string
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
	if !validSignature(c.cfg.Secret, body, r.Header.Get("X-Signature")) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	// The door: the body's shape is named in the contract
	// (kernel/contract/channelhookapi) and measured HERE — after the
	// signature is verified, and before the plugin reads the body and before
	// any answer is written. A mistyped field is refused with the operation
	// registry's words; the member keeps its own voice for a body that is not
	// JSON at all: "bad json", a NEW voice for this member — such a body used
	// to be answered 200 and swallowed.
	shape, _ := channelhookapi.Body(channelhookapi.MemberOneBot)
	var b onebotBody
	if err := httpserver.CheckJSONBody(body, shape, channelhookapi.MemberOneBot, &b); err != nil {
		httpserver.RefuseJSONBody(w, err, "bad json")
		return
	}
	taken := true
	if m, ok := parseEvent(b); ok {
		taken = c.work.Do(r.Context(), c.job(m))
	}
	channel.Acknowledge(w, taken)
}

// job is the work on one message.
func (c *Channel) job(m inbound) channel.Job {
	return channel.Job{
		Publisher: c.cfg.Bus,
		Channel:   c.Name(),
		Key:       m.Target + " " + m.Sender,
		Known:     c.cfg.Allowlist.Allows(m.Sender),
		Message:   m,
		Run:       func(ctx context.Context) { c.dispatch(ctx, m) },
	}
}

func (c *Channel) dispatch(ctx context.Context, m inbound) {
	if m.Sender == "" || (strings.TrimSpace(m.Text) == "" && len(m.Media) == 0) {
		return
	}
	allowed := c.cfg.Allowlist.Allows(m.Sender)
	if allowed && m.ID != "" && c.seenBefore(m.ID) {
		return
	}
	msg := channel.UnifiedMessage{
		ChannelKind:  c.cfg.Kind,
		ChannelID:    m.Target,
		Sender:       m.Sender,
		Text:         m.Text,
		PlatformTSMS: time.Now().UnixMilli(),
	}
	corr := "chan-" + ulid.New()
	// Inbound media: fetch each CQ image/record URL (allowlisted senders only) so
	// images reach a vision model and voice clips are transcribed.
	if allowed {
		for _, md := range m.Media {
			if du := c.fetchMedia(ctx, md.URL); du != "" {
				if md.Kind == "audio" {
					msg.Audio = append(msg.Audio, du)
				} else {
					msg.Images = append(msg.Images, du)
				}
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
		return c.Send(ctx, channel.Outbound{ChannelID: m.Target, Text: reply, Priority: channel.PriorityNotify})
	})
}

// Send posts out.Text to a OneBot target via /send_msg. out.ChannelID is
// "private:<id>" or "group:<id>"; a bare id is treated as a private chat.
func (c *Channel) Send(ctx context.Context, out channel.Outbound) error {
	target := strings.TrimSpace(out.ChannelID)
	text := strings.TrimSpace(out.Text)
	if target == "" {
		return fmt.Errorf("%s: send requires a target (private:<id> or group:<id>)", c.cfg.Kind)
	}
	if text == "" {
		return nil
	}
	if c.apiBase == "" {
		return fmt.Errorf("%s: gateway API base not configured", c.cfg.Kind)
	}
	mtype, id := splitTarget(target)
	for _, chunk := range channel.SplitText(text, obMaxChars) {
		if err := c.sendOne(ctx, mtype, id, chunk); err != nil {
			return err
		}
	}
	if c.cfg.Bus != nil {
		chat, corr := channel.ExchangeOf(ctx, target)
		_, _ = c.cfg.Bus.Publish(event.Spec{
			Subject: "channel.outbound." + c.cfg.Kind, Kind: event.KindChannelOutbound, Actor: "channel-" + c.cfg.Kind,
			CorrelationID: corr,
			Payload:       map[string]any{"channel_kind": c.cfg.Kind, "channel_id": chat, "text": text},
		})
	}
	return nil
}

func (c *Channel) sendOne(ctx context.Context, mtype, id, text string) error {
	payload := map[string]any{"message_type": mtype, "message": text}
	// Numeric ids (QQ) go as int64; non-numeric ids (some WeChat gateways) as string.
	var idVal any = id
	if n, err := strconv.ParseInt(id, 10, 64); err == nil {
		idVal = n
	}
	if mtype == "group" {
		payload["group_id"] = idVal
	} else {
		payload["user_id"] = idVal
	}
	raw, _ := json.Marshal(payload)
	url := c.apiBase + "/send_msg"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if c.cfg.AccessToken != "" {
		req.Header.Set("Authorization", "Bearer "+c.cfg.AccessToken)
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	rawResp, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<10))
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("%s: gateway returned status %d", c.cfg.Kind, resp.StatusCode)
	}
	if len(bytes.TrimSpace(rawResp)) > 0 {
		var api struct {
			Status  string `json:"status"`
			RetCode int    `json:"retcode"`
		}
		// "async" (retcode 1) means taken in and sent later: no failure.
		if json.Unmarshal(rawResp, &api) == nil && api.Status != "async" && (api.Status == "failed" || api.RetCode != 0) {
			return fmt.Errorf("%s: gateway send failed (retcode %d)", c.cfg.Kind, api.RetCode)
		}
	}
	return nil
}

func (c *Channel) emitInbound(msg channel.UnifiedMessage, corr string, allowed bool) {
	if c.cfg.Bus == nil {
		return
	}
	_, _ = c.cfg.Bus.Publish(event.Spec{
		Subject:       "channel.inbound." + c.cfg.Kind,
		Kind:          event.KindChannelInbound,
		Actor:         "channel-" + c.cfg.Kind,
		CorrelationID: corr,
		Payload: map[string]any{
			"channel_kind": c.cfg.Kind, "channel_id": msg.ChannelID,
			"sender": msg.Sender, "text": msg.Text, "allowed": allowed,
		},
	})
}

func (c *Channel) seenBefore(id string) bool {
	c.dmu.Lock()
	defer c.dmu.Unlock()
	if _, ok := c.seen[id]; ok {
		return true
	}
	c.seen[id] = struct{}{}
	c.ring = append(c.ring, id)
	if len(c.ring) > dedupCapacity {
		old := c.ring[0]
		c.ring = c.ring[1:]
		delete(c.seen, old)
	}
	return false
}

// ---- wire shapes ---------------------------------------------------------

func splitTarget(target string) (mtype, id string) {
	if i := strings.IndexByte(target, ':'); i >= 0 {
		t := target[:i]
		if t == "group" || t == "private" {
			return t, target[i+1:]
		}
	}
	return "private", target
}

// validSignature checks X-Signature = "sha1=" + hex(HMAC-SHA1(secret, body)).
// An empty secret fails closed (no unsigned inbound) — the factory gates the
// listener on the ADDR, not on the secret.
