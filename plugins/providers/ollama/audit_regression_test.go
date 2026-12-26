// SPDX-License-Identifier: MIT

package ollama

import (
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

func TestDecodeAndStream_RejectErrorFieldOn200(t *testing.T) {
	if _, err := decodeResponse([]byte(`{"error":"model 'x' not found"}`)); err == nil || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("decodeResponse err = %v, want error containing 'not found'", err)
	}
	if _, err := parseStream(strings.NewReader(`{"error":"runner stopped","done":true}`+"\n"), "m", func(llm.Chunk) error { return nil }); err == nil || !strings.Contains(err.Error(), "runner stopped") {
		t.Fatalf("parseStream err = %v, want error containing 'runner stopped'", err)
	}
}
