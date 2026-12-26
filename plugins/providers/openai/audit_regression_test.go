// SPDX-License-Identifier: MIT

package openai

import (
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

func TestParseStream_EmitsToolUseStopOnDoneWithoutFinishReason(t *testing.T) {
	sse := "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"c1\",\"function\":{\"name\":\"ls\",\"arguments\":\"{}\"}}]}}]}\n\ndata: [DONE]\n\n"
	var stopped string
	resp, err := parseStream(strings.NewReader(sse), func(c llm.Chunk) error {
		if c.ToolUseStop != "" {
			stopped = c.ToolUseStop
		}
		return nil
	})
	if err != nil {
		t.Fatalf("parseStream: %v", err)
	}
	if len(resp.Message.ToolCalls) != 1 || stopped != "c1" {
		t.Fatalf("ToolCalls=%+v stopped=%q, want 1 tool and stopped=c1", resp.Message.ToolCalls, stopped)
	}
}
