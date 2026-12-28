// SPDX-License-Identifier: MIT

package claude

import (
	"encoding/json"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

func TestVersion(t *testing.T) {
	for name, want := range map[string]int{
		"claude-opus-5-6":                          506,
		"claude-opus-5":                            500,
		"claude-sonnet-4-20250514":                 400,
		"claude-sonnet-4-5-20250929":               405,
		"claude-opus-4-5@20251101":                 405,
		"us.anthropic.claude-opus-4-6-v1:0":        406,
		"anthropic.claude-haiku-4-5-20251001-v1:0": 405,
		"anthropic/claude-haiku-5.5":               505,
		"claude-opus-4-7[1m]":                      407,
		"claude-fable-5-2":                         502,
		"claude-3-5-sonnet-20241022":               0,
		"minimax-m2":                               0,
	} {
		if got := version(name); got != want {
			t.Errorf("%s: %d, want %d", name, got, want)
		}
	}
}

func TestFor(t *testing.T) {
	ask := []llm.Message{{Role: llm.RoleUser, Content: "hi"}}
	mid := []llm.Message{ask[0], {Role: llm.RoleAssistant, ToolCalls: []llm.ToolCall{{ID: "c", Name: "file"}}}, {Role: llm.RoleTool, ToolCallID: "c", Content: "x"}}
	done := append(append([]llm.Message{}, mid...), llm.Message{Role: llm.RoleAssistant, Content: "ok"}, ask[0])
	for _, c := range []struct {
		name, model string
		msgs        []llm.Message
		effort      string
		budget, max int
		want        string
	}{
		{"nothing set, new", "claude-opus-5-6", ask, "", 0, 0, `{"MaxTokens":16000,"Thinking":null,"Output":null,"Sampling":false}`},
		{"nothing set, old", "claude-3-opus-20240229", ask, "", 0, 0, `{"MaxTokens":4096,"Thinking":null,"Output":null,"Sampling":true}`},
		{"the request says how long", "claude-opus-5-6", ask, "", 0, 64, `{"MaxTokens":64,"Thinking":null,"Output":null,"Sampling":false}`},
		{"a limit on a new model", "claude-opus-4-7", mid, "", 4000, 0, `{"MaxTokens":16000,"Thinking":{"type":"adaptive","display":"summarized"},"Output":null,"Sampling":false}`},
		{"effort on a new model", "claude-sonnet-5-6", ask, "Minimal", 0, 0, `{"MaxTokens":16000,"Thinking":{"type":"adaptive","display":"summarized"},"Output":{"effort":"low"},"Sampling":false}`},
		{"both ways are taken", "claude-sonnet-4-6", ask, "high", 0, 0, `{"MaxTokens":16000,"Thinking":{"type":"adaptive"},"Output":{"effort":"high"},"Sampling":true}`},
		{"room for the answer", "claude-haiku-4-5", ask, "high", 0, 0, `{"MaxTokens":20480,"Thinking":{"type":"enabled","budget_tokens":16384},"Output":null,"Sampling":true}`},
		{"a limit on an older model", "claude-haiku-4-5", ask, "", 4000, 0, `{"MaxTokens":16000,"Thinking":{"type":"enabled","budget_tokens":4000},"Output":null,"Sampling":true}`},
		{"not between its tools", "claude-haiku-4-5", mid, "high", 4000, 0, `{"MaxTokens":16000,"Thinking":null,"Output":null,"Sampling":true}`},
		{"again in the next turn", "claude-haiku-4-5", done, "", 20_000, 0, `{"MaxTokens":24096,"Thinking":{"type":"enabled","budget_tokens":20000},"Output":null,"Sampling":true}`},
		{"another maker", "minimax-m2", mid, "", 500, 0, `{"MaxTokens":4096,"Thinking":{"type":"enabled","budget_tokens":1024},"Output":null,"Sampling":true}`},
	} {
		b, _ := json.Marshal(For(c.model, c.msgs, c.effort, c.budget, c.max))
		if string(b) != c.want {
			t.Errorf("%s:\n got %s\nwant %s", c.name, b, c.want)
		}
	}
}
