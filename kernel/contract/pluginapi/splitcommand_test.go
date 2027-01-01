// SPDX-License-Identifier: MIT

package pluginapi

import (
	"slices"
	"testing"
)

func TestSplitCommand(t *testing.T) {
	for in, want := range map[string][]string{
		`"C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel run home`: {`C:\Program Files (x86)\cloudflared\cloudflared.exe`, "tunnel", "run", "home"},
		"  a\tb 'c d' ''": {"a", "b", "c d", ""},
		"":                nil,
	} {
		if got, err := SplitCommand(in); err != nil || !slices.Equal(got, want) {
			t.Errorf("%q: %q, %v", in, got, err)
		}
	}
	if _, err := SplitCommand(`a "b`); err == nil {
		t.Error("a quote without its end was accepted")
	}
}
