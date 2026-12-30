// SPDX-License-Identifier: MIT

package openairesponses

import (
	"bufio"
	"bytes"
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

func TestRepeatedToolCompletion(t *testing.T) {
	const call = `data: {"type":"response.output_item.done","item":{"type":"function_call","call_id":"c","name":"read","arguments":"{}"}}

`
	const end = `data: {"type":"response.completed","response":{}}

`
	stops := 0
	resp, err := parseSSE(strings.NewReader(call+call+end), func(c llm.Chunk) error {
		if c.ToolUseStop == "c" {
			stops++
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if calls := resp.Message.ToolCalls; len(calls) != 1 || calls[0].ID != "c" || stops != 1 {
		t.Fatalf("want one call and stop for c, got calls=%v stops=%d", calls, stops)
	}
}

func TestRepeatedCompletionUsage(t *testing.T) {
	const stream = `data: {"type":"response.completed","response":{"usage":{"input_tokens":11,"output_tokens":7,"input_tokens_details":{"cached_tokens":3}}}}

data: {"type":"response.completed","response":{"status":"completed"}}

`
	resp, err := parseSSE(strings.NewReader(stream), func(llm.Chunk) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	if u := resp.Usage; u.InputTokens != 11 || u.OutputTokens != 7 || u.CachedInputTokens != 3 {
		t.Fatalf("lost reported usage: %+v", u)
	}
}

func TestParseSSEIncompleteToolCall(t *testing.T) {
	const stream = `data: {"type":"response.output_item.done","item":{"type":"function_call","call_id":"c","name":"read","arguments":"{"}}

data: {"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"},"usage":{"output_tokens":8}}}

`
	resp, err := parseSSE(strings.NewReader(stream), func(llm.Chunk) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	if resp.StopReason != llm.StopMaxTokens || len(resp.Message.ToolCalls) != 1 || resp.Usage.OutputTokens != 8 {
		t.Fatalf("want a length-limited call with usage, got %+v", resp)
	}
}

func TestParseSSE_SurfacesScannerErrTooLong(t *testing.T) {
	long := bytes.Repeat([]byte("a"), (16<<20)+1024)
	data := append([]byte("data: "), long...)
	_, err := parseSSE(bytes.NewReader(data), func(llm.Chunk) error { return nil })
	if !errors.Is(err, bufio.ErrTooLong) {
		t.Fatalf("parseSSE err = %v, want bufio.ErrTooLong", err)
	}
}
