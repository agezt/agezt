// SPDX-License-Identifier: MIT

package agent_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/runs/agent"
	"github.com/agezt/agezt/plugins/providers/mock"
)

type discoveryTool struct {
	name string
	desc string
}

func (t discoveryTool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{Name: t.name, Description: t.desc, InputSchema: json.RawMessage(`{"type":"object"}`)}
}

func (t discoveryTool) Invoke(context.Context, json.RawMessage) (toolapi.Result, error) {
	return toolapi.Result{Output: t.name + " ok"}, nil
}

func TestRun_ToolSelectorFiltersProviderRequest(t *testing.T) {
	b, j := newTestBus(t)
	var offered []toolapi.ToolDef
	prov := mock.New(mock.FinalText("done"))
	prov.OnRequest = func(req llm.CompletionRequest) {
		offered = append([]toolapi.ToolDef(nil), req.Tools...)
	}
	if _, err := agent.Run(context.Background(), agent.LoopConfig{
		Provider: prov,
		Tools: map[string]toolapi.Tool{
			"calendar": discoveryTool{name: "calendar", desc: "Create calendar events"},
			"file":     discoveryTool{name: "file", desc: "Read and write files"},
		},
		ToolSelector:  agent.DeferredToolSelector("more", map[string]bool{"calendar": true}),
		Bus:           b,
		Actor:         "agent-discovery",
		CorrelationID: "corr-discovery",
	}, "read notes.txt from the workspace"); err != nil {
		t.Fatalf("Run: %v", err)
	}
	if len(offered) != 1 || offered[0].Name != "file" {
		t.Fatalf("provider tools = %v, want only file", toolDefNames(offered))
	}

	var sawDiscovery bool
	_ = j.Range(func(e *event.Event) error {
		if e.Kind != event.KindLLMRequest {
			return nil
		}
		var p struct {
			ToolDiscovery       bool `json:"tool_discovery"`
			ToolsBeforeDiscover int  `json:"tools_before_discovery"`
			Tools               int  `json:"tools"`
		}
		_ = json.Unmarshal(e.Payload, &p)
		if p.ToolDiscovery && p.ToolsBeforeDiscover == 2 && p.Tools == 1 {
			sawDiscovery = true
		}
		return nil
	})
	if !sawDiscovery {
		t.Fatal("llm.request did not journal tool discovery counts")
	}
}

func toolDefNames(defs []toolapi.ToolDef) []string {
	out := make([]string, len(defs))
	for i, d := range defs {
		out[i] = d.Name
	}
	return out
}

// What the model loads or calls comes last, in that order, and stays: the tools before it
// must not move, or the provider cannot read them from its cache.
func TestDeferredToolSelector(t *testing.T) {
	var tools []toolapi.ToolDef
	for _, name := range []string{"board", "browser.click", "db", "file", "more", "runs", "shell"} {
		tools = append(tools, toolapi.ToolDef{Name: name})
	}
	call := func(name, input string) llm.Message {
		return llm.Message{Role: llm.RoleAssistant, ToolCalls: []llm.ToolCall{{ID: "c", Name: name, Input: json.RawMessage(input)}}}
	}
	pick := agent.DeferredToolSelector("more", map[string]bool{"board": true, "browser.click": true, "db": true, "runs": true})
	var talk []llm.Message
	for _, step := range []struct {
		next llm.Message
		want string
	}{
		{llm.Message{Role: llm.RoleUser, Content: "keep my expenses in the db"}, "file more shell"},
		{call("more", `{"names":["runs","nope","shell"]}`), "file more shell runs"},
		{call("board", `{}`), "file more shell runs board"},
		{call("more", `{"names":["db","runs"]}`), "file more shell runs board db"},
		{call("more", `broken`), "file more shell runs board db"},
		{call("more", `{"names":["browser_click"]}`), "file more shell runs board db browser.click"},
	} {
		talk = append(talk, step.next)
		got, err := pick(context.Background(), agent.ToolSelectionRequest{Messages: talk, Tools: tools})
		if err != nil || strings.Join(toolDefNames(got), " ") != step.want {
			t.Errorf("%v, %v, want %s", toolDefNames(got), err, step.want)
		}
	}
}
