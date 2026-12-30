// SPDX-License-Identifier: MIT

package openai

import (
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

const earlyFinish = `data: {"choices":[{"finish_reason":"stop"}]}
`

func TestToolLifecycleAcrossEarlyFinish(t *testing.T) {
	const call = `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"read","arguments":"{}"}}]}}]}
`
	const args = `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{"}}]}}]}
`
	const name = `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"read","arguments":"}"}}]}}]}
`
	for _, tc := range []struct{ label, stream string }{
		{"new call before EOF", earlyFinish + call},
		{"late name before DONE", args + earlyFinish + name + "data: [DONE]\n"},
	} {
		t.Run(tc.label, func(t *testing.T) {
			var order strings.Builder
			resp, err := parseStream(strings.NewReader(tc.stream), func(c llm.Chunk) error {
				if c.ToolUseStart != nil {
					order.WriteString("start:" + c.ToolUseStart.ID)
				}
				order.WriteString(c.ToolInputJSONDelta)
				if c.ToolUseStop != "" {
					order.WriteString("stop:" + c.ToolUseStop)
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			calls := resp.Message.ToolCalls
			if order.String() != "start:a{}stop:a" || len(calls) != 1 || calls[0].ID != "a" || calls[0].Name != "read" || string(calls[0].Input) != "{}" {
				t.Fatalf("order=%q calls=%+v", order.String(), calls)
			}
		})
	}
}

func TestToolStopAtEOFPropagatesCallbackError(t *testing.T) {
	const call = `data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"b","function":{"name":"lookup"}}]}}]}
`
	abort := errors.New("consumer stopped")
	resp, err := parseStream(strings.NewReader(earlyFinish+call), func(c llm.Chunk) error {
		if c.ToolUseStop == "b" {
			return abort
		}
		return nil
	})
	if resp != nil || !errors.Is(err, abort) {
		t.Fatalf("response=%+v error=%v", resp, err)
	}
}
