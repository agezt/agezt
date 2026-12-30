// SPDX-License-Identifier: MIT

package vertex

import (
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
)

// A connection lost partway used to pass for a finished answer.
func TestVertex_ACutStreamIsNotAnAnswer(t *testing.T) {
	stream := `data: {"candidates":[{"content":{"parts":[{"text":"half"}]}}]}
`
	var shown string
	resp, err := parseStream(strings.NewReader(stream), "m", func(c llm.Chunk) error { shown += c.TextDelta; return nil })
	if !errors.Is(err, retry.ErrCutShort) {
		t.Fatalf("resp = %+v, err = %v; want ErrCutShort", resp, err)
	}
	if shown != "half" {
		t.Errorf("shown = %q, want what arrived before the cut", shown)
	}
}

func TestVertex_ARefusedPromptSaysSo(t *testing.T) {
	_, err := parseStream(strings.NewReader(`data: {"promptFeedback":{"blockReason":"SAFETY"}}`), "m", func(llm.Chunk) error { return nil })
	if err == nil || !strings.Contains(err.Error(), "SAFETY") || errors.Is(err, retry.ErrCutShort) {
		t.Errorf("err = %v, want the block reason", err)
	}
}

func TestVertexClaudeKeepsOpenBlocks(t *testing.T) {
	const stream = `event: content_block_start
data: {"index":0,"content_block":{"type":"thinking","thinking":"plan"}}

event: content_block_start
data: {"index":1,"content_block":{"type":"text","text":"answer"}}

event: content_block_start
data: {"index":2,"content_block":{"type":"tool_use","id":"c","name":"read"}}

event: message_delta
data: {"delta":{"stop_reason":"tool_use"}}

`
	for _, tail := range []string{"", "event: message_stop\ndata: {}\n\n"} {
		stops := 0
		resp, err := parseAnthropicSSE(strings.NewReader(stream+tail), "m", func(c llm.Chunk) error {
			if c.ToolUseStop == "c" {
				stops++
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
		if resp.ReasoningContent != "plan" || resp.Message.Content != "answer" || len(resp.Message.ToolCalls) != 1 || stops != 1 {
			t.Errorf("tail=%q got %+v and %d stops", tail, resp, stops)
		}
	}
}

// A connection lost partway used to pass for a finished answer.
func TestVertexClaude_ACutStreamIsNotAnAnswer(t *testing.T) {
	stream := `event: content_block_start
data: {"index":0,"content_block":{"type":"text","text":""}}

event: content_block_delta
data: {"index":0,"delta":{"type":"text_delta","text":"half"}}

`
	var shown string
	resp, err := parseAnthropicSSE(strings.NewReader(stream), "m", func(c llm.Chunk) error { shown += c.TextDelta; return nil })
	if !errors.Is(err, retry.ErrCutShort) {
		t.Fatalf("resp = %+v, err = %v; want ErrCutShort", resp, err)
	}
	if shown != "half" {
		t.Errorf("shown = %q, want what arrived before the cut", shown)
	}
}
