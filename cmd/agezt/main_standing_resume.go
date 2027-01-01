// SPDX-License-Identifier: MIT

package main

// Provenance: Resume-on-boot helpers extracted from main_standing.go during Day 211
//             god-file refactor (#51). Public API unchanged.

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/runs/resume"
	"github.com/agezt/agezt/kernel/modules/runs/runctx"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
)

// buildResumer re-dispatches runs that were interrupted by a restart (M1002). On
// boot, any ticket left in the resume store is a run that did not finish cleanly
// (a clean finish deletes its ticket) — self-update, stop/start, or hard kill.
// Each resumable ticket is re-dispatched through the SAME governed entry point it
// used, seeded with its saved conversation so a Kind=run continues where it left
// off. The resumer owns the ticket lifecycle for the runs it launches: it marks
// them owned (so the inner RunWith/wrapper neither recreates the ticket — which
// would reset the crash-loop counter — nor deletes it) and finalizes on return.
//
// Safety rails: a ticket that used an un-reconstructable per-run override, whose
// agent is gone, or that has exceeded AGEZT_RESUME_MAX_ATTEMPTS is quarantined
// (moved aside for postmortem) rather than re-dispatched, so a poison run can
// never wedge boot. The attempt counter is incremented and fsynced BEFORE
// dispatch, so a resume that hard-crashes the daemon still records the attempt.
func buildResumer(ctx context.Context, k *kernelruntime.Kernel, cutOff *interruptedRuns) string {
	store := k.ResumeStore()
	if store == nil {
		return "disabled"
	}
	if cutOff.err != nil {
		fmt.Fprintf(os.Stderr, "resume: list tickets: %v\n", cutOff.err)
		return "error"
	}
	tickets := cutOff.tickets
	if len(tickets) == 0 {
		return "none pending"
	}
	maxAttempts := 3
	if v := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "RESUME_MAX_ATTEMPTS")); v != "" {
		if n, aerr := strconv.Atoi(v); aerr == nil && n > 0 {
			maxAttempts = n
		}
	}

	quarantine := func(t *resume.Ticket, reason string, giveUp bool) {
		_ = store.Quarantine(t.Corr)
		cutOff.dropped(ctx, t, giveUp)
		_, _ = k.Bus().Publish(event.Spec{
			Subject:       "run.resume.quarantined",
			Kind:          event.KindAnomalyDetected,
			Actor:         "resume",
			CorrelationID: t.Corr,
			Payload:       map[string]any{"corr": t.Corr, "agent": t.AgentSlug, "attempts": t.Attempts, "reason": reason, "severity": "warning"},
		})
	}

	resumed := 0
	for _, t := range tickets {
		if !t.Resumable {
			quarantine(t, "it was started with settings of its own that are not kept", false)
			continue
		}
		if t.Attempts >= maxAttempts {
			quarantine(t, fmt.Sprintf("it was cut off again after %d of %d new starts", t.Attempts, maxAttempts), true)
			continue
		}
		// Resolve the agent this run ran AS. If it named an agent that is now gone
		// or disabled, quarantine rather than silently resume under the default
		// identity (which would run with the wrong persona/tools/ceilings).
		var prof *agentapi.Profile
		if slug := strings.TrimSpace(t.AgentSlug); slug != "" {
			p, ok := k.RosterGet(slug)
			if !ok || p.Retired || !p.Enabled {
				quarantine(t, "its agent "+slug+" is paused, retired or gone", false)
				continue
			}
			prof = &p
		}
		// Record the attempt durably BEFORE dispatch: a resume that hard-crashes the
		// daemon must still have counted, or the crash-loop guard never trips.
		if _, aerr := store.IncrementAttempt(t.Corr); aerr != nil {
			fmt.Fprintf(os.Stderr, "resume: increment attempt for %s: %v\n", t.Corr, aerr)
			cutOff.release(t, false)
			continue
		}

		// Rebuild the run context from the ticket's resolved fields. The resumer
		// OWNS the ticket, so mark it owned to stop the inner RunWith recreating it.
		rctx := resume.WithOwned(ctx, t.Kind)
		if prof != nil {
			rctx = runctx.WithAgentProfile(rctx, *prof)
		}
		rctx = runctx.WithWakeContext(rctx, runctx.WakeContext{
			Source:         strutil.FirstNonEmpty(t.WakeSource, "resume"),
			Reason:         "resumed",
			ScheduleID:     t.WakeScheduleID,
			StandingID:     t.WakeStandingID,
			StandingName:   t.WakeStandingName,
			TriggerSubject: t.WakeTriggerSubject,
		})
		// Governance invariant (M1002): a tightened trust ceiling MUST be re-applied
		// so a resumed run never silently regains authority.
		if t.TrustCeiling != nil {
			rctx = runctx.WithTrustCeiling(rctx, edict.TrustLevel(*t.TrustCeiling))
		}
		if t.MaxCostMc > 0 {
			rctx = runctx.WithMaxCost(rctx, t.MaxCostMc)
		}
		if t.RunTimeoutMs > 0 {
			rctx = runctx.WithRunTimeout(rctx, time.Duration(t.RunTimeoutMs)*time.Millisecond)
		}
		// What the run schedules for "this chat" must still find the chat.
		if t.AnswerTo != nil && t.WakeScheduleID == "" {
			rctx = toolapi.WithConversation(rctx, *t.AnswerTo)
		}
		// Go on with the interrupted conversation. An assured or retried run goes on with
		// the attempt that was cut off: from the first one it would do again what it did.
		rctx = resume.WithTry(rctx, t.Kind, t.Try, t.Gap)
		rctx = resume.WithSeed(rctx, resumeMessages(k.Journal(), t), t.Iter)

		next := func() {}
		if t.AnswerTo != nil && t.WakeScheduleID == "" && cutOff.turns != nil {
			next = cutOff.turns.begin(t.Corr, *t.AnswerTo)
		}
		resumed++
		_, _ = k.Bus().Publish(event.Spec{
			Subject:       "run.resumed",
			Kind:          event.KindInfo,
			Actor:         "resume",
			CorrelationID: t.Corr,
			Payload:       map[string]any{"corr": t.Corr, "agent": t.AgentSlug, "kind": t.Kind, "iter": t.Iter, "attempt": t.Attempts + 1, "seeded": len(t.Messages) > 0},
		})
		go func() {
			// Contain a panic to this run — a bad resumed run must not take down boot.
			defer func() {
				if r := recover(); r != nil {
					fmt.Fprintf(os.Stderr, "resume: run %s panicked: %v\n", t.Corr, r)
					perr := fmt.Errorf("resume panic: %v", r)
					k.ResumeFinalize(t.Corr, perr)
					cutOff.finished(ctx, t, "", perr)
				}
			}()
			rctx, cancel := cutOff.bounded(rctx, t)
			defer cancel()
			stopped := func() bool { return false }
			if t.AnswerTo != nil && t.WakeScheduleID == "" && cutOff.follow != nil {
				stopped = cutOff.follow(t.Corr, *t.AnswerTo)
				defer stopped() // also when the run panics
			}
			defer next()
			var answer string
			var rerr error
			switch t.Kind {
			case resume.KindAssured:
				budget := t.AssureBudget
				if budget <= 0 {
					budget = 1
				}
				answer, _, rerr = k.RunnerService().RunAssured(rctx, t.Corr, t.Intent, budget)
			case resume.KindRetry:
				if prof != nil && prof.RetryPolicy != nil && prof.RetryPolicy.MaxAttempts > 1 {
					answer, rerr = k.RunnerService().RunWithRetry(rctx, t.Corr, t.Intent, *prof.RetryPolicy)
				} else {
					answer, rerr = k.RunnerService().RunWith(rctx, t.Corr, t.Intent)
				}
			default:
				answer, rerr = k.RunnerService().RunWith(rctx, t.Corr, t.Intent)
			}
			// The resumer owns the ticket: clear it on a clean/failed terminal, keep
			// it if a NEW shutdown interrupted the resumed run.
			k.ResumeFinalize(t.Corr, rerr)
			if stopped() && errors.Is(rerr, context.Canceled) {
				return // /stop has answered
			}
			cutOff.finished(ctx, t, answer, rerr)
		}()
	}
	quarantined := len(tickets) - resumed
	if resumed == 0 {
		return fmt.Sprintf("none resumable (%d quarantined)", quarantined)
	}
	if quarantined > 0 {
		return fmt.Sprintf("%d run(s) resumed, %d quarantined", resumed, quarantined)
	}
	return fmt.Sprintf("%d run(s) resumed", resumed)
}
