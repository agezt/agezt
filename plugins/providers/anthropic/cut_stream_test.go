// SPDX-License-Identifier: MIT

package anthropic

import (
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
)

// A connection lost partway used to pass for a finished answer.
func TestAnthropic_ACutStreamIsNotAnAnswer(t *testing.T) {
	stream := `event: content_block_start
data: {"index":0,"content_block":{"type":"text","text":""}}

event: content_block_delta
data: {"index":0,"delta":{"type":"text_delta","text":"half"}}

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
