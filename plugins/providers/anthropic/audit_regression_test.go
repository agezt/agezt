// SPDX-License-Identifier: MIT

package anthropic

import (
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

func TestFinalToolStopWithoutBlockEnd(t *testing.T) {
	stream := strings.Replace(sampleToolUseStream, "event: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":0}\n\n", "", 1)
	beforeStop, _, _ := strings.Cut(stream, "event: message_stop")
	rejected := errors.New("stop rejected")
	for _, data := range []string{stream, beforeStop} {
		resp, err := parseStream(strings.NewReader(data), func(c llm.Chunk) error {
			if c.ToolUseStop == "toolu_abc" {
				return rejected
			}
			return nil
		})
		if resp != nil || !errors.Is(err, rejected) {
			t.Errorf("want final callback error, got resp=%v err=%v", resp, err)
		}
	}
}

func TestDecodeResponse_RejectsHTTP200ErrorEnvelope(t *testing.T) {
	body := []byte(`{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`)
	_, err := decodeResponse(body)
	if err == nil || !strings.Contains(err.Error(), "overloaded_error") {
		t.Fatalf("decodeResponse err = %v, want error containing overloaded_error", err)
	}
}

func TestParseStream_FlushesDanglingOpenBlock(t *testing.T) {
	sse := strings.Join([]string{
		"event: content_block_start",
		`data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
		"",
		"event: content_block_delta",
		`data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hello"}}`,
		"",
		"event: message_delta",
		`data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}`,
		"",
		"event: message_stop",
		`data: {"type":"message_stop"}`,
		"",
	}, "\n")
	resp, err := parseStream(strings.NewReader(sse), func(llm.Chunk) error { return nil })
	if err != nil {
		t.Fatalf("parseStream: %v", err)
	}
	if resp.Message.Content != "hello" {
		t.Fatalf("content = %q, want %q", resp.Message.Content, "hello")
	}
}
