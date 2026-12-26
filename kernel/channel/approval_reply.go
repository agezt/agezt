// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"sync"
)

// ReplyApprovals lets approvers answer from a chat that has no buttons, by
// writing "yes 1234" or "no 1234". It implements ApprovalChannel for one account
// of a channel, on top of nothing but Send.
//
// It grants once or denies. Allowing something for good stays with the console
// and Telegram, where it takes a second step.
type ReplyApprovals struct {
	account   string // see InstanceKey
	approvers []string
	private   bool
	send      func(context.Context, Outbound) error
	asker     ApprovalAsker // nil: plain messages
	answer    func(context.Context, ApprovalAnswer) error

	mu      sync.Mutex
	next    int                     // the last code given out
	open    map[string]*replyPrompt // by code
	running map[string]*replyRun    // by correlation
}

// ApprovalAsker is implemented by channels that show a request in their own way,
// because plain Send would change its text or cannot reach a person by name. The
// answer comes back as the message "yes <code>" or "no <code>".
type ApprovalAsker interface {
	// SetApprovers names who may answer. Called before Start.
	SetApprovers(ids []string)
	// AskApproval shows text exactly as it is to one approver. Without mayGrant
	// the request can only be denied.
	AskApproval(ctx context.Context, who, text, code string, mayGrant bool) error
	// EndApproval tells an approver who did not answer how the request ended.
	EndApproval(ctx context.Context, who, code, outcome string) error
}

// What Reply says when an answer was taken.
const (
	ApprovalGranted = "Approved."
	ApprovalDenied  = "Denied."
)

type replyPrompt struct {
	id         string
	readable   bool
	answering  bool
	answeredBy string
}

// replyRun is a message whose run has not finished yet.
type replyRun struct {
	msg     UnifiedMessage
	release func()
	parked  bool
}

const (
	codeCount = 9000 // 1000 to 9999
	codeStep  = 37   // no common factor with codeCount: each code comes up once in codeCount requests
)

// NewReplyApprovals serves one account. private says that Send reaches exactly
// the person it names and that the platform vouches for who wrote a message;
// without it nothing is ever sent or accepted, and only the chat is let go on
// while a run waits.
func NewReplyApprovals(account string, private bool, approvers []string, send func(context.Context, Outbound) error) *ReplyApprovals {
	if !private {
		approvers = nil
	}
	return &ReplyApprovals{
		account: account, private: private, approvers: approvers, send: send,
		next: rand.IntN(codeCount), open: map[string]*replyPrompt{}, running: map[string]*replyRun{},
	}
}

// AskWith makes the requests go through the channel's own way to show them.
func (a *ReplyApprovals) AskWith(asker ApprovalAsker) {
	a.asker = asker
	asker.SetApprovers(a.approvers)
}

// Approvers is how many people may answer.
func (a *ReplyApprovals) Approvers() int { return len(a.approvers) }

// BindApprovals implements ApprovalChannel.
func (a *ReplyApprovals) BindApprovals(answer func(context.Context, ApprovalAnswer) error) {
	a.answer = answer
}

// Running records that msg is being worked on under corr. Call the result when
// it is done.
func (a *ReplyApprovals) Running(ctx context.Context, msg UnifiedMessage, corr string) (done func()) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.running[corr] = &replyRun{msg: msg, release: func() { ReleaseChat(ctx) }}
	return func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		delete(a.running, corr)
	}
}

// PromptApproval implements ApprovalChannel.
func (a *ReplyApprovals) PromptApproval(ctx context.Context, p ApprovalPrompt) error {
	a.park(ctx, p.RunID)
	if len(a.approvers) == 0 || a.answer == nil {
		return ErrNoApprover
	}
	text, readable := ApprovalText(p)
	a.mu.Lock()
	a.next = (a.next + codeStep) % codeCount
	code := fmt.Sprint(1000 + a.next)
	a.open[code] = &replyPrompt{id: p.ID, readable: readable}
	a.mu.Unlock()

	var errs []error
	for _, who := range a.approvers {
		if a.asker != nil {
			errs = append(errs, a.asker.AskApproval(ctx, who, text, code, readable))
			continue
		}
		errs = append(errs, a.send(ctx, Outbound{ChannelID: who, Text: text + ApprovalHow(code, readable), Priority: PriorityNotify}))
	}
	return errors.Join(errs...)
}

