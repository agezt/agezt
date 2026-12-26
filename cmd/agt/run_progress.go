// SPDX-License-Identifier: MIT

package main

// What `agt run` shows while the agent works: one line for each thing a person
// would want to know about. Everything else is in `agt runs show <id>`.

import (
	"encoding/json"
	"fmt"
	"strings"
	"unicode"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/event"
)

// runProgress is the line for an event, or nothing for one that is only bookkeeping.
func runProgress(ev *event.Event) string {
	var p struct {
		Tool       string          `json:"tool"`
		ToolName   string          `json:"tool_name"` // of an approval
		Input      json.RawMessage `json:"input"`
		Output     string          `json:"output"`
		Error      any             `json:"error"` // a tool result says true; other events say what
		Reason     string          `json:"reason"`
		Allow      *bool           `json:"allow"`
		Capability string          `json:"capability"`
		ApprovalID string          `json:"approval_id"`
		Agent      string          `json:"agent"`
		Task       string          `json:"task"`
	}
	_ = json.Unmarshal(ev.Payload, &p)
	line := func(text, more string) string {
		if more = oneLine(more, 100); more != "" {
			text += ": " + more
		}
		return "  " + text
	}
	switch ev.Kind {
	case event.KindToolInvoked:
		return line("→ "+oneLine(p.Tool, 40), whatFor(p.Input))
	case event.KindToolResult:
		// A refusal was already told by the decision before it.
		if failed, _ := p.Error.(bool); failed && !strings.HasPrefix(p.Output, "tool call denied by policy") {
			return line("  ✗ that failed", p.Output)
		}
	case event.KindPolicyDecision:
		if p.Allow != nil && !*p.Allow {
			if why, no := strings.CutPrefix(p.Reason, "approval deny"); no {
				return line("  ✗ you said no", strings.TrimLeft(why, ": "))
			}
			if strings.HasPrefix(p.Reason, "approval timeout") {
				return "    ✗ nobody answered in time, so it goes on without that"
			}
			return line("  ✗ not allowed", firstNonBlank(p.Reason, p.Capability))
		}
	case event.KindApprovalRequested:
		id := oneLine(p.ApprovalID, 60)
		return line("? may it use "+oneLine(p.ToolName, 40), whatFor(p.Input)) +
			fmt.Sprintf("\n    it waits for your answer: %s approve %s  or  %s deny %s", brand.CLI, id, brand.CLI, id)
	case event.KindSubAgentSpawned:
		return line("→ "+firstNonBlank(oneLine(p.Agent, 40), "a helper")+" gets a part of the work", p.Task)
	case event.KindAgentRetry, event.KindProviderRetry:
		why, _ := p.Error.(string)
		return line("… it tries again", firstNonBlank(p.Reason, why))
	case event.KindProviderFallback:
		return line("… the model failed, a backup model takes over", p.Reason)
	}
	return ""
}

// whatFor picks the part of a tool's input that says what it is used for.
func whatFor(input json.RawMessage) string {
	// An approval carries the input as text.
	var text string
	if json.Unmarshal(input, &text) == nil {
		input = json.RawMessage(text)
	}
	var fields map[string]any
	if json.Unmarshal(input, &fields) != nil {
		return ""
	}
	for _, key := range []string{"command", "url", "path", "query", "q", "task", "message", "text", "name", "op"} {
		if s, ok := fields[key].(string); ok && strings.TrimSpace(s) != "" {
			return s
		}
	}
	return ""
}

func firstNonBlank(texts ...string) string {
	for _, t := range texts {
		if strings.TrimSpace(t) != "" {
			return t
		}
	}
	return ""
}

// oneLine makes a text safe for one line of a terminal: what a web page or a model
// wrote must not move the cursor or change colours.
func oneLine(s string, max int) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return ' '
		}
		if !unicode.IsPrint(r) {
			return -1
		}
		return r
	}, s)
	return strutil.Ellipsis(strings.Join(strings.Fields(s), " "), max, "…")
}
