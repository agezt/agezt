// SPDX-License-Identifier: MIT

package openairesponses

// Provenance: openairesponses_helpers.go: contentText + toInput + toTools split off
//             from openairesponses.go during the Day 211 god-file refactor (#144).
//             Public API unchanged.

import (
	"encoding/json"
	"strings"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/plugins/providers/internal/toolname"
)

func contentText(kind, text string) map[string]any {
	return map[string]any{"type": kind, "text": text}
}

// Tool-name conformance (the Responses API validates against
// ^[a-zA-Z0-9_-]+$) lives in the shared plugins/providers/internal/toolname
// package: toolname.Maps builds the injective original↔wire mapping,
// toolname.Wire applies it on encode, and toolname.RestoreCalls reverses it on
// the response so a tool_call still routes to the real tool. Agezt exposes names
// like "browser.read", which the backend rejects with a 400 that kills this
// provider's arm of a routing chain.

// toInput maps AGEZT messages to Responses input items. fwd is the tool-name
// mapping, so a replayed function_call goes out under the same wire name the
// tool was offered under.
func toInput(msgs []llm.Message, fwd map[string]string) []any {
	out := make([]any, 0, len(msgs))
	for _, m := range msgs {
		switch m.Role {
		case llm.RoleUser:
			content := []any{contentText("input_text", m.Content)}
			for _, img := range m.Images {
				content = append(content, map[string]any{"type": "input_image", "image_url": img})
			}
			out = append(out, map[string]any{"type": "message", "role": "user", "content": content})
		case llm.RoleSystem:
			out = append(out, map[string]any{
				"type": "message", "role": "developer",
				"content": []any{contentText("input_text", m.Content)},
			})
		case llm.RoleAssistant:
			if strings.TrimSpace(m.Content) != "" {
				out = append(out, map[string]any{
					"type": "message", "role": "assistant",
					"content": []any{contentText("output_text", m.Content)},
				})
			}
			for _, tc := range m.ToolCalls {
				args := string(tc.Input)
				if strings.TrimSpace(args) == "" {
					args = "{}"
				}
				out = append(out, map[string]any{
					"type": "function_call", "name": toolname.Wire(fwd, tc.Name),
					"arguments": args, "call_id": tc.ID,
				})
			}
		case llm.RoleTool:
			out = append(out, map[string]any{
				"type": "function_call_output", "call_id": m.ToolCallID, "output": m.Content,
			})
		}
	}
	return out
}

func toTools(defs []toolapi.ToolDef, fwd map[string]string) []toolDef {
	if len(defs) == 0 {
		return nil
	}
	out := make([]toolDef, 0, len(defs))
	for _, d := range defs {
		params := d.InputSchema
		if len(params) == 0 {
			params = json.RawMessage(`{"type":"object"}`)
		}
		out = append(out, toolDef{
			Type: "function", Name: toolname.Wire(fwd, d.Name), Description: d.Description, Parameters: params,
		})
	}
	return out
}
