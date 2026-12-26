// SPDX-License-Identifier: MIT

package matrix

// Provenance: Matrix channel: media attachment uploader (sendMedia). Code extracted
//             from matrix.go during the Day-111 god-file split. Public API
//             unchanged.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/ulid"
)

func (c *Channel) sendMedia(ctx context.Context, roomID string, att channel.Attachment) error {
	if len(att.Data) == 0 {
		return nil
	}
	fn := att.Filename
	if fn == "" {
		fn = "file"
	}
	// 1) upload bytes → mxc:// URI.
	up := fmt.Sprintf("%s/_matrix/media/v3/upload?filename=%s", c.base, url.QueryEscape(fn))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, up, bytes.NewReader(att.Data))
	if err != nil {
		return err
	}
	if att.MIME != "" {
		req.Header.Set("Content-Type", att.MIME)
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	resp, err := c.client.Do(req)
	if err != nil {
		return c.scrubToken(err)
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<10))
	resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("matrix media upload: status %d", resp.StatusCode)
	}
	var ur struct {
		ContentURI string `json:"content_uri"`
	}
	if err := json.Unmarshal(body, &ur); err != nil || ur.ContentURI == "" {
		return fmt.Errorf("matrix media upload: no content_uri")
	}
	// 2) post the typed message event.
	msgtype := "m.file"
	switch att.Kind {
	case "audio":
		msgtype = "m.audio"
	case "image":
		msgtype = "m.image"
	}
	return c.putMessage(ctx, roomID, map[string]any{
		"msgtype": msgtype,
		"body":    fn,
		"url":     ur.ContentURI,
		"info":    map[string]any{"mimetype": att.MIME, "size": len(att.Data)},
	})
}

// statusError is an answer of the homeserver that is not a success.
type statusError int

func (e statusError) Error() string { return fmt.Sprintf("status %d", int(e)) }

// putMessage writes one message into a room.
func (c *Channel) putMessage(ctx context.Context, roomID string, content map[string]any) error {
	// The transaction id makes a repeated PUT count once.
	err := c.call(ctx, http.MethodPut, fmt.Sprintf("/_matrix/client/v3/rooms/%s/send/m.room.message/%s",
		url.PathEscape(roomID), url.PathEscape(ulid.New())), content, nil)
	if err != nil {
		return fmt.Errorf("matrix send: %w", err)
	}
	return nil
}

// A homeserver that limits the rate says how long to wait. One call waits at most
// limitWaits in all, since others may be waiting for the sender; what is marked
// patient waits as long as its context lets it.
const limitWaits = 5 * time.Second

type patient struct{}

// call makes one request with a JSON body (nil for none) and reads the answer
// into out, if that is not nil. It waits and repeats when the server says that
// it is asked too often.
func (c *Channel) call(ctx context.Context, method, path string, in, out any) error {
	var body []byte
	if in != nil {
		var err error
		if body, err = json.Marshal(in); err != nil {
			return err
		}
	}
	left := limitWaits
	if ctx.Value(patient{}) != nil {
		left = askTime
	}
	const maxRateLimitRetries = 10
	for retries := 0; ; {
		req, err := http.NewRequestWithContext(ctx, method, c.base+path, bytes.NewReader(body))
		if err != nil {
			return err
		}
		if in != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		req.Header.Set("Authorization", "Bearer "+c.token)
		resp, err := c.client.Do(req)
		if err != nil {
			return c.scrubToken(err)
		}
		answer, err := io.ReadAll(io.LimitReader(resp.Body, matrixSyncMaxBytes))
		resp.Body.Close()
		if resp.StatusCode == http.StatusTooManyRequests && retries < maxRateLimitRetries {
			if wait := limitWait(resp.Header.Get("Retry-After"), answer); wait <= left {
				retries++
				left -= wait
				select {
				case <-ctx.Done():
					return ctx.Err()
				case <-time.After(wait):
				}
				continue
			}
		}
		if resp.StatusCode/100 != 2 {
			return statusError(resp.StatusCode)
		}
		if err != nil || out == nil {
			return err
		}
		return json.Unmarshal(answer, out)
	}
}

// limitWait reads how long to wait: seconds in the header, or milliseconds in the
// body from older servers.
func limitWait(header string, answer []byte) time.Duration {
	const maxWait = 24 * time.Hour
	if s, err := strconv.ParseInt(strings.TrimSpace(header), 10, 64); err == nil && s > 0 {
		if s >= int64(maxWait/time.Second) {
			return maxWait
		}
		return time.Duration(s) * time.Second
	}
	var old struct {
		MS int64 `json:"retry_after_ms"`
	}
	if json.Unmarshal(answer, &old) == nil && old.MS > 0 {
		if old.MS >= int64(maxWait/time.Millisecond) {
			return maxWait
		}
		return time.Duration(old.MS) * time.Millisecond
	}
	return time.Second
}

