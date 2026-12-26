// SPDX-License-Identifier: MIT

package main

import (
	"encoding/json"
	"testing"
)

func TestWorkflowStart(t *testing.T) {
	for want, w := range map[string]map[string]any{
		"when you run it": {"trigger_kind": "manual"},
		"every 1h":        {"trigger_kind": "cron", "trigger_detail": "every 1h"},
		"on task.failed":  {"trigger_kind": "event", "trigger_detail": "task.failed"},
		"webhook":         {"trigger_kind": "webhook"},
	} {
		if got := workflowStart(w); got != want {
			t.Errorf("%v: %q, want %q", w, got, want)
		}
	}
	var w any
	_ = json.Unmarshal([]byte(`{"nodes":[{"type":"llm"},{"type":"trigger","config":{"kind":"cron"}}]}`), &w)
	if got := workflowTrigger(w); got != "cron" || workflowTrigger(nil) != "" {
		t.Errorf("trigger %q", got)
	}
}
