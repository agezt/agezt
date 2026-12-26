// SPDX-License-Identifier: MIT

package dingtalk

// Provenance: dingtalk_helpers.go: post + emitInbound + seenBefore + validSign +
//             safeReplyURL + parseInbound split off from dingtalk.go during the Day
//             211 god-file refactor (#142). Public API unchanged.

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/event"
)

func (c *Channel) post(ctx context.Context, url, text string) error {
	if url == "" {
		return fmt.Errorf("dingtalk: no reply URL")
	}
	payload := map[string]any{"msgtype": "text", "text": map[string]any{"content": text}}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	rawResp, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<10))
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("dingtalk: webhook returned status %d", resp.StatusCode)
	}
	if len(bytes.TrimSpace(rawResp)) > 0 {
		var api struct {
			ErrCode int    `json:"errcode"`
			ErrMsg  string `json:"errmsg"`
		}
		if json.Unmarshal(rawResp, &api) == nil && api.ErrCode != 0 {
			return fmt.Errorf("dingtalk: webhook failed (errcode %d): %s", api.ErrCode, api.ErrMsg)
		}
	}
	return nil
}

func (c *Channel) emitInbound(msg channel.UnifiedMessage, corr string, allowed bool) {
	if c.cfg.Bus == nil {
		return
	}
	_, _ = c.cfg.Bus.Publish(event.Spec{
		Subject:       "channel.inbound.dingtalk",
		Kind:          event.KindChannelInbound,
		Actor:         "channel-dingtalk",
		CorrelationID: corr,
		Payload: map[string]any{
			"channel_kind": "dingtalk", "channel_id": msg.ChannelID, "thread_id": msg.ThreadID,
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

// validSign verifies DingTalk's outgoing signature:
// sign = base64(HMAC-SHA256(secret, timestamp + "\n" + secret)). The timestamp
// must be within ±5 minutes of now (DingTalk's window) to block replay. An
// empty secret fails closed (no unsigned inbound).
func validSign(secret, timestamp, sign string) bool {
	if secret == "" || timestamp == "" || sign == "" {
		return false
	}
	ms, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil {
		return false
	}
	if d := time.Now().UnixMilli() - ms; d > 5*60*1000 || d < -5*60*1000 {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp + "\n" + secret))
	want := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	return subtle.ConstantTimeCompare([]byte(want), []byte(strings.TrimSpace(sign))) == 1
}

// safeReplyURL reports whether raw is a genuine DingTalk session webhook
// (https + a *.dingtalk.com host) — used to refuse SSRF to arbitrary hosts.
func safeReplyURL(raw string) bool {
	if raw == "" {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	return host == "oapi.dingtalk.com" || strings.HasSuffix(host, ".dingtalk.com")
}

// dingtalkBody is the DingTalk robot message the daemon reads: the message
// type, the text, who sent it, the message id and the session webhook to
// answer on.
//
// The shape is named in the contract (kernel/contract/channelhookapi), and the
// door measures an arriving body against it before the plugin reads it — so
// this type and the contract's schema must name the SAME fields with the SAME
// types. The member checks that when it is built.
type dingtalkBody struct {
	MsgType string `json:"msgtype"`
	Text    struct {
		Content string `json:"content"`
	} `json:"text"`
	SenderStaffID    string `json:"senderStaffId"`
	SenderNick       string `json:"senderNick"`
	MsgID            string `json:"msgId"`
	SessionWebhook   string `json:"sessionWebhook"`
	ConversationID   string `json:"conversationId"`
	ConversationType string `json:"conversationType"` // "1" private, "2" group
}

// parseInbound reads a DingTalk robot message: {msgtype, text:{content},
// senderStaffId, senderNick, msgId, sessionWebhook}.
//
// The body has already been measured against the contract's shape by the door
// — a mistyped field never reaches this function.
func parseInbound(d dingtalkBody) (inbound, bool) {
	if d.MsgType != "" && d.MsgType != "text" {
		return inbound{}, false
	}
	sender := d.SenderStaffID
	if sender == "" {
		sender = d.SenderNick
	}
	group := ""
	if d.ConversationType == "2" {
		group = d.ConversationID
	}
	return inbound{
		group:    group,
		sender:   sender,
		text:     strings.TrimSpace(d.Text.Content),
		id:       d.MsgID,
		replyURL: d.SessionWebhook,
	}, true
}
