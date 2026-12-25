// SPDX-License-Identifier: MIT

// Provenance queries over the journal: correlation grouping (Why), the
// causation-ancestry walk (Causes), and the child->parent delegation link
// (ParentOf). Read from the newest event back; moved from kernel/runtime
// (Phase 3.1 C).

package journal

import (
	"encoding/json"
	"fmt"
	"slices"

	"github.com/agezt/agezt/kernel/event"
)

// Why returns every event with the same correlation_id as the named event,
// in seq order. It is the M0.5 form of `agt why` — useful to see what task
// produced an event. A richer tree-form view lands later.
func (j *Journal) Why(eventID string) ([]*event.Event, error) {
	target, err := j.byID(eventID)
	if err != nil {
		return nil, err
	}
	if target.CorrelationID == "" {
		// Singleton event with no correlation — just return it.
		return []*event.Event{target}, nil
	}
	return RunEvents(j, target.CorrelationID)
}

// byID finds one event, reading from the newest.
func (j *Journal) byID(id string) (found *event.Event, err error) {
	err = j.RangeBack(id, 0, func(e *event.Event) bool {
		if e.ID == id {
			found = e
		}
		return found == nil
	})
	if err == nil && found == nil {
		err = fmt.Errorf("journal: event %s not found", id)
	}
	return found, err
}

// Causes returns the causation ancestry of an event: the chain of events linked
// by causation_id from the root cause down to (and including) the target,
// ordered oldest-first (root → … → target). This is the provenance walk
// SPEC-01 §7.1 describes ("agt why walks the chain backwards"), and it is
// distinct from Why, which groups by correlation_id.
//
// Causation crosses correlation boundaries where correlation cannot: a Pulse
// delta/salience/initiative event carries its OWN per-chain correlation but
// links to the originating tick (a different correlation) only via causation_id
// — so the tick is reachable here yet invisible to Why. Likewise a channel
// reply links to the inbound message that caused it.
//
// The walk only goes back, so that a forged causation loop ends it too. It stops at
// the root
// (causation_id == "") or a dangling link (the referenced parent is absent).
// Returns the target alone when it has no causation parent.
func (j *Journal) Causes(eventID string) ([]*event.Event, error) {
	// A cause is journaled before what it causes, so one read from the newest event
	// back meets the whole chain in turn.
	var chain []*event.Event
	next := eventID
	err := j.RangeBack("", 0, func(e *event.Event) bool {
		if e.ID == next {
			chain = append(chain, e)
			next = e.CausationID
		}
		return next != ""
	})
	if err != nil {
		return nil, err
	}
	if len(chain) == 0 {
		return nil, fmt.Errorf("journal: event %s not found", eventID)
	}
	slices.Reverse(chain)
	return chain, nil
}

// ParentOf returns the lead run's correlation for a sub-agent run, or "" if
// childCorr was not spawned via delegation (M42). It scans the journal for a
// subagent.spawned event whose payload names childCorr as its child — the
// spawn lives under the PARENT correlation, so this is the only way to walk
// child→parent (the parent→child direction is already visible because the
// spawn is in the parent's own chain). The newest one counts.
func (j *Journal) ParentOf(childCorr string) string {
	if childCorr == "" {
		return ""
	}
	parent := ""
	_ = j.RangeAboutRun(childCorr, func(e *event.Event) bool {
		if e.Kind != event.KindSubAgentSpawned {
			return true
		}
		var p struct {
			Child  string `json:"child_correlation"`
			Parent string `json:"parent"`
		}
		if json.Unmarshal(e.Payload, &p) == nil && p.Child == childCorr {
			parent = p.Parent
		}
		return parent == ""
	})
	return parent
}
