// SPDX-License-Identifier: MIT

package anthropic

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

type encoder = func(system string, msgs []llm.Message, tools []toolapi.ToolDef) ([]byte, error)

var encoders = map[string]encoder{
	"whole": func(system string, msgs []llm.Message, tools []toolapi.ToolDef) ([]byte, error) {
		return encodeRequest("m", system, msgs, tools, 100, 0, llm.Params{}, nil)
	},
	"stream": func(system string, msgs []llm.Message, tools []toolapi.ToolDef) ([]byte, error) {
		return encodeStreamRequest("m", system, msgs, tools, 100, 0, llm.Params{}, nil)
	},
}

func TestTheConversationIsCached(t *testing.T) {
	tools := []toolapi.ToolDef{{Name: "file", InputSchema: json.RawMessage(`{"type":"object"}`)}}
	ask := llm.Message{Role: llm.RoleUser, Content: "read it"}
	call := llm.Message{Role: llm.RoleAssistant, ToolCalls: []llm.ToolCall{{ID: "c1", Name: "file", Input: json.RawMessage(`{}`)}}}
	result := llm.Message{Role: llm.RoleTool, ToolCallID: "c1", Content: "text"}
	for name, c := range map[string]struct {
		msgs  []llm.Message
		tools []toolapi.ToolDef
		last  bool
		marks int
	}{
		"a step of a run":    {[]llm.Message{ask, call, result}, tools, true, 3},
		"the first step":     {[]llm.Message{ask}, tools, true, 3},
		"a single question":  {[]llm.Message{ask}, nil, false, 1},
		"an empty last text": {[]llm.Message{ask, call, {Role: llm.RoleUser}}, tools, false, 2},
	} {
		for how, encode := range encoders {
			body, err := encode("be brief", c.msgs, c.tools)
			if err != nil {
				t.Fatal(err)
			}
			var got struct {
				Messages []struct {
					Content []struct {
						Mark *struct{ Type string } `json:"cache_control"`
					}
				}
			}
			if err := json.Unmarshal(body, &got); err != nil {
				t.Fatal(err)
			}
			blocks := got.Messages[len(got.Messages)-1].Content
			mark := blocks[len(blocks)-1].Mark
			if (mark != nil && mark.Type == "ephemeral") != c.last || strings.Count(string(body), `"cache_control"`) != c.marks {
				t.Errorf("%s, %s: %s", name, how, body)
			}
		}
	}
}
