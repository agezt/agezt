// SPDX-License-Identifier: MIT

package main

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"

	appapprovals "github.com/agezt/agezt/kernel/app/approvals"
	appedict "github.com/agezt/agezt/kernel/app/edict"
	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/event"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
)

// approvalRelay carries waiting approvals to the channels that can show them,
// and the answers back.
type approvalRelay struct {
	live     *appapprovals.Live
	pending  func(id string) (approval.Request, bool)
	channels map[string]channel.ApprovalChannel
	stderr   io.Writer
	stop     func(runID string) bool
	parked   func(runID string)                             // a run waits for a person; may be nil
	files    func(name string, data []byte) (string, error) // keeps a file that a person sent

	mu      sync.Mutex // channels already run while later ones are bound
	byReply map[string]*channel.ReplyApprovals
	runs    map[string]talk // run id → whose message it answers
	resumed map[string]talk // the same, for runs that a restart cut off and that go on
}

func newApprovalRelay(k *kernelruntime.Kernel, stderr io.Writer) *approvalRelay {
	allow := appedict.NewWrites(k.Edict(), func(s event.Spec) { _, _ = k.Bus().Publish(s) }).Allow
	return &approvalRelay{
		live:     appapprovals.NewLive(k.Approvals()).WithAllow(allow),
		pending:  k.Approvals().Get,
		channels: map[string]channel.ApprovalChannel{},
		byReply:  map[string]*channel.ReplyApprovals{},
		runs:     map[string]talk{},
		resumed:  map[string]talk{},
		stderr:   stderr,
		stop:     k.LifecycleService().CancelRun,
	}
}

// bind connects every instance that can carry approvals. It must run before the
// instances start.
func (r *approvalRelay) bind(insts []chanInstance) {
	for i, in := range insts {
		if f, ok := in.ch.(interface {
			BindFiles(func(name string, data []byte) (string, error))
		}); ok && r.files != nil {
			f.BindFiles(r.files)
		}
		if s, ok := in.ch.(interface {
			BindStop(stop, stopResumed func(string) bool)
		}); ok {
			s.BindStop(r.stop, func(chatID string) bool { return r.stopChat(in.key, chatID) })
		}
		ch, ok := in.ch.(channel.ApprovalChannel)
		if !ok {
			by := replyApprovals(in)
			if by == nil {
				continue
			}
			r.mu.Lock()
			r.byReply[in.key] = by
			r.mu.Unlock()
			if n := by.Approvers(); n > 0 {
				insts[i].desc += fmt.Sprintf(", %d approver(s)", n)
			}
			ch = by
		}
		ch.BindApprovals(r.answer)
		r.channels[in.key] = ch
	}
}

// replyApprovals serves an account without buttons, or is nil for one that
// nobody can write to.
func replyApprovals(in chanInstance) *channel.ReplyApprovals {
	kind, label, named := strings.Cut(in.key, "#")
	m, ok := channel.LookupManifest(kind)
	if !ok || !m.Duplex {
		return nil
	}
	// Without its inbound settings, a two-way channel runs as a plain push.
	if f, ok := in.ch.(interface{ FixedTarget() bool }); ok && f.FixedTarget() {
		return nil
	}
	env := func(name string) []string {
		if named {
			name += "#" + label
		}
		return splitNonEmpty(os.Getenv(name))
	}
	var approvers []string
	if m.ApproversEnv != "" && !slices.ContainsFunc(m.InboundEnv, func(name string) bool { return len(env(name)) == 0 }) {
		approvers = replyApprovers(kind, env(m.AllowlistEnv), env(m.ApproversEnv))
	}
	by := channel.NewReplyApprovals(in.key, m.ApproversEnv != "", approvers, in.ch.Send)
	if asker, ok := in.ch.(channel.ApprovalAsker); ok {
		by.AskWith(asker)
	}
	return by
}

var (
	signalAccount = regexp.MustCompile(`^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$`)
	slackUser     = regexp.MustCompile(`^[UW][A-Z0-9]{5,}$`)
	matrixUser    = regexp.MustCompile(`^@[^\s:]+:[^\s]+$`)
	discordUser   = regexp.MustCompile(`^[0-9]{15,20}$`)
)

