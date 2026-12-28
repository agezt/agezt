// SPDX-License-Identifier: MIT

package loopcfg

import (
	"context"
	"encoding/json"
	"maps"
	"slices"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/modules/runs/agent"
)

// more_tools is made for each run, so the guards that walk the tools of the daemon do not
// see it. A tool with a capability that nobody knows is denied.
func TestMoreTools_DeclaresAGovernedCapability(t *testing.T) {
	in := json.RawMessage(`{"names":["db"]}`)
	axis := moreTools{}.Definition().Capability.For(in)
	if !edict.KnownCapability(axis) {
		t.Fatalf("more_tools resolves to %q, which Edict does not know", axis)
	}
	if out := edict.New(edict.Options{}).Decide(edict.Capability(axis), string(in)); out.Decision != edict.DecisionAllow {
		t.Fatalf("more_tools decides %v (%s)", out.Decision, out.Reason)
	}
}

type briefTool struct{ name, brief string }

func (b briefTool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{Name: b.name, Brief: b.brief, Description: "Does " + b.name + ". More about it."}
}
func (briefTool) Invoke(context.Context, json.RawMessage) (toolapi.Result, error) {
	return toolapi.Result{}, nil
}

func TestWithMoreTools(t *testing.T) {
	tools := map[string]toolapi.Tool{}
	add := func(names ...string) {
		for _, n := range names {
			name, brief, _ := strings.Cut(n, "=")
			tools[name] = briefTool{name, brief}
		}
	}
	offered := func(limit int) string {
		out, pick := withMoreTools(tools, limit)
		var defs []toolapi.ToolDef
		for _, name := range slices.Sorted(maps.Keys(out)) {
			defs = append(defs, out[name].Definition())
		}
		if pick != nil {
			defs, _ = pick(context.Background(), agent.ToolSelectionRequest{Tools: defs})
		}
		var names []string
		for _, d := range defs {
			names = append(names, d.Name)
		}
		return strings.Join(names, " ")
	}
	add("file", "shell", "browser.tabs=open tabs", "db=tables", "runs=earlier work", "world=who is who")
	for limit, want := range map[int]string{0: "browser.tabs db file runs shell world", 6: "browser.tabs db file runs shell world", 3: "file more_tools shell"} {
		if got := offered(limit); got != want {
			t.Errorf("limit %d: %s, want %s", limit, got, want)
		}
	}
	add("mcp_git_log")
	if got := offered(3); got != "file mcp_git_log more_tools shell" {
		t.Errorf("few attached tools stay: %s", got)
	}
	add("mcp_git_diff", "forge_convert", "mcp")
	if got := offered(3); got != "file mcp more_tools shell" {
		t.Errorf("many attached tools are listed: %s", got)
	}

	out, _ := withMoreTools(tools, 3)
	list := out[moreToolsName].Definition().Description
	for _, want := range []string{"\n- db: tables\n", "\n- mcp_git_log: Does mcp_git_log."} {
		if !strings.Contains(list, want) {
			t.Errorf("the list lacks %q: %s", want, list)
		}
	}
	for in, want := range map[string]string{
		`{"names":["db","runs"]}`:         "Loaded: db, runs.",
		`{"names":["db","browser_tabs"]}`: "Loaded: db, browser.tabs. You",
		`{"names":["db","nope"]}`:         "Not in the list: nope.",
		`{"names":[]}`:                    "It has: browser.tabs, db, forge_convert,",
	} {
		res, err := out[moreToolsName].Invoke(context.Background(), json.RawMessage(in))
		if err != nil || !strings.Contains(res.Output, want) || res.IsError == strings.Contains(in, "db") {
			t.Errorf("%s: %+v %v", in, res, err)
		}
	}
}
