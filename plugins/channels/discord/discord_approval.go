// SPDX-License-Identifier: MIT

package discord

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/ulid"
)

// askedOf is one approver's copy of a request, askedIn the message with its buttons.
type (
	askedOf struct{ who, code string }
	askedIn struct{ channelID, messageID string }
)

const (
	styleGray  = 2
	styleGreen = 3
	styleRed   = 4

	noEmbeds = 4 // a preview would fetch the address somebody is asked about
	labelMax = 80
	// pieceMax leaves room for the code block around each piece.
	pieceMax = discordMaxChars - 100
	// pressTimeout is under the three seconds Discord waits for an answer.
	pressTimeout = 2500 * time.Millisecond
)

func button(style int, label, id string, disabled bool) map[string]any {
	if r := []rune(label); len(r) > labelMax {
		label = string(r[:labelMax])
	}
	return map[string]any{"type": 2, "style": style, "label": label, "custom_id": id, "disabled": disabled}
}

func buttons(row ...map[string]any) []any {
	return []any{map[string]any{"type": 1, "components": row}}
}

// settled replaces the buttons of a request that needs no answer any more.
func settled(outcome string) []any {
	return buttons(button(styleGray, outcome, "settled", true))
}

// SetApprovers implements channel.ApprovalAsker.
func (c *Channel) SetApprovers(ids []string) { c.approvers = ids }

// AskApproval implements channel.ApprovalAsker with buttons in a direct message.
func (c *Channel) AskApproval(ctx context.Context, who, text, code string, mayGrant bool) error {
	c.mu.Lock()
	delete(c.asked, askedOf{who, code}) // the code may have been used before
	c.mu.Unlock()
	var dm discordSent
	if err := c.call(ctx, http.MethodPost, "/users/@me/channels", map[string]any{"recipient_id": who}, &dm); err != nil {
		return err
	}
	row := []map[string]any{button(styleRed, "Deny", "no "+code, false)}
	if mayGrant {
		row = append([]map[string]any{button(styleGreen, "Approve once", "yes "+code, false)}, row...)
	}
	// In a code block Discord shows everything as it is. Only backquotes could end
	// it, so an invisible character keeps them apart.
	pieces := channel.ApprovalPieces(strings.ReplaceAll(text, "`", "`\u200b"), pieceMax)
	for i, piece := range pieces {
		fields := map[string]any{
			"content": "```\n" + piece + "\n```", "flags": noEmbeds,
			"allowed_mentions": map[string]any{"parse": []string{}},
		}
		if i == len(pieces)-1 {
			fields["components"] = buttons(row...)
		}
		var sent discordSent
		if err := c.call(ctx, http.MethodPost, "/channels/"+dm.ID+"/messages", fields, &sent); err != nil {
			return err
		}
		if i == len(pieces)-1 {
			c.mu.Lock()
			c.asked[askedOf{who, code}] = askedIn{dm.ID, sent.ID}
			c.mu.Unlock()
		}
	}
	c.emitOutbound(channel.Outbound{ChannelID: dm.ID, Text: text, Priority: channel.PriorityNotify}, "")
	return nil
}

// EndApproval implements channel.ApprovalAsker: the buttons give way to the outcome.
func (c *Channel) EndApproval(ctx context.Context, who, code, outcome string) error {
	c.mu.Lock()
	in, ok := c.asked[askedOf{who, code}]
	delete(c.asked, askedOf{who, code})
	c.mu.Unlock()
	if !ok {
		return nil
	}
	return c.call(ctx, http.MethodPatch, "/channels/"+in.channelID+"/messages/"+in.messageID, map[string]any{"components": settled(outcome)}, nil)
}

// handlePress takes the button of a request. Only an approver may answer, on their
// own copy in the direct message; a button from before a restart answers nothing,
// since its code may belong to another request by now.
func (c *Channel) handlePress(w http.ResponseWriter, in discordInteraction) {
	if in.Data == nil || in.Message == nil || in.Member != nil || in.User == nil || c.handler == nil ||
		!channel.IsApprovalAnswer(in.Data.CustomID) || !slices.Contains(c.approvers, in.User.ID) {
		writeJSON(w, ephemeral("not authorized"))
		return
	}
	_, code, _ := strings.Cut(in.Data.CustomID, " ")
	key := askedOf{in.User.ID, code}
	c.mu.Lock()
	asked, waiting := c.asked[key]
	c.mu.Unlock()
	if !waiting {
		// Settled, from before a restart, or pressed before the request was noted.
		writeJSON(w, ephemeral("This request is not waiting for you. If it was only just sent, press again."))
		return
	}
	if asked.messageID != in.Message.ID {
		update(w, in, "No longer waiting")
		return
	}
	msg := channel.UnifiedMessage{ChannelKind: "discord", ChannelID: in.ChannelID, Sender: in.User.ID, Text: in.Data.CustomID}
	corr := "chan-" + ulid.New()
	c.emitInbound(msg, corr, true)
	ctx, cancel := context.WithTimeout(c.baseCtx, pressTimeout)
	defer cancel()
	rep, err := c.handler(ctx, msg, corr)
	if err != nil {
		rep.Text = "That did not work: " + err.Error()
	}
	if rep.Text != channel.ApprovalGranted && rep.Text != channel.ApprovalDenied {
		writeJSON(w, ephemeral(rep.Text))
		return
	}
	c.mu.Lock()
	delete(c.asked, key)
	c.mu.Unlock()
	update(w, in, rep.Text)
}

// update writes the outcome in place of the pressed button. The text goes back as
// it was: Discord does not say that it stays when it is left out.
func update(w http.ResponseWriter, in discordInteraction, outcome string) {
	writeJSON(w, map[string]any{"type": responseUpdate, "data": map[string]any{
		"content": in.Message.Content, "flags": noEmbeds, "components": settled(outcome),
	}})
}

// call sends one request as the bot and reads the answer into out, if any.
func (c *Channel) call(ctx context.Context, method, path string, fields, out any) error {
	body, err := json.Marshal(fields)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bot "+c.token)
	resp, err := c.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxBody))
	if err != nil {
		return err
	}
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("discord: status %d", resp.StatusCode)
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(raw, out)
}
