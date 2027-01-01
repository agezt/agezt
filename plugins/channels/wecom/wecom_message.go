// SPDX-License-Identifier: MIT

package wecom

// wecom_message.go owns the request-handling side of the WeCom channel:
// handleInbound (HTTP → parsed inbound) and dispatch (parsed inbound →
// kernel bus + sender reply). Types + lifecycle (New / Start / Handler /
// emitInbound / seenBefore) live in wecom.go; crypto helpers live in
// wecom_crypto.go.

import (
	"context"
	"crypto/subtle"
	"encoding/xml"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/ulid"
)

func (c *Channel) handleInbound(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	sig, timestamp, nonce := q.Get("msg_signature"), q.Get("timestamp"), q.Get("nonce")

	// Fail closed on an unconfigured callback token: `signature` below is a plain
	// SHA-1 over the sorted (token, timestamp, nonce, payload) tuple, so an empty
	// token makes the expected digest attacker-computable and the comparison
	// below a no-op. (Decryption is a second gate, not this one.) A missing
	// msg_signature is already rejected by that comparison once a token is set.
	if c.cfg.Token == "" {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	// GET: URL verification — decrypt echostr and echo the plaintext.
	if r.Method == http.MethodGet {
		echo := q.Get("echostr")
		if signature(c.cfg.Token, timestamp, nonce, echo) != sig {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		msg, _, err := c.decrypt(echo)
		if err != nil {
			http.Error(w, "bad echostr", http.StatusBadRequest)
			return
		}
		_, _ = w.Write(msg)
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
	var env struct {
		Encrypt string `xml:"Encrypt"`
	}
	if err := xml.Unmarshal(body, &env); err != nil || env.Encrypt == "" {
		http.Error(w, "bad body", http.StatusBadRequest)
		return
	}
	if signature(c.cfg.Token, timestamp, nonce, env.Encrypt) != sig {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	plain, receiveID, err := c.decrypt(env.Encrypt)
	if err != nil {
		http.Error(w, "decrypt failed", http.StatusBadRequest)
		return
	}
	// The trailing receive_id must equal our corp id (WXBizMsgCrypt spec) — guards
	// against payloads encrypted for a different corp being replayed at us.
	if c.cfg.CorpID != "" && subtle.ConstantTimeCompare([]byte(receiveID), []byte(c.cfg.CorpID)) != 1 {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	taken := true
	if m, ok := parseMessage(plain); ok {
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
		Text:      m.Text,
		Message:   m,
		Run:       func(ctx context.Context) { c.dispatch(ctx, m) },
	}
}

func (c *Channel) dispatch(ctx context.Context, m inbound) {
	if m.Sender == "" || (strings.TrimSpace(m.Text) == "" && m.MediaID == "") {
		return
	}
	allowed := c.cfg.Allowlist.Allows(m.Sender)
	if allowed && m.ID != "" && c.seenBefore(m.ID) {
		return
	}
	msg := channel.UnifiedMessage{
		ChannelKind:  "wecom",
		ChannelID:    m.Sender,
		Sender:       m.Sender,
		Text:         m.Text,
		PlatformTSMS: time.Now().UnixMilli(),
	}
	corr := "chan-" + ulid.New()
	// Inbound media: fetch by media id (allowlisted senders only) so an image
	// reaches a vision model and a voice clip is transcribed.
	if allowed && m.MediaID != "" {
		if du := c.fetchMedia(ctx, m.MediaID, m.MediaType); du != "" {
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
		return c.Send(ctx, channel.Outbound{ChannelID: m.Sender, Text: reply, Priority: channel.PriorityNotify})
	})
}
