// SPDX-License-Identifier: MIT

package agent

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

// ToolSelectionRequest is the context a discovery layer receives before each
// provider call. It may return any subset of Tools; the loop will normalize that
// subset back to the original definitions by name so selectors cannot mutate
// schemas or invent tools.
type ToolSelectionRequest struct {
	Intent   string
	Iter     int
	Messages []llm.Message
	Tools    []toolapi.ToolDef
}

// ToolSelector chooses which registered tools should be offered on a provider
// call. Nil means "offer every available tool" (the historical behaviour).
type ToolSelector func(ctx context.Context, req ToolSelectionRequest) ([]toolapi.ToolDef, error)

// DeferredToolSelector leaves out the tools that the model knows only by a short line, until
// it loads them with the loader tool or calls one. What it loads comes last: all that was
// offered before stays the same, so the provider can still read it from its cache.
func DeferredToolSelector(loader string, deferred map[string]bool) ToolSelector {
	return func(_ context.Context, req ToolSelectionRequest) ([]toolapi.ToolDef, error) {
		byName := make(map[string]toolapi.ToolDef, len(req.Tools))
		out := make([]toolapi.ToolDef, 0, len(req.Tools))
		for _, t := range req.Tools {
			byName[t.Name] = t
			if !deferred[t.Name] {
				out = append(out, t)
			}
		}
		shown := map[string]bool{}
		show := func(name string) {
			if t, ok := byName[name]; ok && deferred[name] && !shown[name] {
				shown[name] = true
				out = append(out, t)
			}
		}
		// The calls tell it, not their results: those may be shortened later.
		for _, m := range req.Messages {
			for _, call := range m.ToolCalls {
				show(call.Name)
				if call.Name == loader {
					for _, name := range LoadedTools(call.Input) {
						show(ListedName(name, deferred))
					}
				}
			}
		}
		return out, nil
	}
}

// ListedName is the name of the listed tool that the model means. Providers do not take a dot
// in a name, so it knows browser.click as browser_click.
func ListedName[T any](name string, listed map[string]T) string {
	if _, ok := listed[name]; ok {
		return name
	}
	for known := range listed {
		if strings.ReplaceAll(known, ".", "_") == name {
			return known
		}
	}
	return name
}

// LoadedTools reads the names that a call of the loader tool asks for.
func LoadedTools(input json.RawMessage) []string {
	var in struct {
		Names []string `json:"names"`
	}
	_ = json.Unmarshal(input, &in)
	return in.Names
}

func normalizeSelectedTools(available, selected []toolapi.ToolDef) []toolapi.ToolDef {
	byName := make(map[string]toolapi.ToolDef, len(available))
	for _, t := range available {
		byName[t.Name] = t
	}
	out := make([]toolapi.ToolDef, 0, len(selected))
	seen := map[string]bool{}
	for _, t := range selected {
		if seen[t.Name] {
			continue
		}
		if original, ok := byName[t.Name]; ok {
			out = append(out, original)
			seen[t.Name] = true
		}
	}
	return out
}
