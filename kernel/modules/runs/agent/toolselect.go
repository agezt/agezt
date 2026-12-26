// SPDX-License-Identifier: MIT

package agent

import (
	"context"
	"encoding/json"
	"maps"
	"sort"
	"strings"
	"unicode"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

// ToolSelectionRequest is the context a discovery layer receives before each
// provider call. It may return any subset of Tools; the loop will normalize that
// subset back to the original definitions by name so selectors cannot mutate
// schemas or invent tools.
type ToolSelectionRequest struct {
	Intent   string
	Iter     int
	Messages []llm.Message
	Tools    []toolapi.ToolDef
}

// ToolSelector chooses which registered tools should be offered on a provider
// call. Nil means "offer every available tool" (the historical behaviour).
type ToolSelector func(ctx context.Context, req ToolSelectionRequest) ([]toolapi.ToolDef, error)

// LexicalToolSelector returns a deterministic capability/semantic selector that
// ranks tools by overlap between the task text and each tool's name,
// description, and schema text. It is intentionally conservative: if no tool has
// a positive match, it returns all tools rather than hiding a needed capability.
// max <= 0 disables selection.
func LexicalToolSelector(max int) ToolSelector {
	return lexicalToolSelector(max, nil, true)
}

// DeferredLexicalToolSelector ranks tools like LexicalToolSelector, but keeps
// pinned catalog/search tools visible and does not fall back to exposing every
// schema on a no-match turn. This is the small-schema mode: what a pinned search
// tool found, and what the run has already used, is offered from then on.
func DeferredLexicalToolSelector(max int, pinned []string) ToolSelector {
	return lexicalToolSelector(max, pinned, false)
}

func lexicalToolSelector(max int, pinned []string, fallbackAll bool) ToolSelector {
	if max <= 0 {
		return nil
	}
	pinnedSet := map[string]bool{}
	for _, name := range pinned {
		if strings.TrimSpace(name) != "" {
			pinnedSet[name] = true
		}
	}
	searchTools := pinnedSet
	return func(_ context.Context, req ToolSelectionRequest) ([]toolapi.ToolDef, error) {
		if len(req.Tools) <= max {
			return append([]toolapi.ToolDef(nil), req.Tools...), nil
		}
		pinnedSet := searchTools
		if len(searchTools) > 0 {
			pinnedSet = foundTools(req.Messages, searchTools)
		}
		query := req.Intent
		for _, m := range req.Messages {
			if m.Role == llm.RoleUser {
				query += " " + m.Content
			}
		}
		q := tokenSet(query)
		if len(q) == 0 {
			if fallbackAll {
				return append([]toolapi.ToolDef(nil), req.Tools...), nil
			}
			return pinnedTools(req.Tools, pinnedSet), nil
		}

		type scored struct {
			def   toolapi.ToolDef
			score int
			index int
		}
		rows := make([]scored, 0, len(req.Tools))
		for i, t := range req.Tools {
			if pinnedSet[t.Name] {
				continue
			}
			rows = append(rows, scored{def: t, score: toolScore(q, t), index: i})
		}
		pinnedOut := pinnedTools(req.Tools, pinnedSet)
		if len(rows) == 0 {
			return pinnedOut, nil
		}
		sort.SliceStable(rows, func(i, j int) bool {
			if rows[i].score != rows[j].score {
				return rows[i].score > rows[j].score
			}
			if rows[i].def.Name != rows[j].def.Name {
				return rows[i].def.Name < rows[j].def.Name
			}
			return rows[i].index < rows[j].index
		})
		if rows[0].score <= 0 {
			if fallbackAll {
				return append([]toolapi.ToolDef(nil), req.Tools...), nil
			}
			return pinnedOut, nil
		}
		limit := max
		if limit > len(rows) {
			limit = len(rows)
		}
		out := make([]toolapi.ToolDef, 0, len(pinnedOut)+limit)
		out = append(out, pinnedOut...)
		selected := 0
		for _, row := range rows {
			if row.score <= 0 || selected >= limit {
				break
			}
			out = append(out, row.def)
			selected++
		}
		return out, nil
	}
}

// foundTools adds to the search tools the ones that they found and those that the run
// has used.
func foundTools(messages []llm.Message, searchTools map[string]bool) map[string]bool {
	out := maps.Clone(searchTools)
	searches := map[string]bool{}
	for _, m := range messages {
		for _, call := range m.ToolCalls {
			out[call.Name] = true
			if searchTools[call.Name] {
				searches[call.ID] = true
			}
		}
		if m.Role != llm.RoleTool || !searches[m.ToolCallID] {
			continue
		}
		var found struct {
			Tools []struct {
				Name string `json:"name"`
			} `json:"tools"`
		}
		if json.Unmarshal([]byte(m.Content), &found) == nil {
			for _, t := range found.Tools {
				out[t.Name] = true
			}
		}
	}
	return out
}

func pinnedTools(tools []toolapi.ToolDef, pinned map[string]bool) []toolapi.ToolDef {
	if len(pinned) == 0 {
		return nil
	}
	out := make([]toolapi.ToolDef, 0, len(pinned))
	for _, t := range tools {
		if pinned[t.Name] {
			out = append(out, t)
		}
	}
	return out
}

func normalizeSelectedTools(available, selected []toolapi.ToolDef) []toolapi.ToolDef {
	byName := make(map[string]toolapi.ToolDef, len(available))
	for _, t := range available {
		byName[t.Name] = t
	}
	out := make([]toolapi.ToolDef, 0, len(selected))
	seen := map[string]bool{}
	for _, t := range selected {
		if seen[t.Name] {
			continue
		}
		if original, ok := byName[t.Name]; ok {
			out = append(out, original)
			seen[t.Name] = true
		}
	}
	return out
}

func toolScore(query map[string]bool, t toolapi.ToolDef) int {
	name := strings.ToLower(t.Name)
	desc := strings.ToLower(t.Description)
	score := 0
	for q := range query {
		if q == name {
			score += 12
		}
		if strings.Contains(name, q) {
			score += 6
		}
		if strings.Contains(desc, q) {
			score += 2
		}
	}
	for tok := range tokenSet(t.Name + " " + t.Description + " " + string(t.InputSchema)) {
		if query[tok] {
			score += 3
		}
	}
	return score
}

func tokenSet(s string) map[string]bool {
	tokens := map[string]bool{}
	var b strings.Builder
	flush := func() {
		if b.Len() == 0 {
			return
		}
		tok := b.String()
		b.Reset()
		if len(tok) < 3 || toolSelectStopwords[tok] {
			return
		}
		tokens[tok] = true
	}
	for _, r := range strings.ToLower(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == '_' {
			b.WriteRune(r)
			continue
		}
		flush()
	}
	flush()
	return tokens
}

var toolSelectStopwords = map[string]bool{
	"and": true, "are": true, "for": true, "from": true, "has": true,
	"input": true, "object": true, "one": true, "properties": true,
	"required": true, "schema": true, "string": true, "that": true,
	"the": true, "this": true, "tool": true, "type": true, "with": true,
}
