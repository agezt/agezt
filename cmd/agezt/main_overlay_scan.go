// SPDX-License-Identifier: MIT

package main

// Provenance: Orphan-run reconciliation (orphanRun + runScan types + newRunScan +
//             observe + orphans + reconcileOrphanRuns). Extracted from
//             main_overlay.go during Day 211 god-file refactor (#56). Public API
//             unchanged.

import (
	"encoding/json"
	"maps"
	"slices"
	"sort"
	"time"

	"github.com/agezt/agezt/kernel/event"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
)

type orphanRun struct {
	Corr      string
	Intent    string
	StartedMS int64
}
type runScan struct {
	received  map[string]*orphanRun
	completed map[string]bool
	failed    map[string]bool
	abandoned map[string]bool
	workflows map[string]*event.Event // started and not ended, by run and name
}

func newRunScan() *runScan {
	return &runScan{
		received:  map[string]*orphanRun{},
		completed: map[string]bool{},
		failed:    map[string]bool{},
		abandoned: map[string]bool{},
		workflows: map[string]*event.Event{},
	}
}
func (s *runScan) observe(e *event.Event) {
	switch e.Kind {
	case event.KindTaskReceived:
		o := &orphanRun{Corr: e.CorrelationID, StartedMS: e.TSUnixMS}
		var p struct {
			Intent string `json:"intent"`
		}
		_ = json.Unmarshal(e.Payload, &p)
		o.Intent = p.Intent
		s.received[e.CorrelationID] = o
		// A run that goes on after a restart is open again.
		delete(s.completed, e.CorrelationID)
		delete(s.failed, e.CorrelationID)
		delete(s.abandoned, e.CorrelationID)
	case event.KindWorkflowStarted:
		s.workflows[e.CorrelationID+" "+e.Subject] = e
	case event.KindWorkflowCompleted, event.KindWorkflowFailed:
		delete(s.workflows, e.CorrelationID+" "+e.Subject)
	case event.KindTaskCompleted:
		s.completed[e.CorrelationID] = true
	case event.KindTaskFailed:
		s.failed[e.CorrelationID] = true
	case event.KindTaskAbandoned:
		s.abandoned[e.CorrelationID] = true
	}
}
func (s *runScan) orphans() []orphanRun {
	var out []orphanRun
	for corr, o := range s.received {
		if !s.completed[corr] && !s.failed[corr] && !s.abandoned[corr] {
			out = append(out, *o)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].StartedMS != out[j].StartedMS {
			return out[i].StartedMS < out[j].StartedMS
		}
		return out[i].Corr < out[j].Corr
	})
	return out
}
func reconcileOrphanRuns(k *kernelruntime.Kernel) (int, error) {
	scan := newRunScan()
	if err := k.Journal().RangeKinds(func(e *event.Event) error {
		scan.observe(e)
		return nil
	}, event.KindTaskReceived, event.KindTaskCompleted, event.KindTaskFailed, event.KindTaskAbandoned,
		event.KindWorkflowStarted, event.KindWorkflowCompleted, event.KindWorkflowFailed); err != nil {
		return 0, err
	}
	orphans := scan.orphans()
	for _, o := range orphans {
		_, _ = k.Bus().Publish(event.Spec{
			Subject:       "task",
			Kind:          event.KindTaskAbandoned,
			Actor:         "kernel",
			CorrelationID: o.Corr,
			Payload: map[string]any{
				"intent":          o.Intent,
				"reason":          "daemon restart: run was in-flight and never completed",
				"started_unix_ms": o.StartedMS,
			},
		})
	}
	// A workflow does not go on after a restart. Say so, instead of "running" for ever.
	for _, key := range slices.Sorted(maps.Keys(scan.workflows)) {
		started := scan.workflows[key]
		var p struct {
			ID     string `json:"id"`
			Name   string `json:"name"`
			Source string `json:"source"`
			Runner string `json:"runner"`
		}
		_ = json.Unmarshal(started.Payload, &p)
		_, _ = k.Bus().Publish(event.Spec{
			Subject:       started.Subject,
			Kind:          event.KindWorkflowFailed,
			Actor:         "workflow",
			CorrelationID: started.CorrelationID,
			Payload: map[string]any{"id": p.ID, "name": p.Name, "source": p.Source, "runner": p.Runner,
				// An old one, from before this was looked at, is no news.
				"stale": time.Since(time.UnixMilli(started.TSUnixMS)) > 24*time.Hour,
				"error": "AGEZT stopped while it ran. It does not go on by itself; run it again if it is still needed"},
		})
	}
	return len(orphans) + len(scan.workflows), nil
}