// ApprovalHow says, under a request's text, how to answer it in writing.
func ApprovalHow(code string, mayGrant bool) string {
	how := "\n"
	if mayGrant {
		how = "\n\nTo allow it once, write: yes " + code
	}
	return how + "\nTo deny it, write: no " + code
}

// park lets the person behind a run go on writing while it waits, and tells them
// why it does if somebody else has to answer.
func (a *ReplyApprovals) park(ctx context.Context, runID string) {
	a.mu.Lock()
	r := a.running[runID]
	first := r != nil && !r.parked
	if first {
		r.parked = true
	}
	a.mu.Unlock()
	if !first {
		return
	}
	r.release()
	if a.private && !slices.Contains(a.approvers, strings.TrimSpace(r.msg.Sender)) {
		_ = a.send(ctx, Outbound{ChannelID: r.msg.ChannelID, ThreadID: r.msg.ThreadID, Priority: PriorityNotify,
			Text: "This needs the owner's approval. I will go on when it is answered; you can keep writing meanwhile."})
	}
}

// CloseApproval implements ApprovalChannel.
func (a *ReplyApprovals) CloseApproval(ctx context.Context, id, outcome string) {
	a.mu.Lock()
	var code string
	var p *replyPrompt
	for c, o := range a.open {
		if o.id == id {
			code, p = c, o
		}
	}
	delete(a.open, code)
	answeredBy := ""
	if p != nil {
		answeredBy = p.answeredBy
	}
	a.mu.Unlock()
	if p == nil {
		return
	}
	for _, who := range a.approvers {
		switch {
		case who == answeredBy: // they have their reply
		case a.asker != nil:
			_ = a.asker.EndApproval(ctx, who, code, outcome)
		default:
			_ = a.send(ctx, Outbound{ChannelID: who, Text: "Request " + code + ": " + outcome, Priority: PriorityNotify})
		}
	}
}

// Reply takes a message that answers a request. False means it is not one, and
// is for the agent; a message in the form of an answer never is.
func (a *ReplyApprovals) Reply(ctx context.Context, msg UnifiedMessage) (reply string, taken bool) {
	grant, code, ok := parseApprovalReply(msg.Text)
	if !ok || len(a.approvers) == 0 {
		return "", false
	}
	who := strings.TrimSpace(msg.Sender)
	if msg.Public || msg.ThreadID != "" || !slices.Contains(a.approvers, who) || a.answer == nil {
		return "Only an approver can answer a request, in a private chat with me.", true
	}
	a.mu.Lock()
	p := a.open[code]
	switch {
	case p == nil:
		a.mu.Unlock()
		return "No request " + code + " is waiting. It was answered already, or its time ran out.", true
	case grant && !p.readable:
		a.mu.Unlock()
		return "This one cannot be shown here in full. Read and approve it in the console, or write: no " + code, true
	case p.answering || p.answeredBy != "":
		a.mu.Unlock()
		return "No request " + code + " is waiting. It was answered already, or its time ran out.", true
	}
	p.answering = true
	p.answeredBy = who
	a.mu.Unlock()
	if err := a.answer(ctx, ApprovalAnswer{ID: p.id, Grant: grant, By: a.account + ":" + who}); err != nil {
		a.mu.Lock()
		p.answering = false
		p.answeredBy = ""
		a.mu.Unlock()
		return "That did not work: " + firstRunes(err.Error(), 300), true
	}
	a.mu.Lock()
	p.answering = false
	a.mu.Unlock()
	if grant {
		return ApprovalGranted, true
	}
	return ApprovalDenied, true
}

// IsApprovalAnswer says whether text has the form of an answer to a request.
func IsApprovalAnswer(text string) bool {
	_, _, ok := parseApprovalReply(text)
	return ok
}

// parseApprovalReply reads "yes 1234" and "no 1234". Anything more, or less, is
// an ordinary message: a bare "yes" answers whatever the agent just asked.
func parseApprovalReply(text string) (grant bool, code string, ok bool) {
	f := strings.Fields(strings.ToLower(text))
	if len(f) != 2 || (f[0] != "yes" && f[0] != "no") {
		return false, "", false
	}
	code = strings.TrimRight(f[1], ".!")
	if len(code) != 4 || strings.Trim(code, "0123456789") != "" {
		return false, "", false
	}
	return f[0] == "yes", code, true
}
