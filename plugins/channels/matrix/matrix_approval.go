// SPDX-License-Identifier: MIT

package matrix

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/channel"
)

const (
	// pieceMax is how much of a request one message shows. An event holds 64 KiB.
	pieceMax = 8000
	// askTime bounds what one approver's request may take, so that a slow server
	// does not hold back the next one.
	askTime = 2 * time.Minute
	// roomsData is where the bot's account keeps which room is whose.
	roomsData = "io.agezt.approval_rooms"
)

// approvalRooms are the rooms the bot made to ask each approver. Matrix has no
// direct messages, only rooms that are called so and that others may be let into;
// so the bot makes its own, where only it may invite, and looks who is there
// before it writes.
type approvalRooms struct {
	approvers []string

	opening sync.Mutex        // held while rooms are read, made and looked into
	mu      sync.Mutex        // guards the rest, and is never held during a request
	me      string            // the bot's user id; "" until loaded
	room    map[string]string // by approver
}

func (a *approvalRooms) of(who string) (room string, loaded bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.room[who], a.me != ""
}

// linked is the start of the links that Element shows as the name of a person or
// a room, also in plain text.
var linked = regexp.MustCompile(`(?i)(matrix)(\.to\b|:)`)

// SetApprovers implements channel.ApprovalAsker.
func (c *Channel) SetApprovers(ids []string) { c.approval.approvers = ids }

// AskApproval implements channel.ApprovalAsker. The text goes out plain, which
// clients show whole and as it is: a long line in a preformatted block would run
// out of view. Only links to people and rooms would be shown as a name, so their
// mark is spelled out, the way ApprovalText does it.
func (c *Channel) AskApproval(ctx context.Context, who, text, code string, mayGrant bool) error {
	ctx, cancel := context.WithTimeout(context.WithValue(ctx, patient{}, true), askTime)
	defer cancel()
	room, err := c.openRoom(ctx, who)
	if err != nil {
		return err
	}
	text = linked.ReplaceAllStringFunc(text, func(m string) string {
		at := len("matrix")
		return m[:at] + fmt.Sprintf(`\u{%x}`, m[at]) + m[at+1:]
	})
	for _, piece := range channel.ApprovalPieces(text, pieceMax) {
		if err := c.putMessage(ctx, room, map[string]any{
			"msgtype": "m.text", "body": piece, "m.mentions": map[string]any{"user_ids": []string{who}},
		}); err != nil {
			return err
		}
	}
	if err := c.putMessage(ctx, room, map[string]any{"msgtype": "m.text", "body": strings.TrimSpace(channel.ApprovalHow(code, mayGrant))}); err != nil {
		return err
	}
	c.emitOutbound(channel.Outbound{ChannelID: room, Text: text, Priority: channel.PriorityNotify}, "")
	return nil
}

// EndApproval implements channel.ApprovalAsker. Somebody who left the room is not
// called back for it.
func (c *Channel) EndApproval(ctx context.Context, who, code, outcome string) error {
	room, _ := c.approval.of(who)
	if room == "" {
		return nil
	}
	here, err := c.members(ctx, room)
	if is := here[who]; err != nil || is != "join" && is != "invite" {
		return err
	}
	return c.send(ctx, channel.Outbound{ChannelID: room, Text: "Request " + code + ": " + outcome, Priority: channel.PriorityNotify}, "")
}

// textOf is what a message says. An answer to a request, written as a reply, comes
// from older clients with the request in front, each line marked: that is left
// out. The queue and the handler must both read this, or one takes for an answer
// what the other gives to the agent.
func textOf(ev roomEvent) string {
	body := ev.Content.Body
	rest := body
	for strings.HasPrefix(rest, "> ") {
		_, rest, _ = strings.Cut(rest, "\n")
	}
	if channel.IsApprovalAnswer(rest) {
		return rest
	}
	return body
}

// mayAnswer says whether a message has the form of an answer and is from an
// approver. Where it was written is for answersHere.
func (c *Channel) mayAnswer(ev roomEvent) bool {
	return slices.Contains(c.approval.approvers, ev.Sender) && channel.IsApprovalAnswer(textOf(ev))
}

// answersHere says whether a message is an approver's answer in their own room.
func (c *Channel) answersHere(ctx context.Context, roomID string, ev roomEvent) bool {
	if !c.mayAnswer(ev) {
		return false
	}
	room, loaded := c.approval.of(ev.Sender)
	if !loaded { // nothing was asked since the start; say so instead of "not authorized"
		c.approval.opening.Lock()
		defer c.approval.opening.Unlock()
		if c.loadRooms(ctx) != nil {
			return false
		}
		room, _ = c.approval.of(ev.Sender)
	}
	return room == roomID
}