// replyApprovers is who may answer: the people the operator named, or the only
// one in the allowlist. Someone who may only chat must not approve their own
// request, so with several people and nobody named there is no approver. A group
// is no person, and someone who may not write cannot answer. Slack, Discord
// and Matrix allow whole channels, not people, so there an approver is always named.
func replyApprovers(kind string, allowed, named []string) []string {
	phone := func(id string) bool { // a WhatsApp group's id is longer, or has a dash
		n := strings.TrimPrefix(id, "+")
		return n != "" && len(n) <= 15 && strings.Trim(n, "0123456789") == ""
	}
	person := func(id string) bool {
		switch kind {
		case "whatsapp", "whatsappgw":
			return phone(id)
		case "signal": // a number, or an account id where the number is hidden
			return phone(id) || signalAccount.MatchString(id)
		case "line":
			return strings.HasPrefix(id, "U")
		case "wecom": // "@all" is everyone, "a|b" are several
			return !strings.HasPrefix(id, "@") && !strings.Contains(id, "|")
		case "slack":
			return slackUser.MatchString(id)
		case "discord":
			return discordUser.MatchString(id)
		case "matrix":
			return matrixUser.MatchString(id)
		}
		return false
	}
	clean := func(ids []string) (out []string) {
		for _, id := range ids {
			if id = strings.TrimSpace(id); id != "" && !slices.Contains(out, id) {
				out = append(out, id)
			}
		}
		return out
	}
	allowed, named = clean(allowed), clean(named)
	if kind == "slack" || kind == "discord" || kind == "matrix" {
		allowed = named
	} else if len(named) == 0 && len(allowed) == 1 {
		named = allowed
	}
	return slices.DeleteFunc(named, func(id string) bool { return !person(id) || !slices.Contains(allowed, id) })
}

// handle puts the approval answers written in a chat before the agent.
func (r *approvalRelay) handle(next channel.InboundHandler) channel.InboundHandler {
	return func(ctx context.Context, msg channel.UnifiedMessage, corr string) (channel.Reply, error) {
		r.mu.Lock()
		by := r.byReply[channel.InstanceFromContext(ctx)]
		r.mu.Unlock()
		who := talk{channel.InstanceFromContext(ctx), msg.ChannelID, msg.ThreadID, msg.Sender}
		switch channel.Command(msg.Text) {
		case "help":
			m, _ := channel.LookupManifest(msg.ChannelKind)
			return channel.Reply{Text: channel.CommandHelp(msg.ChannelKind, msg.ChannelKind == "telegram" || m.ApproversEnv != "")}, nil
		case "new":
			return channel.Reply{Text: "A new conversation. What can I do for you?"}, nil
		case "stop":
			if r.stopTalk(who) {
				return channel.Reply{Text: "Stopped."}, nil
			}
			return channel.Reply{Text: "Nothing is running."}, nil
		}
		next := r.stoppable(who, next)
		if by == nil {
			return next(ctx, msg, corr)
		}
		if reply, taken := by.Reply(ctx, msg); taken {
			return channel.Reply{Text: reply}, nil
		}
		defer by.Running(ctx, msg, corr)()
		return next(ctx, msg, corr)
	}
}

// talk is one person in one chat.
type talk struct{ account, chat, thread, sender string }

// stoppable keeps the runs of each talk, for /stop. A run that it ended is not reported
// as a failure: /stop has answered.
func (r *approvalRelay) stoppable(who talk, next channel.InboundHandler) channel.InboundHandler {
	return func(ctx context.Context, msg channel.UnifiedMessage, corr string) (channel.Reply, error) {
		r.mu.Lock()
		r.runs[corr] = who
		r.mu.Unlock()
		reply, err := next(ctx, msg, corr)
		r.mu.Lock()
		_, still := r.runs[corr]
		delete(r.runs, corr)
		r.mu.Unlock()
		if !still && errors.Is(err, context.Canceled) {
			return channel.Reply{}, nil
		}
		return reply, err
	}
}

// follow lets /stop end a run that goes on after a restart: no message of this daemon
// waits for it. The returned func ends that, and says whether /stop ended the run.
func (r *approvalRelay) follow(corr string, chat toolapi.Conversation) (stopped func() bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.resumed[corr] = talk{cmp.Or(chat.Account, chat.Channel), chat.ChatID, chat.Thread, chat.Sender}
	return func() bool {
		r.mu.Lock()
		defer r.mu.Unlock()
		_, still := r.resumed[corr]
		delete(r.resumed, corr)
		return !still
	}
}

