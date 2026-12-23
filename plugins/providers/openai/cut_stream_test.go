// SPDX-License-Identifier: MIT

package openai

import (
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
)

// A connection lost partway used to pass for a finished answer.
func TestOpenAI_ACutStreamIsNotAnAnswer(t *testing.T) {
	stream := `data: {"choices":[{"delta":{"content":"half"}}]}
`
	var shown string
	resp, err := parseStream(strings.NewReader(stream), func(c llm.Chunk) error { shown += c.TextDelta; return nil })
	if !errors.Is(err, retry.ErrCutShort) {
		t.Fatalf("resp = %+v, err = %v; want ErrCutShort", resp, err)
	}
	if shown != "half" {
		t.Errorf("shown = %q, want what arrived before the cut", shown)
	}
}

// A gateway that already answered 200 reports its failure inside the stream.
func TestOpenAI_AnErrorInsideTheStreamIsAnError(t *testing.T) {
	stream := `data: {"error":{"code":502,"message":"upstream gone"},"choices":[{"delta":{"content":""},"finish_reason":"error"}]}` + "\n"
	_, err := parseStream(strings.NewReader(stream), func(llm.Chunk) error { return nil })
	if err == nil || !strings.Contains(err.Error(), "upstream gone") {
		t.Errorf("err = %v, want the gateway's error", err)
	}
}
