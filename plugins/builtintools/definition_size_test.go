// SPDX-License-Identifier: MIT

package builtintools

import (
	"encoding/json"
	"testing"
)

// Every definition goes with every request of every run: a plain question once spent
// 10,000 tokens, nearly all of them on tools that it did not need. Say what a tool is for
// and what its fields take; leave out what the field's name already says.
const (
	maxDefinition  = 2900  // one tool, in characters
	maxDefinitions = 48000 // all the tools of a daemon with every optional tool on
)

func TestToolDefinitionsStaySmall(t *testing.T) {
	total := 0
	for name, tool := range buildRealBootTools(t) {
		b, err := json.Marshal(tool.Definition())
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		total += len(b)
		if len(b) > maxDefinition {
			t.Errorf("the definition of %q is %d characters, more than %d", name, len(b), maxDefinition)
		}
	}
	if total > maxDefinitions {
		t.Errorf("the definitions are %d characters together, more than %d", total, maxDefinitions)
	}
	t.Logf("%d characters", total)
}