// stopTalk ends what one person asked for in one chat.
func (r *approvalRelay) stopTalk(who talk) bool {
	mine := func(t talk) bool { return t == who }
	return r.end(mine, r.runs, r.resumed)
}

// stopChat ends the resumed runs of a whole chat, for a channel that keeps its own list of
// the others.
func (r *approvalRelay) stopChat(account, chatID string) bool {
	return r.end(func(t talk) bool { return t.account == account && t.chat == chatID }, r.resumed)
}

func (r *approvalRelay) end(which func(talk) bool, from ...map[string]talk) (stopped bool) {
	r.mu.Lock()
	var ids []string
	for _, runs := range from {
		for id, t := range runs {
			if which(t) {
				ids = append(ids, id)
				delete(runs, id)
			}
		}
	}
	r.mu.Unlock()
	for _, id := range ids {
		stopped = r.stop(id) || stopped
	}
	return stopped
}

func (r *approvalRelay) answer(ctx context.Context, a channel.ApprovalAnswer) error {
	decision := "deny"
	if a.Grant {
		decision = "grant"
	}
	_, err := r.live.DecideAs(ctx, a.ID, decision, "", a.Remember, a.By)
	return err
}

// start follows the approval events until ctx ends, one worker per channel: a
// request is always shown before it is closed, and a slow channel holds back
// only itself. The prompt is built from the event, so what leaves the machine
// went through the journal's redactor.
func (r *approvalRelay) start(ctx context.Context, b *bus.Bus) error {
	for key, ch := range r.channels {
		sub, err := b.Subscribe("approval.*", 256)
		if err != nil {
			return err
		}
		go func() {
			defer sub.Cancel()
			for {
				select {
				case <-ctx.Done():
					return
				case ev, ok := <-sub.C:
					if !ok {
						return
					}
					channel.Guard(b, key, func() { r.deliver(ctx, key, ch, ev) })
				}
			}
		}()
	}
	return nil
}

func (r *approvalRelay) deliver(ctx context.Context, key string, ch channel.ApprovalChannel, ev *event.Event) {
	var p struct {
		ID           string `json:"approval_id"`
		Capability   string `json:"capability"`
		Tool         string `json:"tool_name"`
		Input        string `json:"input"`
		Reason       string `json:"reason"`
		RunID        string `json:"run_id"`
		Rememberable bool   `json:"rememberable"`
		TimeoutUnix  int64  `json:"timeout_unix"`
		Decision     string `json:"decision"`
		ResolvedBy   string `json:"resolved_by"`
	}
	if json.Unmarshal(ev.Payload, &p) != nil || p.ID == "" {
		return
	}
	if ev.Kind != event.KindApprovalRequested {
		ch.CloseApproval(ctx, p.ID, approvalOutcome(p.Decision, p.ResolvedBy))
		return
	}
	if r.parked != nil {
		r.parked(p.RunID)
	}
	// The approver must see what will run. A redactor can swallow more than the
	// secret (a command appended to something key-shaped), so a request whose
	// text was changed is shown, but can only be granted where it shows in full.
	raw, waiting := r.pending(p.ID)
	if !waiting {
		return // settled before it could be shown
	}
	err := ch.PromptApproval(ctx, channel.ApprovalPrompt{
		InputHidden: raw.Input != p.Input,
		ID:          p.ID, Capability: p.Capability, Tool: p.Tool, Reason: p.Reason, Input: p.Input,
		Actor: ev.Actor, RunID: p.RunID, Rememberable: p.Rememberable, ExpiresUnix: p.TimeoutUnix,
	})
	if err != nil && !errors.Is(err, channel.ErrNoApprover) && ctx.Err() == nil {
		fmt.Fprintf(r.stderr, "WARNING: approval %s was not delivered on %s: %v\n", p.ID, key, err)
	}
}

func approvalOutcome(decision, by string) string {
	switch decision {
	case "grant":
		return "✅ Approved (" + by + ")"
	case "deny":
		return "⛔ Denied (" + by + ")"
	case "timeout":
		return "⌛ Nobody answered in time, so it was denied."
	}
	return "The run ended before this was answered."
}
