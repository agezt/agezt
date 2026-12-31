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
	switch slug := toolapi.AgentFromContext(ctx); slug {
	case "":
		return "agent"
	case "operator", "distill", "brain-distill", "profile":
		return "agent:" + slug // an agent of that name is not the owner, nor the daemon
	default:
		return slug
	}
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

// visibleTo is the scope whose notes a call sees beside the shared ones: the one it names,
// or the agent's own.
func visibleTo(ctx context.Context, scope string) string {
	return cmp.Or(strings.TrimSpace(scope), ScopeFrom(ctx))
}

// shortID is the part of an id that people and models are shown.
func shortID(id string) string { return id[:min(len(id), 12)] }

// fullID finds the record whose id begins with what was shown of it, among those that scope
// sees. An empty answer means that there is none.
func (m *Manager) fullID(id, scope string) (string, error) {
	if id = strings.TrimSpace(id); len(id) < 6 {
		return "", nil
	}
	all, err := m.store.All()
	if err != nil {
		return "", err
	}
	full := ""
	for _, r := range filterScope(all, scope) {
		if r.ID == id {
			return id, nil
		}
		if strings.HasPrefix(r.ID, id) {
			if full != "" {
				return "", fmt.Errorf("more than one memory has an id that begins with %s", id)
			}
			full = r.ID
		}
	}
	return full, nil
}

// forgetFor forgets a record for an agent. In a run that has read text from outside, what
// the owner wrote stays: a page could have asked for it.
func (m *Manager) forgetFor(ctx context.Context, corr, id, scope string) (bool, error) {
	full, err := m.fullID(id, scope)
	if err != nil || full == "" {
		return false, err
	}
	r, found, err := m.store.Get(full)
	if err != nil || !found {
		return false, err
	}
	// scope is what the call names, so it says where to look and not what is allowed.
	if s := scopeOf(r.Tags); s != "" && s != ScopeFrom(ctx) && r.AddedBy != toolActor(ctx) {
		return false, fmt.Errorf("%s is a private note of another agent", shortID(full))
	}
	if toolapi.ReadOutsideText(ctx) {
		if r.Active() && owned(r) {
			return false, fmt.Errorf("the owner wrote %s, and this run has read text from outside. Tell the owner; `agt memory forget %s` does it", shortID(full), shortID(full))
		}
	}
	return m.Forget(corr, full)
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
	case strings.Contains(err.Error(), "system_agent"):
		return "" // a guardian has nothing to write here; its report is its answer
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
