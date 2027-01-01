// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/contract/workboardapi"
	"github.com/agezt/agezt/kernel/modules/runs/resume"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/kernel/standing"
)

// errStopped is why a board task failed whose run does not go on.
var errStopped = errors.New("AGEZT stopped while the agent worked on it")

// interruptedRuns are the runs the last daemon left unfinished, and what is
// still owed when one of them ends. The caller that would have sent the answer,
// or ticked off the schedule, went away with that daemon.
type interruptedRuns struct {
	tickets []*resume.Ticket
	err     error
	lost    []lostTask // board tasks whose run nothing goes on with

	engine      *cadence.Engine
	orders      heldOrders
	reply       scheduleReply
	onScheduled func(ctx context.Context, id, answer string)
	brief       func(ctx context.Context, standingID, answer string)
	follow      func(corr string, chat toolapi.Conversation) (stopped func() bool) // lets /stop reach the run
	turns       *turns                                                             // the messages that wait behind a run; may be nil
	settleTask  func(corr, taskID, intent, answer string, err error)
}

// lostTask is a board task that an agent worked on when the daemon stopped.
type lostTask struct{ corr, id string }

// boardTask returns the board task that a run was dispatched for, or "".
func boardTask(t *resume.Ticket) string {
	if id, ok := strings.CutPrefix(t.WakeTriggerSubject, "workboard."); ok && t.WakeSource == "workboard" {
		return id
	}
	return ""
}

// findInterruptedRuns lists them. It must run before anything can start a run: a
// message that arrives while the daemon boots has a ticket too, and must not be
// taken for unfinished work.
func findInterruptedRuns(k *kernelruntime.Kernel) *interruptedRuns {
	c := &interruptedRuns{}
	if store := k.ResumeStore(); store != nil {
		c.tickets, c.err = store.List()
	}
	if board := k.Workboard(); board != nil && c.err == nil {
		c.lost = lostTasks(board, c.tickets)
	}
	return c
}

func lostTasks(board workboardapi.Store, tickets []*resume.Ticket) []lostTask {
	owed := map[string]bool{}
	for _, t := range tickets {
		owed[t.Corr] = true
	}
	var lost []lostTask
	for _, task := range board.List(workboardapi.Filter{Status: workboardapi.StatusRunning}) {
		if task.Claim == nil || owed[task.Claim.RunID] {
			continue
		}
		// A dispatched task links the run it was given to. Other claims belong to people
		// and agents outside, who may still be at work.
		if slices.ContainsFunc(task.Links, func(l workboardapi.Link) bool { return l.Type == "run" && l.Target == task.Claim.RunID }) {
			lost = append(lost, lostTask{corr: task.Claim.RunID, id: task.ID})
		}
	}
	return lost
}

// hold keeps the engine from firing the schedules whose last firing is about to
// be resumed.
func (c *interruptedRuns) hold(eng *cadence.Engine) {
	if c == nil {
		return
	}
	c.engine = eng
	for _, t := range c.tickets {
		if t.WakeScheduleID != "" {
			eng.Hold(t.WakeScheduleID)
		}
	}
}

// heldOrders counts the unfinished runs of each standing order, by its id. An order is not
// started on a time beside them.
type heldOrders struct {
	mu    sync.Mutex
	runs  map[string]int
	since time.Time
}

func (h *heldOrders) held(id string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.runs[id] > 0 && time.Since(h.since) < standing.StuckAfter
}

func (h *heldOrders) release(id string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.runs[id]--
}

// holdOrders does for standing orders what hold does for schedules, and returns the check.
func (c *interruptedRuns) holdOrders() func(id string) bool {
	c.orders.runs, c.orders.since = map[string]int{}, time.Now()
	for _, t := range c.tickets {
		if t.WakeStandingID != "" {
			c.orders.runs[t.WakeStandingID]++
		}
	}
	return c.orders.held
}

func (c *interruptedRuns) release(t *resume.Ticket, completed bool) {
	if c.engine != nil && t.WakeScheduleID != "" {
		c.engine.Release(t.WakeScheduleID, completed)
	}
	if c.orders.runs != nil && t.WakeStandingID != "" {
		c.orders.release(t.WakeStandingID)
	}
}

// bounded gives a resumed firing the deadline every firing has, so that a hung
// one cannot hold its schedule for ever.
func (c *interruptedRuns) bounded(ctx context.Context, t *resume.Ticket) (context.Context, context.CancelFunc) {
	if c.engine != nil && t.WakeScheduleID != "" && c.engine.RunTimeout > 0 {
		return context.WithTimeout(ctx, c.engine.RunTimeout)
	}
	return ctx, func() {}
}

// finished does what the original caller would have done with the result. ctx is
// the daemon's: once it is done, the run was cut off again and stays owed.
func (c *interruptedRuns) finished(ctx context.Context, t *resume.Ticket, answer string, err error) {
	if err != nil && ctx.Err() != nil {
		c.release(t, false)
		return
	}
	defer c.release(t, true)
	if id := boardTask(t); id != "" && c.settleTask != nil {
		c.settleTask(t.Corr, id, t.Intent, answer, err)
		return
	}
	scheduled := t.WakeScheduleID != ""
	switch {
	case t.AnswerTo != nil && err != nil && scheduled:
		c.reply.send(ctx, *t.AnswerTo, fmt.Sprintf("This scheduled task was interrupted by a restart, and failed when I went on with it: %s\n\n%v", taskLabel(t), err))
	case t.AnswerTo != nil && err != nil:
		c.reply.send(ctx, *t.AnswerTo, "sorry — that failed: "+err.Error())
	case t.AnswerTo != nil && scheduled:
		c.reply.send(ctx, *t.AnswerTo, scheduledAnswer(answer))
	case t.AnswerTo != nil:
		c.reply.send(ctx, *t.AnswerTo, strings.TrimSpace(answer))
	case err != nil:
	case scheduled && c.onScheduled != nil:
		c.onScheduled(ctx, t.WakeScheduleID, answer)
	case t.WakeStandingID != "" && c.brief != nil:
		c.brief(ctx, t.WakeStandingID, answer)
	}
}

// dropped ends a run that cannot be resumed. giveUp means it took the daemon
// down with it too often; its schedule must not start it again either. Any other
// one-shot fires again from the start, so there is nothing to say about it yet.
func (c *interruptedRuns) dropped(ctx context.Context, t *resume.Ticket, giveUp bool) {
	c.release(t, giveUp)
	if id := boardTask(t); id != "" && c.settleTask != nil {
		c.settleTask(t.Corr, id, t.Intent, "", errStopped)
		return
	}
	if t.AnswerTo == nil || (t.WakeScheduleID != "" && !giveUp) {
		return
	}
	text := "A restart interrupted me before I could answer your last message, and I could not go on with it. Please ask again."
	if t.WakeScheduleID != "" {
		text = "I gave up on this scheduled task, because it was interrupted too many times: " + taskLabel(t)
	}
	c.reply.send(ctx, *t.AnswerTo, text)
}

// taskLabel is the task as its owner wrote it.
func taskLabel(t *resume.Ticket) string {
	return clipLabel(strings.TrimSuffix(t.Intent, scheduledChatNote))
}
