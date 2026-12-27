// SPDX-License-Identifier: MIT

package telegram

// Telegram outbound Send path: Send + send + fetchPhotoDataURL +
// tgMediaType. Carved out of telegram.go during the Day 188 god-file
// split so the main file can stay focused on Channel/Config types +
// lifecycle and the inbound file can stay focused on getUpdates +
// handleInbound.
// Public API unchanged.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/agezt/agezt/kernel/channel"
)

func (c *Channel) fetchPhotoDataURL(ctx context.Context, fileID string) (string, error) {
	path, data, err := c.fetchFile(ctx, fileID, tgPhotoMaxRaw)
	if err != nil {
		return "", err
	}
	return "data:" + tgMediaType(path) + ";base64," + base64.StdEncoding.EncodeToString(data), nil
}

// fetchFile downloads what a person sent, up to limit bytes, and returns it with its path
// at Telegram.
func (c *Channel) fetchFile(ctx context.Context, fileID string, limit int64) (string, []byte, error) {
	gf := fmt.Sprintf("%s/bot%s/getFile?file_id=%s", c.base, c.token, url.QueryEscape(fileID))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, gf, nil)
	if err != nil {
		return "", nil, c.scrubToken(err)
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return "", nil, c.scrubToken(err)
	}
	var gfResp struct {
		OK     bool `json:"ok"`
		Result struct {
			FilePath string `json:"file_path"`
		} `json:"result"`
	}
	if err := func() error {
		defer resp.Body.Close()
		if resp.StatusCode/100 != 2 {
			return fmt.Errorf("telegram getFile: status %d", resp.StatusCode)
		}
		return json.NewDecoder(io.LimitReader(resp.Body, tgAPIMaxResponseBytes)).Decode(&gfResp)
	}(); err != nil {
		return "", nil, err
	}
	if !gfResp.OK || gfResp.Result.FilePath == "" {
		return "", nil, fmt.Errorf("telegram getFile: no file_path")
	}

	dl := fmt.Sprintf("%s/file/bot%s/%s", c.base, c.token, gfResp.Result.FilePath)
	dreq, err := http.NewRequestWithContext(ctx, http.MethodGet, dl, nil)
	if err != nil {
		return "", nil, c.scrubToken(err)
	}
	dresp, err := c.client.Do(dreq)
	if err != nil {
		return "", nil, c.scrubToken(err)
	}
	defer dresp.Body.Close()
	if dresp.StatusCode/100 != 2 {
		return "", nil, fmt.Errorf("telegram file download: status %d", dresp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(dresp.Body, limit+1))
	if err != nil {
		return "", nil, err
	}
	if len(data) == 0 {
		return "", nil, fmt.Errorf("telegram file download: empty")
	}
	if int64(len(data)) > limit {
		return "", nil, fmt.Errorf("telegram file exceeds %d bytes", limit)
	}
	return gfResp.Result.FilePath, data, nil
}

// tgMediaType maps a Telegram file_path extension to an image media type.
// Telegram photos are JPEG; stickers/other uploads may differ.
func tgMediaType(path string) string {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".png":
		return "image/png"
	case ".gif":
		return "image/gif"
	case ".webp":
		return "image/webp"
	case ".oga", ".ogg":
		return "audio/ogg"
	case ".mp3":
		return "audio/mpeg"
	case ".m4a":
		return "audio/mp4"
	case ".wav":
		return "audio/wav"
	default:
		return "image/jpeg"
	}
}

// Send implements channel.Channel (used by the Pulse→Telegram sink and any
// out-of-band sender). Journaled under no correlation.
func (c *Channel) Send(ctx context.Context, out channel.Outbound) error {
	return c.send(ctx, out, "")
}

// telegramMaxChars is Telegram's per-message limit (4096 UTF-16 code units).
// A longer sendMessage is rejected with 400, so a long answer is split into
// sequential messages rather than lost (M234).
const telegramMaxChars = 4096

// send POSTs sendMessage (chunked to the platform limit) and journals
// channel.outbound under corr.
func (c *Channel) send(ctx context.Context, out channel.Outbound, corr string) error {
	// An empty or whitespace-only message is rejected by Telegram (400
	// "message text is empty"). Treat it as a no-op rather than a failed send —
	// covers the Send path (Pulse, agt send) and whitespace-only agent answers
	// the inbound reply guard's exact-"" check would miss (M236).
	if strings.TrimSpace(out.Text) == "" && len(out.Attachments) == 0 {
		return nil
	}
	for _, chunk := range closeFences(channel.SplitText(out.Text, telegramMaxChars-len("```\n"))) {
		if strings.TrimSpace(chunk) == "" {
			continue
		}
		if err := c.sendText(ctx, out, chunk); err != nil {
			return err
		}
	}
	// Outbound media: voice clips, photos, files (M-multimodal).
	for _, att := range out.Attachments {
		if err := c.sendAttachment(ctx, out, att); err != nil {
			return err
		}
	}
	c.emitOutbound(out, corr)
	return nil
}

// sendAttachment uploads one media attachment via the matching Bot API method
// (sendVoice for OGG/Opus, sendAudio for other audio, sendPhoto for images,
// sendDocument otherwise) as multipart/form-data.

// sendText sends one message with its marks, or as it is when Telegram does not take
// them.
func (c *Channel) sendText(ctx context.Context, out channel.Outbound, text string) error {
	fields := map[string]any{"chat_id": out.ChannelID, "text": text}
	// Forum-topic reply (M885): message_thread_id routes the message into
	// the originating topic instead of the chat's General stream.
	if tid, err := strconv.ParseInt(out.ThreadID, 10, 64); err == nil {
		fields["message_thread_id"] = tid
	}
	if marked := toHTML(text); marked != text {
		fields["text"], fields["parse_mode"] = marked, "HTML"
		_, err := c.call(ctx, "sendMessage", fields)
		var no *refusal
		if !errors.As(err, &no) || no.status != http.StatusBadRequest {
			return err
		}
		fields["text"] = text
		delete(fields, "parse_mode")
	}
	_, err := c.call(ctx, "sendMessage", fields)
	return err
}
