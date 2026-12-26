package main

// Provenance: SPDX-License-Identifier: MIT cmd/agt schedule text-formatter helper
//             (scheduleTargetStatusText).
//             Extracted from schedule_ops.go during Day 211 god-file refactor (#58).
//             Public API unchanged.

import (
	"strings"
)

func scheduleTargetStatusText(m map[string]any) string {
	status, _ := m["target_status"].(string)
	errText, _ := m["target_error"].(string)
	status = strings.TrimSpace(status)
	errText = strings.TrimSpace(errText)
	if strings.EqualFold(status, "blocked") || errText != "" {
		if errText == "" {
			return "blocked"
		}
		return "blocked (" + errText + ")"
	}
	if strings.EqualFold(status, "ready") {
		return "ready"
	}
	return ""
}
