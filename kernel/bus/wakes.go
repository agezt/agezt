// SPDX-License-Identifier: MIT

package bus

import (
	"context"
	"encoding/json"
	"slices"

	"github.com/agezt/agezt/kernel/event"
)

// MatchEvent reports whether an event is one that pattern asks for. People and agents
// name an event by what happened ("task.failed", "budget.exceeded"), which is its kind;
// some events are better named by where they were sent ("board.dm.<slug>",
// "pulse.observer.<name>"), which is their subject. Both are answered. The second result
// is the name that fitted.
func MatchEvent(pattern string, ev *event.Event) (string, bool) {
	if MatchSubject(pattern, ev.Subject) {
		return ev.Subject, true
	}
	if MatchSubject(pattern, string(ev.Kind)) {
		return string(ev.Kind), true
	}
	return "", false
}

// StoppedRun reports whether ev only says that somebody stopped a run. `agt halt` does that
// to every run, so it is no reason to start work once everything goes on.
func StoppedRun(ev *event.Event) bool {
	var p struct {
		Reason string `json:"reason"`
	}
	return ev.Kind == event.KindTaskFailed && json.Unmarshal(ev.Payload, &p) == nil && p.Reason == "canceled"
}

type causeKey struct{}

// WithCause says that what runs under ctx was started by an event of the run corr.
func WithCause(ctx context.Context, corr string) context.Context {
	if corr == "" {
		return ctx
	}
	return context.WithValue(ctx, causeKey{}, corr)
}

// CauseFrom is the run whose event started this one, or "".
func CauseFrom(ctx context.Context) string {
	corr, _ := ctx.Value(causeKey{}).(string)
	return corr
}

// CausePayloadKey carries CauseFrom in standing.fired and workflow.started.
const CausePayloadKey = "woken_by"

// maxTrackedRuns bounds Wakes; the oldest run is forgotten first.
const maxTrackedRuns = 2048

// Wakes knows which rules (standing orders, workflows) led to a run, directly or through
// other rules and sub-agents. A rule is not to be started by what it started itself:
// "when a run finishes" would otherwise go round for ever, at one paid run per cooldown.
//
// It learns from the events alone. Not safe for use by several goroutines.
type Wakes struct {
	rules map[string][]string // run → the rules that led to it
	order []string
}

// Learn takes in one event.
func (w *Wakes) Learn(ev *event.Event) {
	switch ev.Kind {
	case event.KindStandingFired, event.KindWorkflowStarted, event.KindSubAgentSpawned, event.KindTaskReceived:
	default:
		return
	}
	var p struct {
		ID    string `json:"id"`
		Cause string `json:"woken_by"`
		Child string `json:"child_correlation"`

		// A run says itself which order it belongs to: one that a tool started under an
		// id of its own, or one that goes on after a restart.
		Standing string `json:"standing_id"`
		Parent   string `json:"parent_correlation"`
	}
	if json.Unmarshal(ev.Payload, &p) != nil {
		return
	}
	switch ev.Kind {
	case event.KindSubAgentSpawned:
		w.set(p.Child, w.rules[ev.CorrelationID])
		return
	case event.KindTaskReceived:
		p.ID, p.Cause = p.Standing, p.Parent
		if p.ID == "" && w.rules[ev.CorrelationID] == nil {
			w.set(ev.CorrelationID, w.rules[p.Parent])
		}
	}
	if p.ID == "" {
		return
	}
	// A workflow started by an agent runs under that agent's correlation; what led to
	// the run so far stays.
	led := []string{p.ID}
	for _, id := range append(append([]string{}, w.rules[p.Cause]...), w.rules[ev.CorrelationID]...) {
		if !slices.Contains(led, id) {
			led = append(led, id)
		}
	}
	w.set(ev.CorrelationID, led)
}

func (w *Wakes) set(run string, rules []string) {
	if run == "" || len(rules) == 0 {
		return
	}
	if w.rules == nil {
		w.rules = map[string][]string{}
	}
	if _, known := w.rules[run]; !known {
		w.order = append(w.order, run)
		if len(w.order) > maxTrackedRuns {
			delete(w.rules, w.order[0])
			w.order = w.order[1:]
		}
	}
	w.rules[run] = rules
}

// LedTo reports whether rule is among those that led to run.
func (w *Wakes) LedTo(rule, run string) bool {
	return slices.Contains(w.rules[run], rule)
}
