// SPDX-License-Identifier: MIT

package main

import (
	"strings"

	"github.com/agezt/agezt/kernel/contract/assureapi"
	"github.com/agezt/agezt/kernel/contract/llm"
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
	calls := resume.CutOffCalls(events, t.Messages)
	if len(calls) == 0 {
		return t.Messages
	}
	messages := append([]llm.Message(nil), t.Messages...)
	if len(messages) == 0 { // the conversation was too long to be kept
		task := t.Intent
		if t.Kind == resume.KindAssured {
			task = assureapi.Instruction(task, t.Try, t.Gap)
		}
		messages = append(messages, llm.Message{Role: llm.RoleUser, Content: task})
	}
	return append(messages, llm.Message{Role: llm.RoleUser, Content: "AGEZT was restarted while you worked. " +
		"You had already started these calls, and their answers are lost:\n" + strings.Join(calls, "\n") +
		"\nThey may have taken effect. Before you repeat one that changes something or sends something, " +
		"check whether it was done. If you cannot check it, say so instead of repeating it."})
}
