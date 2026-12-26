// SPDX-License-Identifier: MIT

package bedrock

import (
	"bytes"
	"errors"
	"io"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

func TestStream_FlushesOpenBlockAndRejectsTruncatedPrelude(t *testing.T) {
	st := &bedStreamState{}
	var stopped string
	onChunk := func(c llm.Chunk) error {
		if c.ToolUseStop != "" {
			stopped = c.ToolUseStop
		}
		return nil
	}
	if _, err := dispatchBedrockInnerEvent([]byte(`{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t1","name":"shell"}}`), st, onChunk); err != nil {
		t.Fatal(err)
	}
	if _, err := dispatchBedrockInnerEvent([]byte(`{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"cmd\":\"ls\"}"}}`), st, onChunk); err != nil {
		t.Fatal(err)
	}
	if _, err := dispatchBedrockInnerEvent([]byte(`{"type":"message_delta","delta":{"stop_reason":"tool_use"}}`), st, onChunk); err != nil {
		t.Fatal(err)
	}
	done, err := dispatchBedrockInnerEvent([]byte(`{"type":"message_stop"}`), st, onChunk)
	if err != nil || !done {
		t.Fatalf("message_stop = (%v,%v), want (true,nil)", done, err)
	}
	resp := assembleBedrockResponse(st, "claude")
	if len(resp.Message.ToolCalls) != 1 || resp.Message.ToolCalls[0].ID != "t1" {
		t.Fatalf("ToolCalls = %+v, want [t1]", resp.Message.ToolCalls)
	}
	if stopped != "t1" {
		t.Fatalf("ToolUseStop = %q, want t1", stopped)
	}

	_, _, err = readEventStreamMessage(bytes.NewReader([]byte{1, 2, 3, 4, 5}))
	if err == nil || errors.Is(err, io.EOF) {
		t.Fatalf("truncated prelude err = %v, want non-EOF error", err)
	}
}