// openRoom gives the room of the bot and one approver, makes it if there is none,
// and refuses it when somebody else could read there or no answer could be read.
func (c *Channel) openRoom(ctx context.Context, who string) (string, error) {
	a := &c.approval
	a.opening.Lock()
	defer a.opening.Unlock()
	if err := c.loadRooms(ctx); err != nil {
		return "", fmt.Errorf("matrix approval rooms: %w", err)
	}
	room, _ := a.of(who)
	var here map[string]string
	if room != "" {
		var err error
		here, err = c.members(ctx, room)
		var status statusError
		if err != nil && !(errors.As(err, &status) && (status == http.StatusForbidden || status == http.StatusNotFound)) {
			return "", fmt.Errorf("matrix approval room: %w", err)
		}
	}
	if here[a.me] != "join" { // none yet, or the bot was taken out of it
		var made struct {
			RoomID string `json:"room_id"`
		}
		if err := c.call(ctx, http.MethodPost, "/_matrix/client/v3/createRoom", map[string]any{
			// The invitation comes after: if it fails, the room is known and is used
			// again, not made again.
			"name": brand.Name + " approvals", "preset": "private_chat",
			// The preset lets everyone in the room invite others.
			"power_level_content_override": map[string]any{"invite": 100},
		}, &made); err != nil {
			return "", fmt.Errorf("matrix approval room: %w", err)
		}
		if made.RoomID == "" {
			return "", errors.New("matrix approval room: the server gave no room id")
		}
		room = made.RoomID
		a.mu.Lock()
		a.room[who] = room
		rooms := maps.Clone(a.room)
		a.mu.Unlock()
		// Not kept only means another room after a restart.
		_ = c.call(ctx, http.MethodPut, roomsPath(a.me), map[string]any{"rooms": rooms}, nil)
		var err error
		if here, err = c.members(ctx, room); err != nil {
			return "", fmt.Errorf("matrix approval room: %w", err)
		}
	}
	for id, is := range here {
		if id != a.me && id != who && is != "leave" && is != "ban" {
			return "", fmt.Errorf("matrix: %s is in the approval room %s of %s, so nothing is sent there; remove them, or remove the bot to get a new room", id, room, who)
		}
	}
	err := c.call(ctx, http.MethodGet, "/_matrix/client/v3/rooms/"+url.PathEscape(room)+"/state/m.room.encryption/", nil, nil)
	var status statusError
	switch {
	case err == nil:
		return "", fmt.Errorf("matrix: the approval room %s is encrypted, so an answer could not be read; stop the server from encrypting new rooms and remove the bot from this one", room)
	case !errors.As(err, &status) || status != http.StatusNotFound:
		return "", fmt.Errorf("matrix approval room: %w", err)
	}
	if is := here[who]; is != "join" && is != "invite" {
		if err := c.call(ctx, http.MethodPost, "/_matrix/client/v3/rooms/"+url.PathEscape(room)+"/invite", map[string]any{"user_id": who}, nil); err != nil {
			return "", fmt.Errorf("matrix: invite %s: %w", who, err)
		}
	}
	return room, nil
}

// loadRooms reads, once, who the bot is and which rooms it has made. The caller
// holds the opening lock, under which alone these change.
func (c *Channel) loadRooms(ctx context.Context) error {
	a := &c.approval
	if a.me != "" {
		return nil
	}
	var me whoamiResp
	if err := c.call(ctx, http.MethodGet, "/_matrix/client/v3/account/whoami", nil, &me); err != nil {
		return err
	}
	if me.UserID == "" {
		return errors.New("empty user_id")
	}
	var kept struct {
		Rooms map[string]string `json:"rooms"`
	}
	err := c.call(ctx, http.MethodGet, roomsPath(me.UserID), nil, &kept)
	var status statusError
	if err != nil && !(errors.As(err, &status) && status == http.StatusNotFound) {
		return err
	}
	if kept.Rooms == nil {
		kept.Rooms = map[string]string{}
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.me, a.room = me.UserID, kept.Rooms
	return nil
}

func roomsPath(me string) string {
	return "/_matrix/client/v3/user/" + url.PathEscape(me) + "/account_data/" + roomsData
}

// members gives the membership of everyone who has to do with a room, by user id.
func (c *Channel) members(ctx context.Context, room string) (map[string]string, error) {
	var out struct {
		Chunk []struct {
			Type     string `json:"type"`
			StateKey string `json:"state_key"`
			Content  struct {
				Membership string `json:"membership"`
			} `json:"content"`
		} `json:"chunk"`
	}
	if err := c.call(ctx, http.MethodGet, "/_matrix/client/v3/rooms/"+url.PathEscape(room)+"/members", nil, &out); err != nil {
		return nil, err
	}
	here := map[string]string{}
	for _, m := range out.Chunk {
		if m.Type == "m.room.member" {
			here[m.StateKey] = m.Content.Membership
		}
	}
	return here, nil
}
