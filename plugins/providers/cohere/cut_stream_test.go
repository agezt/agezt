// SPDX-License-Identifier: MIT

package cohere

import (
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
)

func TestTruncatedMessageEnd(t *testing.T) {
	const stream = `event: content-delta
data: {"delta":{"message":{"content":{"text":"half"}}}}

event: message-end
data: {"delta":{"finish_rea`
	var shown string
	resp, err := parseStream(strings.NewReader(stream), "m", func(c llm.Chunk) error {
		shown += c.TextDelta
		return nil
	})
	if resp != nil || !errors.Is(err, retry.ErrCutShort) || shown != "half" {
		t.Fatalf("shown=%q resp=%v err=%v, want partial text and a cut stream", shown, resp, err)
	}
}

// A connection lost partway used to pass for a finished answer.
func TestCohere_ACutStreamIsNotAnAnswer(t *testing.T) {
	stream := `event: content-delta
data: {"index":0,"delta":{"message":{"content":{"text":"half"}}}}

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
