package main

// Provenance: SPDX-License-Identifier: MIT cmd/agt `status` typed helpers
//             (intOfStatus, fmtUptime). Extracted from status.go during Day 211
//             god-file refactor (#81). Public API unchanged.

import (
	"fmt"

	"github.com/agezt/agezt/cmd/agt/format"
)

func intOfStatus(v any) int64 {
	switch n := v.(type) {
	case float64:
		return int64(n)
	case int64:
		return n
	case int:
		return int64(n)
	}
	return 0
}
func fmtUptime(secs int64) string { return format.Uptime(secs) }

// tunnelLine says where the tunnel leads, or what is wrong with it.
func tunnelLine(tun map[string]any) string {
	service, _ := tun["service"].(string)
	url, _ := tun["url"].(string)
	problem, _ := tun["problem"].(string)
	guessed, _ := tun["guessed"].(bool)
	switch {
	case problem != "":
		return fmt.Sprintf("NOT WORKING (%s): %s", service, problem)
	case url == "":
		return service + ", has not said its address yet"
	case guessed:
		return fmt.Sprintf("%s (%s; the first address it printed, so look before you open it)", url, service)
	}
	return fmt.Sprintf("%s (%s)", url, service)
}
