// SPDX-License-Identifier: MIT

package main

import (
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/kernel/ulid"
	"github.com/agezt/agezt/plugins/builtinguardians"
)

// look is what the daemon sees before a guardian on a timer asks a model.
type look struct {
	nothing string // the answer when there is nothing to look at; "" lets the guardian run
	code    string // the fingerprint of the code there is, for the next review
	seq     *int64 // how far the journal reached when the sweep looked, for the next sweep
}

// lookedToKey is where the firing of a sweep records how far the journal reached.
const lookedToKey = "looked_to_seq"

const (
	noTrouble = "Nothing failed, stopped or hung since the last check, so no model was asked."
	noStuck   = "No run failed or is at work for long, so no model was asked."
)

// A run at work for longer than longRun, or more than manyRuns at a time, is something
// for the guardians to judge.
const (
	longRun  = 10 * time.Minute
	manyRuns = 20
)

// stuckSigns and healthSigns are the events that give the guardians something to
// judge. What they are told to look for in a soul has its event here.
var (
	stuckSigns  = []event.Kind{event.KindTaskFailed, event.KindTaskAbandoned, event.KindAnomalyDetected}
	healthSigns = append([]event.Kind{
		event.KindHalt, event.KindJournalRecovered, event.KindChannelError, event.KindBudgetExceeded,
		event.KindProviderFallback, event.KindProviderBreakerOpen, event.KindRateLimited,
	}, stuckSigns...)
)

// guardianLook says whether a guardian that a timer wakes would find anything. It
// speaks only for the guardians as AGEZT ships them, on the schedules it made, and
// whenever it cannot tell, the guardian looks for itself.
func guardianLook(k *kernelruntime.Kernel, workspace string, ent cadence.Entry, prof *agentapi.Profile, now time.Time) look {
	if prof == nil || ent.Source != "system" || !builtinguardians.AsShipped(*prof, ent.Intent) {
		return look{}
	}
	switch prof.Slug {
	case builtinguardians.CodeGuardian:
		code, leaveOut := codeReview(k, workspace, ent.ID)
		if leaveOut {
			return look{nothing: noCodeToReview, code: code}
		}
		return look{code: code}
	case builtinguardians.StuckGuardian, builtinguardians.HealthGuardian:
		// Read first: what comes in while the sweep looks is for the next one.
		seq, _ := k.Journal().Head()
		signs, answer := stuckSigns, noStuck
		if prof.Slug == builtinguardians.HealthGuardian {
			signs, answer = healthSigns, noTrouble
			if k.LifecycleService().IsHalted() {
				answer = ""
			}
		}
		if !workAsUsual(k.LifecycleService().ActiveRunIDs(), now) || !quiet(k.Journal(), ent.ID, signs) {
			answer = ""
		}
		return look{nothing: answer, seq: &seq}
	}
	return look{}
}

// workAsUsual reports whether no run is at work for long, and not many are.
func workAsUsual(runs []string, now time.Time) bool {
	if len(runs) > manyRuns {
		return false
	}
	for _, id := range runs {
		// A run's id says when it was made.
		began, ok := ulid.Time(strings.TrimPrefix(id, "run-"))
		if !ok || now.Sub(began) > longRun {
			return false
		}
	}
	return true
}

// quiet reports whether none of the signs came into the journal since the last
// completed firing of the schedule looked. The place in the journal decides, not the
// clock: two events can share a millisecond.
func quiet(j *journal.Journal, scheduleID string, signs []event.Kind) bool {
	last, err := lastCompletedFiring(j, scheduleID)
	if err != nil {
		return false
	}
	texts := make([]string, len(signs))
	for i, s := range signs {
		texts[i] = string(s)
	}
	// The time only ends the reading; the margin is for a clock that was set back.
	since := max(last.at-time.Hour.Milliseconds(), 0)
	found := false
	err = j.RangeBackAny(texts, since, func(e *event.Event) bool {
		found = e.Seq > last.seq && slices.Contains(signs, e.Kind) && !onPurpose(e)
		return !found
	})
	return err == nil && !found
}

// onPurpose tells a stop that somebody wanted from trouble: the daemon shutting down,
// and a run that was canceled.
func onPurpose(e *event.Event) bool {
	var p struct {
		Shutdown bool   `json:"shutdown"`
		Reason   string `json:"reason"`
	}
	if json.Unmarshal(e.Payload, &p) != nil {
		return false
	}
	return e.Kind == event.KindHalt && p.Shutdown || e.Kind == event.KindTaskFailed && p.Reason == "canceled"
}
