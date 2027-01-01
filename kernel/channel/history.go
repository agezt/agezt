// SPDX-License-Identifier: MIT

package channel

// Conversation context (SPEC-04 §1.4). Each inbound message has historically
// driven a fresh, memory-less agent run — so a chat like "what's the weather?"
// → "and tomorrow?" lost all thread. ConversationHistory folds the journal for
// the recent inbound/outbound of ONE conversation (channel kind + id) and
// renders a compact transcript the daemon prepends as the run intent, giving the
// agent multi-turn context. Read-only over the journal (the same source the
// Unified Inbox uses); no new state.

import (
	"encoding/json"
	"slices"
	"strings"

	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/event"
)

// EventRanger is the read side of the journal this package needs: walk every
// event in order. *journal.Journal satisfies it; tests pass a fake.
type EventRanger interface {
	Range(fn func(*event.Event) error) error
}

// maxHistoryCharsPerMsg bounds one message's contribution to the transcript so a
// single huge message can't blow the token budget; longer text is truncated.
const maxHistoryCharsPerMsg = 2000

// maxLaterAnswers bounds the answers that came by themselves. A monitor that
// writes every few minutes would otherwise push out all that the person said.
const maxLaterAnswers = 3

type histTurn struct {
	role string // "user" | "assistant"
	text string

	corr             string
	waiting, dropped bool // a reply whose question has not been seen yet, or is not ours
}

// rangeBack reads the events that mention text, newest first, until fn returns
// false. The journal can do that without reading everything.
func rangeBack(r EventRanger, text string, fn func(*event.Event) bool) {
	if b, ok := r.(interface {
		RangeBack(text string, sinceMS int64, fn func(*event.Event) bool) error
	}); ok {
		_ = b.RangeBack(text, 0, fn)
		return
	}
	var all []*event.Event
	_ = r.Range(func(e *event.Event) error { all = append(all, e); return nil })
	for _, e := range slices.Backward(all) {
		if !fn(e) {
			return
		}
	}
}

// ConversationHistory returns a transcript of the last `limit` messages of the
// caller's conversation in (kind, channelID, threadID), oldest first, for use
// as the run intent. It returns "" when limit <= 0, the id is empty, or there
// is no PRIOR context (≤1 message — i.e. only the just-received message), so the
// caller falls back to the raw message text and behavior is unchanged for the
// first turn.
//
// Thread binding (M885): threadID scopes the fold to one platform thread/topic
// within the channel — a Slack thread or Telegram forum topic is its own
// conversation, not mixed with the channel's main stream or sibling threads.
// An empty threadID folds the main stream only (events with no thread_id),
// which is also the pre-M885 behaviour for channels without threads.
//
// Privacy in shared channels: a Slack/Discord channel can carry many users. The
// fold isolates per sender — it includes only THIS sender's inbound messages and
// the agent replies that share one of their run correlations — so one user's
// messages never leak into another user's prompt. (sender == "" disables the
// isolation, folding the whole channel; callers pass a real sender id.)
//
// What the agent sent later by itself (scheduled work, a run a restart had
// interrupted) is part of the conversation too, for the person it was for: "do
// the second one" may be a reply to it. Only the last few count.
//
// The current inbound message, whose run is corr, is already journaled by the time
// a handler runs. It appears as the final `user:` line, also when it waited for an
// answer that was given since: the agent replies to it with the preceding turns as
// context.
func ConversationHistory(r EventRanger, kind, channelID, threadID, sender, corr string, limit int) string {
	if r == nil || limit <= 0 || channelID == "" {
		return ""
	}
	// Newest first, so that a chat costs what its last turns cost and not what the
	// whole history costs. A reply comes before its question here: it waits until
	// the question shows whose it is.
	var turns []histTurn
	known, waiting, later := 0, 0, 0
	settle := func(corr string, mine bool) {
		for i := range turns {
			if t := &turns[i]; t.waiting && t.corr == corr {
				t.waiting, t.dropped = false, !mine
				waiting--
				if mine {
					known++
				}
			}
		}
	}
	rangeBack(r, channelID, func(e *event.Event) bool {
		switch e.Kind {
		case event.KindChannelInbound, event.KindChannelOutbound:
		case event.KindChannelAnswered:
			// With no sender given, the channel.outbound beside it is in the fold.
			if sender == "" || later == maxLaterAnswers {
				return true
			}
		default:
			return true
		}
		var p struct {
			ChannelKind string `json:"channel_kind"`
			ChannelID   string `json:"channel_id"`
			ThreadID    string `json:"thread_id"`
			Sender      string `json:"sender"`
			Text        string `json:"text"`
		}
		if err := json.Unmarshal(e.Payload, &p); err != nil {
			return true
		}
		if p.ChannelKind != kind || p.ChannelID != channelID || p.ThreadID != threadID {
			return true
		}
		if e.Kind == event.KindChannelInbound {
			// Only this sender's own messages, and the replies to them (paired by
			// correlation): the privacy boundary.
			// An answer to an approval request was said to the daemon, not the agent.
			// Settle before skipping empty-text (media-only) inbound turns so their
			// replies are retained and the backward scan stays bounded.
			// A command was said to the daemon too, and /new is where the talk begins.
			command := Command(p.Text)
			mine := (sender == "" || p.Sender == sender) && !IsApprovalAnswer(p.Text)
			settle(e.CorrelationID, mine && command == "")
			if mine && command != "" {
				return command != "new"
			}
			if mine && strings.TrimSpace(p.Text) != "" {
				turns = append(turns, histTurn{role: "user", text: clip(p.Text, maxHistoryCharsPerMsg), corr: e.CorrelationID})
				known++
			}
			return known < max(limit, 2) || waiting > 0
		}
		if strings.TrimSpace(p.Text) == "" {
			return true
		}
		text := clip(p.Text, maxHistoryCharsPerMsg)
		if e.Kind == event.KindChannelAnswered {
			if p.Sender == sender {
				turns = append(turns, histTurn{role: "assistant", text: text})
				known++
				later++
			}
		} else if sender == "" {
			turns = append(turns, histTurn{role: "assistant", text: text})
			known++
		} else if e.CorrelationID != "" {
			turns = append(turns, histTurn{role: "assistant", text: text, corr: e.CorrelationID, waiting: true})
			waiting++
		}
		return known < max(limit, 2) || waiting > 0 // two, because one alone is no context
	})
	turns = slices.DeleteFunc(turns, func(t histTurn) bool { return t.waiting || t.dropped })
	slices.Reverse(turns)
	current := func(t histTurn) bool { return corr != "" && t.role == "user" && t.corr == corr }
	if i := slices.IndexFunc(turns, current); i >= 0 {
		turns = append(slices.Delete(slices.Clone(turns), i, i+1), turns[i])
	}

	if len(turns) <= 1 {
		return "" // no prior context; caller uses the raw message
	}
	if len(turns) > limit {
		turns = turns[len(turns)-limit:]
	}

	var b strings.Builder
	b.WriteString("[recent conversation, oldest first — reply to the latest user message]\n")
	for _, t := range turns {
		b.WriteString(t.role)
		b.WriteString(": ")
		b.WriteString(t.text)
		b.WriteByte('\n')
	}
	return strings.TrimRight(b.String(), "\n")
}

// clip truncates s to at most n bytes on a rune boundary, appending an ellipsis
// marker when cut. Rune-aware so a multibyte sequence (emoji/CJK, common in
// chat) is never split into invalid UTF-8.
func clip(s string, n int) string {
	return strutil.Ellipsis(strings.TrimSpace(s), n, "…")
}
