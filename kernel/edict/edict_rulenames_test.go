// SPDX-License-Identifier: MIT

package edict

import (
	"slices"
	"testing"
)

func denyTexts(rules []HardDenyRule) []string {
	var out []string
	for _, r := range rules {
		if IsRuntimeRule(r.Name) {
			out = append(out, r.Substring)
		}
	}
	return out
}

func add(n int, text string) PolicyChange {
	return PolicyChange{Action: "deny.add", Name: runtimeRuleName(n), Substring: text}
}

func rm(n int) PolicyChange { return PolicyChange{Action: "deny.rm", Name: runtimeRuleName(n)} }

// A restart must not rename the rules: the journal knows them by name.
func TestDenyRulesKeepTheirNamesOverRestarts(t *testing.T) {
	var journal []PolicyChange
	boot := func() *Engine {
		e := New(Options{})
		e.ApplyOverlay(ProjectPolicyChanges(journal))
		return e
	}
	deny := func(e *Engine, text string) string {
		t.Helper()
		r, err := e.AddHardDeny(HardDenyRule{Substring: text})
		if err != nil {
			t.Fatal(err)
		}
		journal = append(journal, PolicyChange{Action: "deny.add", Name: r.Name, Substring: text})
		return r.Name
	}
	allow := func(e *Engine, name string) {
		t.Helper()
		if ok, err := e.RemoveHardDeny(name); err != nil || !ok {
			t.Fatalf("remove %s = %v, %v", name, ok, err)
		}
		journal = append(journal, PolicyChange{Action: "deny.rm", Name: name})
	}
	check := func(e *Engine, want ...string) {
		t.Helper()
		if got := denyTexts(e.HardDenyRules()); !slices.Equal(got, want) {
			t.Fatalf("rules = %q, want %q", got, want)
		}
	}

	e := boot()
	deny(e, "aaa")
	second := deny(e, "bbb")
	third := deny(e, "ccc")
	allow(e, second)
	e = boot()
	check(e, "aaa", "ccc")
	deny(e, "ddd")
	check(e, "aaa", "ccc", "ddd")
	e = boot()
	check(e, "aaa", "ccc", "ddd")
	allow(e, third)
	e = boot()
	check(e, "aaa", "ddd")
}

// Journals written before the names were kept.
func TestTheFoldUnderstandsAnOldRestart(t *testing.T) {
	for name, tc := range map[string]struct {
		journal []PolicyChange
		want    []string
	}{
		"a new rule after it replaces none":      {[]PolicyChange{add(1, "a"), add(2, "b"), add(3, "c"), rm(2), add(3, "d")}, []string{"a", "c", "d"}},
		"a rule removed after it stays removed":  {[]PolicyChange{add(1, "a"), add(2, "b"), add(3, "c"), rm(2), rm(2)}, []string{"a"}},
		"both, twice":                            {[]PolicyChange{add(1, "a"), add(2, "b"), add(3, "c"), rm(1), add(3, "d"), rm(1), add(3, "e")}, []string{"c", "d", "e"}},
		"a removal of what never was":            {[]PolicyChange{add(2, "b"), rm(9)}, []string{"b"}},
		"a taken name without a gap is replaced": {[]PolicyChange{add(1, "a"), add(2, "b"), add(1, "z")}, []string{"z", "b"}},
	} {
		if got := denyTexts(ProjectPolicyChanges(tc.journal).DenyRules); !slices.Equal(got, tc.want) {
			t.Errorf("%s: %q, want %q", name, got, tc.want)
		}
	}
}

func TestRestoredRulesWithoutAUsableName(t *testing.T) {
	e := New(Options{})
	_, n := e.ApplyOverlay(PolicyOverlay{DenyRules: []HardDenyRule{
		{Name: "mkfs", Substring: "x"},
		{Name: "runtime[4]", Substring: "y"},
		{Name: "runtime[4]", Substring: "z"},
		{Name: "runtime[99999999999999999999]", Substring: "big"},
		{Name: "runtime[7]", Substring: " "},
	}})
	got := map[string]string{}
	for _, r := range e.HardDenyRules() {
		if IsRuntimeRule(r.Name) {
			got[r.Name] = r.Substring
		}
	}
	if n != 4 || len(got) != 4 || got["runtime[4]"] != "y" || got["runtime[5]"] != "x" || got["runtime[6]"] != "z" || got["runtime[7]"] != "big" {
		t.Errorf("restored %d: %v", n, got)
	}
}