// getJSON issues an authenticated GET and decodes a size-bounded JSON body.
func (c *Channel) getJSON(ctx context.Context, path string, v any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.base+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	resp, err := c.client.Do(req)
	if err != nil {
		return c.scrubToken(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4<<10))
		return fmt.Errorf("status %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, matrixSyncMaxBytes)).Decode(v)
}

// scrubToken removes the access token from an error message — defense in depth in
// case a transport error ever embeds it (the token rides an Authorization header,
// not the URL, but redaction is cheap and the cost of a leaked token is not).
func (c *Channel) scrubToken(err error) error {
	if err == nil || c.token == "" {
		return err
	}
	if msg := err.Error(); strings.Contains(msg, c.token) {
		return errors.New(strings.ReplaceAll(msg, c.token, "<redacted>"))
	}
	return err
}

func (c *Channel) emitInbound(msg channel.UnifiedMessage, corr string, allowed bool) {
	if c.bus == nil {
		return
	}
	_, _ = c.bus.Publish(event.Spec{
		Subject:       "channel.inbound.matrix",
		Kind:          event.KindChannelInbound,
		Actor:         "channel-matrix",
		CorrelationID: corr,
		Payload: map[string]any{
			"channel_kind": msg.ChannelKind,
			"channel_id":   msg.ChannelID,
			"sender":       msg.Sender,
			"text":         msg.Text,
			"allowed":      allowed,
		},
	})
}

func (c *Channel) emitOutbound(out channel.Outbound, corr string) {
	if c.bus == nil {
		return
	}
	_, _ = c.bus.Publish(event.Spec{
		Subject:       "channel.outbound.matrix",
		Kind:          event.KindChannelOutbound,
		Actor:         "channel-matrix",
		CorrelationID: corr,
		Payload: map[string]any{
			"channel_kind": "matrix",
			"channel_id":   out.ChannelID,
			"text":         out.Text,
			"priority":     string(out.Priority),
		},
	})
}

// sendMedia uploads an attachment to the media repo, then posts an m.audio /
// m.image / m.file room event referencing the returned mxc:// URI.
// Extracted from matrix.go during the Day-208 god-file split.
// Public API unchanged.

// Send implements channel.Channel (used by the Pulse→Matrix sink and any
// out-of-band sender). Journaled under no correlation.
func (c *Channel) Send(ctx context.Context, out channel.Outbound) error {
	return c.send(ctx, out, "")
}

// send PUTs m.room.message (chunked to the platform limit) and journals
// channel.outbound under corr.
func (c *Channel) send(ctx context.Context, out channel.Outbound, corr string) error {
	if strings.TrimSpace(out.Text) == "" && len(out.Attachments) == 0 {
		return nil // empty/whitespace is a no-op, not a failed send
	}
	for _, chunk := range channel.SplitText(out.Text, matrixMaxChars) {
		if strings.TrimSpace(chunk) == "" {
			continue
		}
		if err := c.putMessage(ctx, out.ChannelID, map[string]any{"msgtype": "m.text", "body": chunk}); err != nil {
			return err
		}
	}
	for _, att := range out.Attachments {
		if err := c.sendMedia(ctx, out.ChannelID, att); err != nil {
			return err
		}
	}
	c.emitOutbound(out, corr)
	return nil
}

// fetchMXC downloads an mxc:// content URI from the media repo and returns it as
// an inline data: URL. Best-effort: returns "" on any failure. The mxc form is
// mxc://<server>/<mediaId>.
func (c *Channel) fetchMXC(ctx context.Context, mxc, mime string) string {
	rest, ok := strings.CutPrefix(mxc, "mxc://")
	if !ok {
		return ""
	}
	server, mediaID, ok := strings.Cut(rest, "/")
	if !ok || server == "" || mediaID == "" ||
		server == "." || server == ".." ||
		mediaID == "." || mediaID == ".." ||
		strings.Contains(mediaID, "/") {
		return ""
	}
	endpoint := fmt.Sprintf("%s/_matrix/media/v3/download/%s/%s",
		c.base, url.PathEscape(server), url.PathEscape(mediaID))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return ""
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	resp, err := c.client.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return ""
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20+1))
	if err != nil || len(data) == 0 || len(data) > 16<<20 {
		return ""
	}
	if mime == "" {
		mime = resp.Header.Get("Content-Type")
	}
	if mime == "" {
		mime = "application/octet-stream"
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}

// sendMedia uploads an attachment to the media repo, then posts an m.audio /
// m.image / m.file room event referencing the returned mxc:// URI.
