// SPDX-License-Identifier: MIT

package ollama

import (
	"errors"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/plugins/providers/internal/retry"
)

// A connection lost partway used to pass for a finished answer.
func TestOllama_ACutStreamIsNotAnAnswer(t *testing.T) {
	stream := `{"message":{"content":"half"},"done":false}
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
