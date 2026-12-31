// SPDX-License-Identifier: MIT

package openai

import (
	"encoding/json"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

// Many commands print nothing. The API requires the content field in a tool message.
func TestAnEmptyToolResultStillHasContent(t *testing.T) {
	msgs := []llm.Message{
		{Role: llm.RoleUser, Content: "make a folder"},
		{Role: llm.RoleAssistant, ToolCalls: []llm.ToolCall{{ID: "c1", Name: "shell"}}},
		{Role: llm.RoleTool, ToolCallID: "c1"},
	}
	body, err := encodeRequest("m", "", msgs, nil, 10, false, llm.Params{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	var sent struct{ Messages []map[string]any }
	if err := json.Unmarshal(body, &sent); err != nil {
		t.Fatal(err)
	}
	if c, ok := sent.Messages[2]["content"]; !ok || c != "" {
		t.Errorf("tool message: %v", sent.Messages[2])
	}
	if _, ok := sent.Messages[1]["content"]; ok {
		t.Errorf("a turn of calls alone needs no text: %v", sent.Messages[1])
	}
}
