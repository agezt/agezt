// SPDX-License-Identifier: MIT

package anthropic

import (
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

// Newer Claude models refuse a thinking budget and the sampling settings.
func TestARequestForANewClaude(t *testing.T) {
	warm := 0.5
	params := llm.Params{Temperature: &warm, ReasoningEffort: "medium", Stop: []string{"END"}}
	msgs := []llm.Message{{Role: llm.RoleUser, Content: "hi"}}
	for name, encode := range map[string]func(model string) ([]byte, error){
		"whole": func(model string) ([]byte, error) {
			return encodeRequest(model, "", msgs, nil, 0, 0, params, nil)
		},
		"stream": func(model string) ([]byte, error) {
			return encodeStreamRequest(model, "", msgs, nil, 0, 0, params, nil)
		},
	} {
		body, err := encode("claude-opus-5-6")
		if err != nil {
			t.Fatal(err)
		}
		for _, want := range []string{`"max_tokens":16000`, `"thinking":{"type":"adaptive","display":"summarized"}`, `"output_config":{"effort":"medium"}`, `"stop_sequences":["END"]`} {
			if !strings.Contains(string(body), want) {
				t.Errorf("%s lacks %s: %s", name, want, body)
			}
		}
		if strings.Contains(string(body), "temperature") || strings.Contains(string(body), "budget_tokens") {
			t.Errorf("%s: %s", name, body)
		}
	}
}
