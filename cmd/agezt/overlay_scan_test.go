// SPDX-License-Identifier: MIT

package main

import (
	"testing"

	"github.com/agezt/agezt/kernel/event"
)

// A run that went on after a restart and was cut off again is closed as abandoned; else
// it would be shown as running for ever.
func TestAResumedRunIsOpenAgain(t *testing.T) {
	scan := newRunScan()
	for _, kind := range []event.Kind{event.KindTaskReceived, event.KindTaskFailed, event.KindTaskReceived} {
		scan.observe(&event.Event{Kind: kind, CorrelationID: "c1", Payload: []byte(`{"intent":"x"}`)})
	}
	if got := scan.orphans(); len(got) != 1 {
		t.Fatalf("open runs: %+v", got)
	}
	scan.observe(&event.Event{Kind: event.KindTaskCompleted, CorrelationID: "c1"})
	if got := scan.orphans(); len(got) != 0 {
		t.Errorf("open runs after the end: %+v", got)
	}
}

func TestAWorkflowCutOffIsFound(t *testing.T) {
	scan := newRunScan()
	add := func(kind event.Kind, corr, name string) {
		scan.observe(&event.Event{Kind: kind, CorrelationID: corr, Subject: "workflow." + name})
	}
	add(event.KindWorkflowStarted, "c1", "outer")
	add(event.KindWorkflowStarted, "c1", "inner")
	add(event.KindWorkflowCompleted, "c1", "inner")
	add(event.KindWorkflowStarted, "c2", "outer")
	add(event.KindWorkflowFailed, "c2", "outer")
	if len(scan.workflows) != 1 || scan.workflows["c1 workflow.outer"] == nil {
		t.Errorf("open: %v", scan.workflows)
	}
}
