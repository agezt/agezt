// SPDX-License-Identifier: MIT

package vertex

import (
	"strings"
	"testing"
)

func TestDecode_RejectsAnthropicErrorAndSurfacesPromptBlockReason(t *testing.T) {
	_, err := decodeAnthropicOnVertexResponse([]byte(`{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`), "claude")
	if err == nil || !strings.Contains(err.Error(), "overloaded_error") {
		t.Fatalf("decodeAnthropicOnVertexResponse err = %v, want overloaded_error", err)
	}
	_, err = decodeResponse([]byte(`{"promptFeedback":{"blockReason":"SAFETY"},"candidates":[]}`), "gemini")
	if err == nil || !strings.Contains(err.Error(), "SAFETY") {
		t.Fatalf("decodeResponse err = %v, want SAFETY", err)
	}
}
