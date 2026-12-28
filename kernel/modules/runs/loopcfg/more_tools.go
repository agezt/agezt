// SPDX-License-Identifier: MIT

package loopcfg

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"

	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/modules/runs/agent"
	"github.com/agezt/agezt/kernel/modules/runs/prompt"
)

// moreToolsName is the tool that shows the model, by a line each, the tools it does not see
// in full, and loads them.
const moreToolsName = "more_tools"

// withMoreTools keeps rarely used tools out of the requests of a run that has more than
// limit tools. Every definition goes with every step, and most tasks need few of them. The
// ones with a Brief are only listed. Attached MCP tools and forged ones are listed as well
// when the rest is still more than limit. limit <= 0 shows everything.
func withMoreTools(tools map[string]toolapi.Tool, limit int) (map[string]toolapi.Tool, agent.ToolSelector) {
	if _, taken := tools[moreToolsName]; taken || limit <= 0 || len(tools) <= limit {
		return tools, nil
	}
	lines := map[string]string{}
	attached := map[string]string{}
	for name, t := range tools {
		def := t.Definition()
		switch {
		case def.Brief != "":
			lines[name] = def.Brief
		case strings.HasPrefix(name, "mcp_"), strings.HasPrefix(name, "forge_"):
			attached[name] = strutil.Ellipsis(strings.Join(strings.Fields(prompt.FirstSentence(def.Description)), " "), 120, "…")
		}
	}
	if len(tools)-len(lines) > limit {
		maps.Copy(lines, attached)
	}
	if len(lines) < 3 { // the list and the step to load from it cost more than one or two tools
		return tools, nil
	}
	out := maps.Clone(tools)
	out[moreToolsName] = moreTools{lines: lines}
	deferred := make(map[string]bool, len(lines))
	for name := range lines {
		deferred[name] = true
	}
	return out, agent.DeferredToolSelector(moreToolsName, deferred)
}

type moreTools struct{ lines map[string]string }

func (t moreTools) Definition() toolapi.ToolDef {
	var b strings.Builder
	b.WriteString("Loads tools that you have but do not see in full. When one of these fits the task better than what you see, load it first; you can call it in the next step:")
	for _, name := range slices.Sorted(maps.Keys(t.lines)) {
		b.WriteString("\n- " + name)
		if line := t.lines[name]; line != "" {
			b.WriteString(": " + line)
		}
	}
	return toolapi.ToolDef{
		Name:        moreToolsName,
		LoadsTools:  true,
		Description: b.String(),
		InputSchema: json.RawMessage(`{"type":"object","properties":{"names":{"type":"array","items":{"type":"string"}}},"required":["names"]}`),
		// It only shows the agent what it has, which is what CapIntrospect governs. An
		// undeclared capability is denied.
		Capability: toolapi.ToolCapability{Name: string(edict.CapIntrospect)},
		Effect: toolapi.ToolEffect{
			Class:             toolapi.EffectReadOnly,
			PredictedEffects:  []string{"Show the agent the full description of tools it already has."},
			AffectedResources: []string{"tool schema context"},
			Confidence:        0.95,
		},
	}
}

func (t moreTools) Invoke(_ context.Context, raw json.RawMessage) (toolapi.Result, error) {
	var loaded, unknown []string
	for _, name := range agent.LoadedTools(raw) {
		name = agent.ListedName(name, t.lines)
		if _, ok := t.lines[name]; ok {
			loaded = append(loaded, name)
		} else {
			unknown = append(unknown, name)
		}
	}
	out := ""
	if len(loaded) > 0 {
		out = "Loaded: " + strings.Join(loaded, ", ") + ". You can call them now."
	}
	if len(unknown) > 0 || len(loaded) == 0 {
		out = strings.TrimSpace(fmt.Sprintf("%s\nNot in the list: %s. It has: %s.", out, strings.Join(unknown, ", "), strings.Join(slices.Sorted(maps.Keys(t.lines)), ", ")))
	}
	return toolapi.Result{Output: out, IsError: len(loaded) == 0}, nil
}
