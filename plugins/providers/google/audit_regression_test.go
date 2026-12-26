// SPDX-License-Identifier: MIT

package google

import (
	"strings"
	"testing"
)

func TestDecodeResponse_ReportsPromptFeedbackBlockReason(t *testing.T) {
	_, err := decodeResponse([]byte(`{"promptFeedback":{"blockReason":"SAFETY"}}`), "gemini-2.5-flash")
	if err == nil || !strings.Contains(err.Error(), "SAFETY") {
		t.Fatalf("decodeResponse err = %v, want error containing SAFETY", err)
	}
}
