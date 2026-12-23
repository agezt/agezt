// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"errors"
)

// ApprovalPrompt is one waiting approval as a channel shows it.
type ApprovalPrompt struct {
	ID         string
	Capability string
	Tool       string
	Reason     string
	Input      string // what the tool was called with
	// InputHidden says Input is not the whole truth: the redactor replaced part
	// of it. Such a request must not be granted from the channel.
	InputHidden bool
	Actor       string
	// RunID is the run a person started, even when a sub-agent of it asks.
	RunID string
	// Rememberable says the grant may be kept for the run or for good.
	Rememberable bool
	// ExpiresUnix is when the request is denied unanswered.
	ExpiresUnix int64
}

// ApprovalAnswer is what a person chose. Remember is "", "run" or "always".
type ApprovalAnswer struct {
	ID       string
	Grant    bool
	Remember string
	By       string // who answered, for the journal
}

// ErrNoApprover is returned by PromptApproval when the channel knows nobody
// who may answer.
var ErrNoApprover = errors.New("channel: no approver configured")

// ApprovalChannel is implemented by channels that can carry an approval to a
// person and bring the answer back. PromptApproval and CloseApproval are called
// one at a time, in the order things happened.
type ApprovalChannel interface {
	// BindApprovals hands the channel the way to answer. Called before Start.
	BindApprovals(answer func(context.Context, ApprovalAnswer) error)
	// PromptApproval shows the request to every approver.
	PromptApproval(ctx context.Context, p ApprovalPrompt) error
	// CloseApproval takes the buttons away once the request is settled,
	// wherever it was answered. outcome is a short sentence.
	CloseApproval(ctx context.Context, id, outcome string)
}
