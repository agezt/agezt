// SPDX-License-Identifier: MIT

package telegram

import (
	"context"
	"encoding/base64"
	"fmt"
	"slices"
	"strings"

	"github.com/agezt/agezt/kernel/channel"
)

// tgFileMax is the largest file that Telegram lets a bot download.
const tgFileMax = 20 << 20

// BindFiles sets where a file that a person sent is kept for the agent.
func (c *Channel) BindFiles(save func(name string, data []byte) (path string, err error)) {
	c.save = save
}

// takeDocument gives the agent a file from the chat. A picture sent as a file is shown to
// the model like a photo; any other file is kept in the workspace, and the message says
// where. What failed is said in the message too, so the agent can tell the person.
func (c *Channel) takeDocument(ctx context.Context, d *tgDocument, msg *channel.UnifiedMessage) {
	picture := slices.Contains([]string{"image/jpeg", "image/png", "image/gif", "image/webp"}, d.MimeType) && d.FileSize <= tgPhotoMaxRaw
	var note string
	switch path, err := "", error(nil); {
	case d.FileSize > tgFileMax:
		note = "The person attached a file of more than 20 MB. Telegram does not let a bot download it."
	case picture:
		var data []byte
		if _, data, err = c.fetchFile(ctx, d.FileID, tgPhotoMaxRaw); err != nil {
			note = "The person attached a picture, and it could not be downloaded."
			break
		}
		msg.Images = append(msg.Images, "data:"+d.MimeType+";base64,"+base64.StdEncoding.EncodeToString(data))
		return
	case c.save == nil:
		note = "The person attached a file that cannot be opened here."
	default:
		var data []byte
		if _, data, err = c.fetchFile(ctx, d.FileID, tgFileMax); err == nil {
			path, err = c.save(d.FileName, data)
		}
		if err != nil {
			note = "The person attached a file, and it could not be taken in."
			break
		}
		note = fmt.Sprintf("The person attached a file. It is in the workspace as %s (%d bytes).", path, len(data))
		if msg.Text == "" {
			note += " They did not say what to do with it."
		}
	}
	msg.Text = strings.TrimSpace(msg.Text + "\n\n[" + note + "]")
}
