// SPDX-License-Identifier: MIT

package memory

// Provenance: Package memory: small tool helpers — toolActor (extract the caller's
//             agent slug from context) + toolTags (the per-call tag set) + scopeOf
//             (read the scope tag) + filterScope (scope filter on Records) +
//             renderHits (markdown table renderer for scored hits) + plural
//             (n-things pluraliser) + distillResult (the LLM-distilled record
//             payload). Extracted from manager_tool.go during the Day-211 god-file
//             split. Public API unchanged.

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/memoryapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

// toolActor resolves who an agent's memory write should be attributed to (M851):
// the named roster agent's slug when the run executes AS one, else the generic
// "agent" (a default-identity run). Operator (console/CLI) and distilled writes
// set their own actor at their call sites.
func toolActor(ctx context.Context) string {
	if slug := toolapi.AgentFromContext(ctx); slug != "" {
		return slug
	}
	return "agent"
}

// toolTags builds a tool write's tag map. Tool writes are tagged source=agent so
// they are distinguishable from operator and distilled writes; a non-empty scope
// tag makes the note private to that namespace (recall only surfaces it when the
// same scope is requested) — the per-agent layer over shared memory (M652/M915).
func toolTags(ctx context.Context, scope string) map[string]string {
	t := map[string]string{"source": "agent"}
	if toolapi.ReadOutsideText(ctx) {
		t[memoryapi.OutsideTag] = "yes"
	}
	if scope != "" {
		t["scope"] = scope
	}
	return t
}

// scopeOf extracts the scope tag from a record's tag map ("" = shared).
func scopeOf(tags map[string]string) string {
	if tags == nil {
		return ""
	}
	return tags["scope"]
}

// filterScope drops records private to a scope other than the requested one.
// A record is visible when it carries no scope tag (shared) or its scope equals
// the caller's. Returns a new slice; the input is not mutated.
func filterScope(recs []Record, scope string) []Record {
	out := make([]Record, 0, len(recs))
	for _, r := range recs {
		rs := ""
		if r.Tags != nil {
			rs = r.Tags["scope"]
		}
		if rs == "" || rs == scope {
			out = append(out, r)
		}
	}
	return out
}

func renderHits(hits []Scored) string {
	if len(hits) == 0 {
		return "no relevant memory found"
	}
	var b strings.Builder
	fmt.Fprintf(&b, "%d relevant memor%s:\n", len(hits), plural(len(hits)))
	for _, h := range hits {
		scope := ""
		if h.Record.Tags != nil && h.Record.Tags["scope"] != "" {
			scope = " (scope: " + h.Record.Tags["scope"] + ")"
		}
		fmt.Fprintf(&b, "- %s [%s] %s: %s%s\n", shortID(h.Record.ID), h.Record.Type, h.Record.Subject, strutil.Ellipsis(h.Record.Content, maxToolContent, "…"), scope)
	}
	return strings.TrimRight(b.String(), "\n")
}

// shortID is the part of an id that people and models are shown.
func shortID(id string) string { return id[:min(len(id), 12)] }

// fullID finds the record whose id begins with what was shown of it. An id that fits none
// comes back as it is.
func (m *Manager) fullID(id string) (string, error) {
	id = strings.TrimSpace(id)
	if _, found, err := m.store.Get(id); err != nil || found || len(id) < 6 {
		return id, err
	}
	all, err := m.store.All()
	if err != nil {
		return "", err
	}
	full := ""
	for _, r := range all {
		if strings.HasPrefix(r.ID, id) {
			if full != "" {
				return "", fmt.Errorf("more than one memory has an id that begins with %s", id)
			}
			full = r.ID
		}
	}
	return cmp.Or(full, id), nil
}

// rememberHint tells the model what to do about a note that was not taken.
func rememberHint(err error) string {
	switch {
	case !errors.Is(err, errLowValue):
		return ""
	case strings.Contains(err.Error(), "transient"):
		return ". It speaks of a passing time (today, currently, ...): write what stays true, or say with half_life_ms how long it counts"
	case strings.Contains(err.Error(), "execution_log"):
		return ". It reads like the output of a command: write what is worth knowing later"
	}
	return ". Say who or what it is about in subject"
}

func plural(n int) string {
	if n == 1 {
		return "y"
	}
	return "ies"
}

// --- distillation ---------------------------------------------------------

// distillSystem instructs the provider to extract durable, reusable facts
// from a completed task. The model must return a JSON object so parsing is
// deterministic; any non-JSON or empty response yields zero facts (the
// best-effort contract — distillation never fails a task).
const distillSystem = `You review a completed agent task and extract durable, reusable facts worth remembering for future tasks. ` +
	`Return ONLY a JSON object of the form {"facts":[{"subject":"...","content":"...","type":"FACT|SUMMARY|PREFERENCE"}]}. ` +
	`Extract at most 3 facts. Prefer specific, durable knowledge (project structure, decisions, user preferences) over transient details. ` +
	`If nothing is worth remembering, return {"facts":[]}.`

type distillResult struct {
	Facts []struct {
		Subject string `json:"subject"`
		Content string `json:"content"`
		Type    Type   `json:"type"`
	} `json:"facts"`
}

// Distill runs one best-effort LLM call over a task transcript and stores any
// extracted facts (tagged source=distill) under corr. It returns the ids it
