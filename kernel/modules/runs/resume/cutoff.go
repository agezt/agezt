// SPDX-License-Identifier: MIT

package resume

import (
	"encoding/json"
	"strings"

	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
)

// AfterFailure is the conversation with which the attempt after a failed one goes on: what
// was said, and the calls whose answers the failure lost. It is empty when the failed
// attempt had not done anything yet. events are those of the run.
func AfterFailure(events []*event.Event, messages []llm.Message, failure error) []llm.Message {
	calls := CutOffCalls(events, messages)
	if len(messages) == 0 || len(calls) == 0 && messages[len(messages)-1].Role != llm.RoleTool {
		return nil
	}
	note := "This run ended with an error: " + strutil.Ellipsis(failure.Error(), 300, "…") +
		"\nGo on from here. What you have done stays done: do not do it again."
	if len(calls) > 0 {
		note += "\nYou had started these calls, and their answers are lost:\n" + strings.Join(calls, "\n") +
			"\nThey may have taken effect. Check that before you repeat one that changes or sends something."
	}
	return append(messages, llm.Message{Role: llm.RoleUser, Content: note})
}

// CutOffCalls lists the tool calls of the last turn that the kept conversation does not hold.
func CutOffCalls(events []*event.Event, kept []llm.Message) []string {
	known := map[string]bool{}
	for _, m := range kept {
		known[m.ToolCallID] = true
	}
	type call struct {
		id, line string
		ended    bool
	}
	var turn []call
	for _, e := range events {
		if e.Kind == event.KindLLMResponse {
			turn = nil
			continue
		}
		if e.Kind != event.KindToolInvoked && e.Kind != event.KindToolResult {
			continue
		}
		var p struct {
			CallID string          `json:"call_id"`
			Tool   string          `json:"tool"`
			Input  json.RawMessage `json:"input"`
			Error  bool            `json:"error"`
		}
		if json.Unmarshal(e.Payload, &p) != nil || p.CallID == "" || known[p.CallID] {
			continue
		}
		if e.Kind == event.KindToolInvoked {
			turn = append(turn, call{id: p.CallID, line: p.Tool + " " + strutil.Ellipsis(string(p.Input), 500, "…")})
			continue
		}
		for i := range turn {
			if turn[i].id == p.CallID {
				turn[i].ended = !p.Error
			}
		}
	}
	lines := make([]string, 0, len(turn))
	for _, c := range turn {
		how := "was cut off"
		if c.ended {
			how = "was finished"
		}
		lines = append(lines, "- "+c.line+" ("+how+")")
	}
	return lines
}
