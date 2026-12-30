// SPDX-License-Identifier: MIT

package main

// What `agt run` shows while the agent works: one line for each thing a person
// would want to know about. Everything else is in `agt runs show <id>`.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/controlplane"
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
		what := wholeInput(p.Input)
		if utf8.RuneCountInString(what) > 1000 {
			// Nobody should say yes to a part of a command.
			return fmt.Sprintf("  ? may it use %s? It waits for your answer. What it wants to do is long; read all of it: %s approvals",
				oneLine(p.ToolName, 40), brand.CLI)
		}
		if why := whyItAsks(p.Reason); why != "" {
			what += "\n    " + why
		}
		return fmt.Sprintf("  ? may it use %s: %s\n    it waits for your answer: %s approve %s  or  %s deny %s", oneLine(p.ToolName, 40), what, brand.CLI, id, brand.CLI, id)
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

// runFailure says why a run ended without an answer.
func runFailure(err error) string {
	switch {
	case errors.Is(err, controlplane.ErrConnectionLost):
		return fmt.Sprintf("the connection to %s broke off. If it was stopped or restarted, the run goes on when it is back: %s runs", brand.Name, brand.CLI)
	case strings.HasSuffix(err.Error(), context.Canceled.Error()):
		return "the run was stopped"
	case strings.HasSuffix(err.Error(), context.DeadlineExceeded.Error()) && !strings.Contains(err.Error(), llm.ErrNoAnswer.Error()):
		return "the run took longer than it may"
	}
	return err.Error()
}

// wholeInput is all of what a tool gets, for a person who has to allow it: nothing left
// out, and what a terminal would hide or obey is written as an escape. A command that
// comes alone is shown without the JSON around it.
func wholeInput(input json.RawMessage) string {
	text := string(input)
	var inner string
	if json.Unmarshal(input, &inner) == nil { // an approval carries the input as text
		text = inner
	}
	var fields map[string]any
	if json.Unmarshal([]byte(text), &fields) == nil && len(fields) == 1 {
		if command, ok := fields["command"].(string); ok {
			text = command
		}
	}
	var b strings.Builder
	for _, r := range text {
		switch {
		case r == '\n':
			b.WriteString(`\n`)
		case !unicode.IsPrint(r):
			fmt.Fprintf(&b, `\u%04x`, r)
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

// whatFor picks the part of a tool's input that says what it is used for.
func whatFor(input json.RawMessage) string {
	var fields map[string]any
	if json.Unmarshal(input, &fields) != nil {
		return ""
	}
	if paths, ok := fields["paths"].([]any); ok && len(paths) > 0 {
		var names []string
		for _, p := range append([]any{fields["path"]}, paths...) {
			if s, ok := p.(string); ok && strings.TrimSpace(s) != "" {
				names = append(names, s)
			}
		}
		if len(names) > 0 {
			return strings.Join(names, ", ")
		}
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
