// SPDX-License-Identifier: MIT

package wecom

// Provenance: WeCom channel: types + lifecycle + emit/dedup helpers. The meatiest
//             request-handling methods (handleInbound + dispatch) live in
//             wecom_message.go. Crypto helpers live in wecom_crypto.go; the outbound
//             send machinery lives in wecom_outbound.go. Code was originally split
//             from wecom.go during the Day-112 god-file split. Public API unchanged.

import (
	"context"
	"encoding/base64"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/channelhookapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/platform/netout"
)

const (
	// DefaultPath is the inbound callback route WeCom should POST to.
	DefaultPath    = "/wecom"
	defaultAPIBase = "https://qyapi.weixin.qq.com"
	maxBody        = 1 << 20
	wecomMaxChars  = 2000
	dedupCapacity  = 2048
)

// Config configures the WeCom channel.
type Config struct {
	CorpID     string // corp id
	CorpSecret string // app secret (fetches access_token)
	AgentID    string // app agent id
	Token      string // callback token (signature)
	AESKey     string // callback EncodingAESKey (43 chars)
	Allowlist  channel.Allowlist
	Bus        *bus.Bus
	Handler    channel.InboundHandler
	Addr       string // optional host:port to serve the inbound callback; blank = outbound-only
	Path       string // inbound route (default /wecom)
	APIBase    string // WeCom API base (default https://qyapi.weixin.qq.com); overridable for tests
	HTTPClient *http.Client
}

// Channel is the WeCom surface.
type Channel struct {
	cfg     Config
	path    string
	apiBase string
	aesKey  []byte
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

// New constructs a WeCom channel, applying defaults. AESKey decode errors leave
// aesKey nil; the channel then rejects inbound (outbound still works).
func New(cfg Config) *Channel {
	// This member reads an XML callback, not a JSON body: the contract must
	// not name one for it. A contract that grew a JSON body for WeCom would
	// stop the daemon HERE, instead of quietly measuring a body this member
	// never reads.
	if _, ok := channelhookapi.Body(channelhookapi.MemberWeCom); ok {
		panic("channels/wecom: the contract names a JSON body for a member that reads XML")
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
	var key []byte
	if cfg.AESKey != "" {
		if k, err := base64.StdEncoding.DecodeString(cfg.AESKey + "="); err == nil {
			key = k
		}
	}
	return &Channel{
		cfg:     cfg,
		path:    cfg.Path,
		apiBase: base,
		aesKey:  key,
		client:  client,
		seen:    make(map[string]struct{}, dedupCapacity),
	}
}

// Name implements channel.Channel.
func (c *Channel) Name() string { return "wecom" }

// Start serves the inbound callback when an Addr is set; otherwise blocks.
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

// Handler exposes the inbound callback handler (for embedding in a shared mux).
func (c *Channel) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc(c.path, c.handleInbound)
	return mux
}

type inbound struct {
	Sender    string // FromUserName, the allowlist key
	Text      string
	ID        string // MsgId for dedup
	MediaID   string // MediaId of an inbound image/voice message
	MediaType string // "image" | "audio"
}

// Send delivers out.Text to a WeCom user (out.ChannelID) via the app message API.

func (c *Channel) emitInbound(msg channel.UnifiedMessage, corr string, allowed bool) {
	if c.cfg.Bus == nil {
		return
	}
	_, _ = c.cfg.Bus.Publish(event.Spec{
		Subject:       "channel.inbound.wecom",
		Kind:          event.KindChannelInbound,
		Actor:         "channel-wecom",
		CorrelationID: corr,
		Payload: map[string]any{
			"channel_kind": "wecom", "channel_id": msg.ChannelID,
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

// ---- WXBizMsgCrypt -------------------------------------------------------

// signature is the WeCom message signature: sha1 of the sorted concatenation of
// token, timestamp, nonce and the encrypted payload.
