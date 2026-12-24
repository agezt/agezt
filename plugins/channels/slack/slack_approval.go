// SPDX-License-Identifier: MIT

package slack

import (
	"context"

	"github.com/agezt/agezt/kernel/channel"
)

// pieceMax is how much of a request one message shows; Slack limits the length of
// a block without saying where for this one, and gives 3000 for others.
const pieceMax = 2900

// SetApprovers implements channel.ApprovalAsker.
func (c *Channel) SetApprovers(ids []string) { c.approvers = ids }

// AskApproval implements channel.ApprovalAsker. The text goes in a preformatted
// block, which Slack shows as it is written; in ordinary text it would turn some
// of it into links, names and pictures.
func (c *Channel) AskApproval(ctx context.Context, who, text, code string, mayGrant bool) error {
	dm, err := c.openDM(ctx, who)
	if err != nil {
		return err
	}
	for _, piece := range channel.ApprovalPieces(text, pieceMax) {
		err := c.callAPI(ctx, "chat.postMessage", map[string]any{
			"channel": dm, "text": "Approval needed", // for the notification
			"unfurl_links": false, "unfurl_media": false,
			"blocks": []any{map[string]any{"type": "rich_text", "elements": []any{
				map[string]any{"type": "rich_text_preformatted", "elements": []any{
					map[string]any{"type": "text", "text": piece},
				}},
			}}},
		}, nil)
		if err != nil {
			return err
		}
	}
	if err := c.postMessage(ctx, dm, "", channel.ApprovalHow(code, mayGrant)); err != nil {
		return err
	}
	c.emitOutbound(channel.Outbound{ChannelID: dm, Text: text, Priority: channel.PriorityNotify}, "")
	return nil
}

// EndApproval implements channel.ApprovalAsker.
func (c *Channel) EndApproval(ctx context.Context, who, code, outcome string) error {
	dm, err := c.openDM(ctx, who)
	if err != nil {
		return err
	}
	return c.send(ctx, channel.Outbound{ChannelID: dm, Text: "Request " + code + ": " + outcome, Priority: channel.PriorityNotify}, "")
}

// openDM finds the direct message of this app with a person. Writing to the
// person's id instead can end up in another conversation, where no answer comes
// back from. It needs the im:write scope.
func (c *Channel) openDM(ctx context.Context, user string) (string, error) {
	var out struct {
		Channel struct {
			ID string `json:"id"`
		} `json:"channel"`
	}
	err := c.callAPI(ctx, "conversations.open", map[string]any{"users": user}, &out)
	return out.Channel.ID, err
}
