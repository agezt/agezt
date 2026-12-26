// SPDX-License-Identifier: MIT

package bus

import (
	"encoding/json"
	"fmt"
	"testing"

	"github.com/agezt/agezt/kernel/event"
)

func TestMatchEventBySubjectOrKind(t *testing.T) {
	failed := &event.Event{Subject: "agent.agent-run-1.task", Kind: event.KindTaskFailed}
	for pattern, want := range map[string]string{
		"task.failed":    "task.failed",
		"task.*":         "task.failed",
		"*.failed":       "task.failed",
		"agent.>":        "agent.agent-run-1.task",
		"task.completed": "",
		"task":           "",
	} {
		if got, ok := MatchEvent(pattern, failed); got != want || ok != (want != "") {
			t.Errorf("%s: %q %v, want %q", pattern, got, ok, want)
		}
	}
}

func TestWakesFollowsRulesAndSubAgents(t *testing.T) {
	learn := func(w *Wakes, kind event.Kind, corr string, payload map[string]any) {
		raw, _ := json.Marshal(payload)
		w.Learn(&event.Event{Kind: kind, CorrelationID: corr, Payload: raw})
	}
	var w Wakes
	learn(&w, event.KindStandingFired, "run-a", map[string]any{"id": "A"})
	learn(&w, event.KindSubAgentSpawned, "run-a", map[string]any{"child_correlation": "run-a-sub"})
	learn(&w, event.KindWorkflowStarted, "run-b", map[string]any{"id": "B", CausePayloadKey: "run-a-sub"})
	learn(&w, event.KindTaskReceived, "run-d", map[string]any{"standing_id": "D"})
	learn(&w, event.KindTaskReceived, "run-e", map[string]any{"parent_correlation": "run-d"})
	for _, tc := range []struct {
		rule, run string
		want      bool
	}{
		{"A", "run-a", true}, {"A", "run-a-sub", true}, {"A", "run-b", true}, {"B", "run-b", true},
		{"D", "run-d", true}, {"D", "run-e", true}, {"B", "run-a", false}, {"A", "run-c", false}, {"A", "", false},
	} {
		if got := w.LedTo(tc.rule, tc.run); got != tc.want {
			t.Errorf("LedTo(%s, %s) = %v", tc.rule, tc.run, got)
		}
	}
	for i := range maxTrackedRuns + 10 {
		learn(&w, event.KindStandingFired, fmt.Sprintf("run-%d", i), map[string]any{"id": "C"})
	}
	if len(w.rules) > maxTrackedRuns || len(w.order) != len(w.rules) || w.LedTo("A", "run-a") {
		t.Errorf("kept %d runs, %d in order", len(w.rules), len(w.order))
	}
}
