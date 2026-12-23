// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"

	appapprovals "github.com/agezt/agezt/kernel/app/approvals"
	appedict "github.com/agezt/agezt/kernel/app/edict"
	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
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
}

func newApprovalRelay(k *kernelruntime.Kernel, stderr io.Writer) *approvalRelay {
	allow := appedict.NewWrites(k.Edict(), func(s event.Spec) { _, _ = k.Bus().Publish(s) }).Allow
	return &approvalRelay{
		live:     appapprovals.NewLive(k.Approvals()).WithAllow(allow),
		pending:  k.Approvals().Get,
		channels: map[string]channel.ApprovalChannel{},
		stderr:   stderr,
	}
}

// bind connects every instance that can carry approvals. It must run before the
// instances start.
func (r *approvalRelay) bind(insts []chanInstance) {
	for _, in := range insts {
		if ch, ok := in.ch.(channel.ApprovalChannel); ok {
			ch.BindApprovals(r.answer)
			r.channels[in.key] = ch
		}
	}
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
