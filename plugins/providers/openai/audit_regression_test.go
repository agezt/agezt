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

func TestToolArgumentsWaitForStart(t *testing.T) {
	const stream = `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{"}}]}}]}
data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"read","arguments":"}"}}]}}]}
data: [DONE]
`
	var order strings.Builder
	resp, err := parseStream(strings.NewReader(stream), func(c llm.Chunk) error {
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
	if calls := resp.Message.ToolCalls; len(calls) != 1 || string(calls[0].Input) != "{}" || order.String() != "start:a{}stop:a" {
		t.Fatalf("order=%q calls=%+v", order.String(), calls)
	}
}

func TestToolInputSealedAtFinish(t *testing.T) {
	const stream = `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"read","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}
data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"x"}}]}}]}
data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":3}}
data: [DONE]
`
	var args strings.Builder
	resp, err := parseStream(strings.NewReader(stream), func(c llm.Chunk) error {
		args.WriteString(c.ToolInputJSONDelta)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if calls := resp.Message.ToolCalls; len(calls) != 1 || string(calls[0].Input) != "{}" || args.String() != "{}" {
		t.Fatalf("late input changed a finished call: args=%q calls=%+v", args.String(), calls)
	}
	if resp.Usage.InputTokens != 12 || resp.Usage.OutputTokens != 3 {
		t.Fatalf("lost usage after finish: %+v", resp.Usage)
	}
}

func TestParseStreamRepeatedFinish(t *testing.T) {
	const call = "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"c1\",\"function\":{\"name\":\"ls\"}}]}}]}\n\n"
	const finish = "data: {\"choices\":[{\"finish_reason\":\"tool_calls\"}]}\n\n"
	var stops []string
	_, err := parseStream(strings.NewReader(call+finish+finish+"data: [DONE]\n\n"), func(c llm.Chunk) error {
		if c.ToolUseStop != "" {
			stops = append(stops, c.ToolUseStop)
		}
		return nil
	})
	if err != nil || len(stops) != 1 || stops[0] != "c1" {
		t.Fatalf("want one stop for c1, got %v, err=%v", stops, err)
	}
}

func TestTextAfterAnEarlyFinishReasonIsKept(t *testing.T) {
	const stream = `data: {"choices":[{"delta":{"content":"Hello"},"finish_reason":"stop"}]}
data: {"choices":[{"delta":{"content":" there"},"finish_reason":"stop"}]}
data: [DONE]
`
	var said strings.Builder
	resp, err := parseStream(strings.NewReader(stream), func(c llm.Chunk) error {
		said.WriteString(c.TextDelta)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.Message.Content != "Hello there" || said.String() != "Hello there" {
		t.Fatalf("answer=%q streamed=%q, want the whole text", resp.Message.Content, said.String())
	}
}
