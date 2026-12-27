// SPDX-License-Identifier: MIT

package main

import (
	"encoding/json"
	"strings"

	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
	"github.com/agezt/agezt/kernel/modules/runs/resume"
)

// resumeMessages is the conversation an interrupted run goes on with. The saved one ends
// before the turn that was cut off, so the model asked for the same calls again without
// knowing that they had already been started: a message was sent twice, a command ran twice.
func resumeMessages(j journal.Ranger, t *resume.Ticket) []llm.Message {
	events, err := journal.RunEvents(j, t.Corr)
	if err != nil {
		return t.Messages
	}
	calls := cutOffCalls(events, t.Messages)
	if len(calls) == 0 {
		return t.Messages
	}
	messages := append([]llm.Message(nil), t.Messages...)
	if len(messages) == 0 { // the conversation was too long to be kept
		messages = append(messages, llm.Message{Role: llm.RoleUser, Content: t.Intent})
	}
	return append(messages, llm.Message{Role: llm.RoleUser, Content: "AGEZT was restarted while you worked. " +
		"You had already started these calls, and their answers are lost:\n" + strings.Join(calls, "\n") +
		"\nThey may have taken effect. Before you repeat one that changes something or sends something, " +
		"check whether it was done. If you cannot check it, say so instead of repeating it."})
}

// cutOffCalls lists the tool calls of the last turn that the kept conversation does not hold.
func cutOffCalls(events []*event.Event, kept []llm.Message) []string {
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
