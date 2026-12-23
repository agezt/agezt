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

	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/toolapi"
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
	targets func(kind string) []channel.Channel
	stderr  io.Writer
}

func (r scheduleReply) send(ctx context.Context, to toolapi.Conversation, text string) {
	if text == "" || r.targets == nil {
		return
	}
	if !chatStillAllowed(to) {
		fmt.Fprintf(r.stderr, "WARNING: a scheduled answer was not sent: chat %s is no longer allowed on %s\n", to.ChatID, to.Channel)
		return
	}
	chs := r.targets(to.Channel)
	if len(chs) == 0 {
		fmt.Fprintf(r.stderr, "WARNING: a scheduled answer was not sent: %s is not running\n", to.Channel)
	}
	for _, ch := range chs {
		if err := ch.Send(ctx, channel.Outbound{ChannelID: to.ChatID, ThreadID: to.Thread, Text: text, Priority: channel.PriorityNotify}); err != nil {
			fmt.Fprintf(r.stderr, "WARNING: a scheduled answer was not sent on %s: %v\n", to.Channel, err)
		}
	}
}

// reportFailures tells the chat when its schedule stops working: once when it
// starts to fail, not at every firing, and once when it works again.
func (r scheduleReply) reportFailures(store *cadence.Store, fire cadence.RunFunc) cadence.RunFunc {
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
		if err != nil && errors.Is(ctx.Err(), context.Canceled) {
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

// chatStillAllowed checks the allowlist as it is now, over all accounts of the
// channel: a chat that lost access must not go on getting answers.
func chatStillAllowed(to toolapi.Conversation) bool {
	m, ok := channel.LookupManifest(to.Channel)
	if !ok || m.AllowlistEnv == "" {
		return false
	}
	for _, kv := range os.Environ() {
		name, value, _ := strings.Cut(kv, "=")
		if base, _, _ := strings.Cut(name, "#"); base == m.AllowlistEnv && slices.ContainsFunc(splitNonEmpty(value), func(id string) bool {
			return strings.EqualFold(id, to.ChatID)
		}) {
			return true
		}
	}
	return false
}
