// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/event"
)

// nothingToReport is what a scheduled run answers when the chat should not hear
// from it this time.
const nothingToReport = "NOTHING TO REPORT"

// scheduledChatNote tells a run that nobody is asking right now, and where its
// answer goes. Without it a monitor would write "all fine" every few minutes,
// and an agent that also calls notify would say everything twice.
const scheduledChatNote = "\n\n[This is scheduled work that was set up in a chat. Your final answer is sent to that chat, so do not also send it with notify. If the task only asks to hear about something when it happens and it has not happened, answer exactly: " + nothingToReport + "]"

// answersChat reports whether the entry's answers go to a chat. A continuous
// loop does not: it runs again as soon as it ends, and would never stop writing.
func answersChat(e cadence.Entry) bool {
	return e.ReplyTo != nil && e.Mode != cadence.ModeContinuous
}

// scheduledAnswer is the text to send, or "" for none.
func scheduledAnswer(answer string) string {
	answer = strings.TrimSpace(answer)
	if strings.EqualFold(strings.Trim(answer, ".*_ \"'`"), nothingToReport) {
		return ""
	}
	return answer
}

// scheduleReply writes to the chat a schedule was made in.
type scheduleReply struct {
	live   map[string]channel.Channel // by account, see channel.InstanceKey
	stderr io.Writer
	// remember notes what a chat was told, for the conversation's history.
	remember func(to toolapi.Conversation, text string)
}

// sendRetries are the waits before trying again. Nobody asks a second time for
// an answer they do not know was lost, so a short network failure must not lose
// it.
var sendRetries = []time.Duration{3 * time.Second, 20 * time.Second}

// send writes to that one chat on the account it belongs to, and nowhere else.
func (r scheduleReply) send(ctx context.Context, to toolapi.Conversation, text string) {
	if text == "" || r.live == nil {
		return
	}
	account, err := r.account(to)
	if err == nil {
		out := channel.Outbound{ChannelID: to.ChatID, ThreadID: to.Thread, Text: text, Priority: channel.PriorityNotify}
		err = r.live[account].Send(ctx, out)
		for _, wait := range sendRetries {
			if err == nil || !sleep(ctx, wait) || chatStillAllowed(to, account) != nil {
				break
			}
			err = r.live[account].Send(ctx, out)
		}
		if ctx.Err() == nil {
			channel.ReportAnswer(account, "", err)
		}
	}
	if err == nil && r.remember != nil {
		r.remember(to, text)
	}
	if err != nil {
		fmt.Fprintf(r.stderr, "WARNING: an answer was not sent to %s: %v\n", to.Channel, err)
	}
}

// sleep waits for d; false means ctx ended first.
func sleep(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}

// rememberAnswer journals an answer under the person it was for. Without a
// sender (a schedule made before senders were kept) there is nobody to name.
func rememberAnswer(publish func(event.Spec) (*event.Event, error)) func(toolapi.Conversation, string) {
	return func(to toolapi.Conversation, text string) {
		if to.Sender == "" {
			return
		}
		payload := map[string]any{"channel_kind": to.Channel, "channel_id": to.ChatID, "sender": to.Sender, "text": text}
		if to.Thread != "" {
			payload["thread_id"] = to.Thread
		}
		_, _ = publish(event.Spec{Subject: "channel.answered." + to.Channel, Kind: event.KindChannelAnswered, Actor: "channel-" + to.Channel, Payload: payload})
	}
}

// account is the running account the chat belongs to, if the chat may still be
// written to.
func (r scheduleReply) account(to toolapi.Conversation) (string, error) {
	account := to.Account
	if account == "" { // recorded before accounts were: clear only if there is one
		keys := instanceMatch(liveChannelKeys(r.live), to.Channel)
		if len(keys) > 1 {
			return "", fmt.Errorf("chat %s could be on any of %d accounts", to.ChatID, len(keys))
		}
		if len(keys) == 1 {
			account = keys[0]
		}
	}
	if r.live[account] == nil {
		return "", errors.New("the channel is not running")
	}
	// Without its inbound settings, a two-way channel runs as a plain push.
	if f, ok := r.live[account].(interface{ FixedTarget() bool }); ok && f.FixedTarget() {
		return "", errors.New("the channel cannot write to one chat")
	}
	return account, chatStillAllowed(to, account)
}

// reportFailures tells the chat when its schedule stops working: once when it
// starts to fail, not at every firing, and once when it works again.
func (r scheduleReply) reportFailures(store *cadence.Store, unfinished func(error) bool, fire cadence.RunFunc) cadence.RunFunc {
	var mu sync.Mutex
	failing := map[string]bool{}
	return func(ctx context.Context, id, intent, model string) error {
		// Read first: a one-shot entry is gone once it has fired.
		ent, ok := store.Get(id)
		err := fire(ctx, id, intent, model)
		if !ok || ent.ReplyTo == nil {
			return err
		}
		// The daemon is stopping: the run goes on after the restart.
		if err != nil && (errors.Is(ctx.Err(), context.Canceled) || unfinished(err)) {
			return err
		}
		mu.Lock()
		was := failing[id]
		if err != nil {
			failing[id] = true
		} else {
			delete(failing, id)
		}
		mu.Unlock()
		// The run's own context may be what ran out.
		sctx := context.WithoutCancel(ctx)
		switch label := clipLabel(ent.Intent); {
		case err != nil && !was && ent.Mode == cadence.ModeOnce:
			r.send(sctx, *ent.ReplyTo, fmt.Sprintf("This did not work: %s\n\n%v", label, err))
		case err != nil && !was:
			r.send(sctx, *ent.ReplyTo, fmt.Sprintf("This scheduled task just failed: %s\n\n%v\n\nIt keeps running on its schedule. I will write again when it works.", label, err))
		case err == nil && was:
			r.send(sctx, *ent.ReplyTo, "This scheduled task works again: "+label)
		}
		return err
	}
}

func clipLabel(s string) string {
	if r := []rune(strings.TrimSpace(s)); len(r) > 200 {
		return string(r[:200]) + "…"
	}
	return strings.TrimSpace(s)
}

// chatStillAllowed checks the account's allowlist as it is now: a chat that lost
// access must not go on getting answers.
func chatStillAllowed(to toolapi.Conversation, account string) error {
	m, ok := channel.LookupManifest(to.Channel)
	if !ok || m.FixedTarget {
		return errors.New("the channel cannot write to one chat")
	}
	if m.AllowlistEnv == "" {
		return errors.New("the channel has no list of allowed chats to check")
	}
	name := m.AllowlistEnv
	if _, label, named := strings.Cut(account, "#"); named {
		name += "#" + label
	}
	if !slices.ContainsFunc(splitNonEmpty(os.Getenv(name)), func(id string) bool { return strings.EqualFold(id, to.ChatID) }) {
		return fmt.Errorf("chat %s is no longer allowed", to.ChatID)
	}
	return nil
}
