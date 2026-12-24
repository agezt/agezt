// SPDX-License-Identifier: MIT

package health

import (
	"strings"
	"testing"
)

// TestCheckMeshHopLimit_ValidOverride: a valid AGEZT_MESH_MAX_HOPS is reported OK with
// its effective value (M213).
func TestCheckMeshHopLimit_ValidOverride(t *testing.T) {
	t.Setenv("AGEZT_MESH_MAX_HOPS", "4")
	c := checkMeshHopLimit()
	if c.Status != StatusOK {
		t.Fatalf("valid override should be OK, got %s: %s", c.Status, c.Detail)
	}
	if !strings.Contains(c.Detail, "= 4") {
		t.Errorf("detail should report the effective limit: %q", c.Detail)
	}
}

// TestCheckMeshHopLimit_InvalidWarns: an invalid AGEZT_MESH_MAX_HOPS (which the daemon
// silently ignores) is surfaced as a WARN with a fix hint.
func TestCheckMeshHopLimit_InvalidWarns(t *testing.T) {
	for _, bad := range []string{"abc", "0", "-3", "9999"} {
		t.Setenv("AGEZT_MESH_MAX_HOPS", bad)
		c := checkMeshHopLimit()
		if c.Status != StatusWarn {
			t.Errorf("%q should WARN, got %s", bad, c.Status)
		}
		if !strings.Contains(c.Detail, "invalid") || c.Hint == "" {
			t.Errorf("%q: detail=%q hint=%q", bad, c.Detail, c.Hint)
		}
	}
}

func TestMeshChecks(t *testing.T) {
	node := func(name, auth string, up bool) any {
		return map[string]any{"name": name, "auth": auth, "reachable": up, "local": false}
	}
	local := map[string]any{"name": "local", "local": true, "reachable": true}
	for _, tc := range []struct {
		name  string
		res   map[string]any
		want  []Status
		words string // in the last check
	}{
		{"alone", map[string]any{"nodes": []any{local}}, []Status{StatusOK}, "single-node"},
		{"all up", map[string]any{"nodes": []any{local, node("a", "token", true), node("b", "token", true)}}, []Status{StatusOK, StatusOK}, "all 2 peer(s)"},
		{"one down", map[string]any{"nodes": []any{local, node("a", "token", true), node("b", "token", false)}}, []Status{StatusWarn, StatusOK}, "all 2 peer(s)"},
		{"one open", map[string]any{"nodes": []any{local, node("a", "token", true), node("b", "none", true)}}, []Status{StatusOK, StatusWarn}, "1/2 peer(s) have no token — unauthenticated delegation: b"},
		{"bad list", map[string]any{"nodes": []any{local}, "error": "expected name=url"}, []Status{StatusWarn}, "malformed: expected name=url"},
	} {
		got := meshChecks(tc.res)
		if len(got) != len(tc.want) {
			t.Fatalf("%s: %+v", tc.name, got)
		}
		for i, c := range got {
			if c.Status != tc.want[i] || c.Status == StatusWarn && c.Hint == "" {
				t.Errorf("%s: %+v, want %s", tc.name, c, tc.want[i])
			}
		}
		if last := got[len(got)-1]; !strings.Contains(last.Detail, tc.words) {
			t.Errorf("%s: %q lacks %q", tc.name, last.Detail, tc.words)
		}
	}
}
