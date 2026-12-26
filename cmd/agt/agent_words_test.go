// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestSlugOf(t *testing.T) {
	for in, want := range map[string]string{
		"Cook": "cook", " Weekly Report ": "weekly-report", "cook_2.0": "cook_2.0", "-x-": "x",
		"Al\u0131\u015fveri\u015f Yard\u0131mc\u0131s\u0131": "alisveris-yardimcisi", "\u0130ZM\u0130R": "izmir", "\u4f60": "",
		strings.Repeat("a", 80): strings.Repeat("a", 64),
	} {
		if got := slugOf(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
	if id := "01MAT4K2EKQQ7JV6CNFK4CMKGX"; agentNamed(id) != id || agentNamed("--json") != "--json" || agentNamed("Cook") != "cook" {
		t.Error("an id and a flag stay as they are")
	}
}

func TestPrintAgents(t *testing.T) {
	var out bytes.Buffer
	printAgents(&out, []map[string]any{
		{"slug": "cook", "enabled": true, "soul": "You plan meals\nfor two", "model": "m1"},
		{"slug": "clerk", "enabled": false, "description": "Files the mail"},
		{"slug": "guard", "enabled": true, "status": map[string]any{"active_run_count": float64(1), "policy_denied_count": float64(2)}},
	})
	for _, want := range []string{"cook                  ready    You plan meals for two · m1\n", "clerk                 paused   Files the mail\n", "guard                 working   · refused 2 times\n"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("missing %q in\n%s", want, out.String())
		}
	}
}
