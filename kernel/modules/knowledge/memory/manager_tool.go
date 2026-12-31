// SPDX-License-Identifier: MIT

package memory

// Provenance: Package memory: toolapi.Tool surface for the memory manager (toolInput +
//             memoryTool + Tool + Definition + Invoke). The context.Context helpers
//             (WithCorrelation + CorrelationFrom + WithScope + ScopeFrom) moved to
//             manager_tool_ctx.go; the small tool helpers (toolActor + toolTags +
//             scopeOf + filterScope + renderHits + plural + distillResult) moved to
//             manager_tool_helpers.go. Day-211 god-file split. Public API unchanged.

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
)

// maxToolContent bounds one note of an agent: whoever recalls it reads all of it.
const maxToolContent = 8000

type toolInput struct {
	Action     string   `json:"action"`
	Subject    string   `json:"subject"`
	Content    string   `json:"content"`
	Type       Type     `json:"type"`
	Evidence   Evidence `json:"evidence"`
	HalfLifeMS int64    `json:"half_life_ms"`
	Query      string   `json:"query"`
	Limit      int      `json:"limit"`
	ID         string   `json:"id"`
	IDs        []string `json:"ids"`
	Shared     bool     `json:"shared"`
	Scope      string   `json:"scope"`
}

// memoryTool is the in-process toolapi.Tool that lets the agent remember,
// recall, and forget during a run. Writes are journaled by the Manager under
// the run's correlation (read from ctx via CorrelationFrom).
type memoryTool struct{ mgr *Manager }

// Tool returns the agent-facing memory tool. Register it under the name
// "memory" in the agent loop's tool map.
func (m *Manager) Tool() toolapi.Tool { return memoryTool{mgr: m} }

func (t memoryTool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{
		Name:       "memory",
		Capability: toolapi.ToolCapability{Name: string(edict.CapMemory)},
		Description: "Keep what is worth knowing across tasks. remember stores a fact, recall searches, find_related, forget and " +
			"bulk_forget remove. Your notes are PRIVATE to you; recall finds them and the shared ones. Pass shared=true " +
			"only for facts useful to ALL agents (owner preferences, project-wide decisions).",
		Effect: toolapi.ToolEffect{
			Class: toolapi.EffectReversible,
			PredictedEffects: []string{
				"read durable memory for recall/find_related actions",
				"write or tombstone durable memory for remember/forget/bulk_forget actions",
			},
			AffectedResources: []string{"memory store", "agent/private memory scope", "shared memory scope when requested"},
			RollbackNotes:     "Recall needs no rollback. Remembered records can be tombstoned with forget; tombstones and writes are journaled for audit/replay.",
			Confidence:        0.9,
		},
		InputSchema: json.RawMessage(toolInputSchema),
	}
}

func (t memoryTool) Invoke(ctx context.Context, input json.RawMessage) (toolapi.Result, error) {
	var in toolInput
	if err := json.Unmarshal(input, &in); err != nil {
		return toolapi.Result{Output: "invalid memory input: " + err.Error(), IsError: true}, nil
	}
	corr := CorrelationFrom(ctx)
	switch strings.ToLower(strings.TrimSpace(in.Action)) {
	case "remember":
		// Private-by-default (M915): a named agent's write lands in its OWN
		// scope unless it explicitly opts into the shared brain (shared=true,
		// or the "shared" scope sentinel a model may plausibly produce). An
		// explicit scope param still wins; an unscoped run (no agent identity)
		// keeps writing shared, as before.
		scope := strings.TrimSpace(in.Scope)
		switch {
		case in.Shared || strings.EqualFold(scope, "shared"):
			scope = ""
		case scope == "":
			scope = ScopeFrom(ctx)
		}
		if n := utf8.RuneCountInString(in.Content); n > maxToolContent {
			return toolapi.Result{Output: fmt.Sprintf("remember failed: %d characters are too many for a memory (at most %d). Keep the fact itself here, and long text in a file.", n, maxToolContent), IsError: true}, nil
		}
		if in.HalfLifeMS != 0 && in.HalfLifeMS < int64(time.Hour/time.Millisecond) {
			return toolapi.Result{Output: "remember failed: half_life_ms counts milliseconds, and a day is 86400000. Leave it out to keep the note as long as usual.", IsError: true}, nil
		}
		rec, created, err := t.mgr.Remember(corr, RememberSpec{
			Type: in.Type, Subject: in.Subject, Content: in.Content, Tags: toolTags(ctx, scope),
			Evidence: in.Evidence, HalfLifeMS: in.HalfLifeMS,
			Actor: toolActor(ctx), // who is writing — the agent slug, or "agent" (M851)
		})
		if err != nil {
			return toolapi.Result{Output: "remember failed: " + err.Error() + rememberHint(err), IsError: true}, nil
		}
		if rec.SupersededBy != "" {
			now, _, err := t.mgr.Get(rec.SupersededBy)
			if err != nil {
				return toolapi.Result{Output: "remember failed: " + err.Error(), IsError: true}, nil
			}
			return toolapi.Result{Output: fmt.Sprintf("not used: this was replaced by %s, which holds now: %s\nIf that is not true any more, forget %s first and remember this again.",
				shortID(now.ID), strutil.Ellipsis(now.Content, 300, "…"), shortID(now.ID)), IsError: true}, nil
		}
		verb := "reinforced"
		if created {
			verb = "stored"
		}
		where := "shared"
		if scope != "" {
			where = "private to " + scope
		}
		return toolapi.Result{Output: fmt.Sprintf("%s memory %s (%s: %s) — %s", verb, shortID(rec.ID), rec.Type, rec.Subject, where)}, nil
	case "recall":
		limit := in.Limit
		if limit <= 0 {
			limit = 5
		}
		limit = min(limit, 50)
		// The run's per-agent scope (M786) is the DEFAULT visibility: a named
		// agent recalls its own private notes + shared memory without naming
		// itself. An explicit scope param wins (e.g. peeking at a teammate's
		// scope is still expressible — records stay readable, never hidden
		// behind identity).
		scope := strings.TrimSpace(in.Scope)
		if scope == "" {
			scope = ScopeFrom(ctx)
		}
		hits, err := t.mgr.RecallScoped(corr, in.Query, limit, scope)
		if err != nil {
			return toolapi.Result{Output: "recall failed: " + err.Error(), IsError: true}, nil
		}
		return toolapi.Result{Output: renderHits(hits)}, nil
	case "forget":
		id, err := t.mgr.fullID(in.ID)
		if err != nil {
			return toolapi.Result{Output: "forget failed: " + err.Error(), IsError: true}, nil
		}
		ok, err := t.mgr.Forget(corr, id)
		if err != nil {
			return toolapi.Result{Output: "forget failed: " + err.Error(), IsError: true}, nil
		}
		if !ok {
			return toolapi.Result{Output: "no memory with id " + in.ID + "; recall shows the id of each", IsError: true}, nil
		}
		return toolapi.Result{Output: "forgot memory " + in.ID}, nil
	case "find_related":
		if in.ID == "" {
			return toolapi.Result{Output: "find_related requires id", IsError: true}, nil
		}
		limit := in.Limit
		if limit <= 0 {
			limit = 10
		}
		if limit > 100 {
			limit = 100
		}
		id, err := t.mgr.fullID(in.ID)
		if err != nil {
			return toolapi.Result{Output: "find_related failed: " + err.Error(), IsError: true}, nil
		}
		seed, found, err := t.mgr.Get(id)
		if err != nil {
			return toolapi.Result{Output: "find_related failed: " + err.Error(), IsError: true}, nil
		}
		if !found {
			return toolapi.Result{Output: "seed memory id " + in.ID + " not found", IsError: true}, nil
		}
		hits, err := t.mgr.SearchScoped(seed.Content, limit+1, ScopeFrom(ctx)) // +1 because seed itself may appear
		if err != nil {
			return toolapi.Result{Output: "find_related failed: " + err.Error(), IsError: true}, nil
		}
		// Exclude the seed record from results.
		out := make([]string, 0, limit)
		for _, h := range hits {
			if h.Record.ID != id {
				out = append(out, fmt.Sprintf("[%.3f] %s (%s: %s)", h.Score, h.Record.Subject, shortID(h.Record.ID), h.Record.Type))
			}
			if len(out) >= limit {
				break
			}
		}
		if len(out) == 0 {
			return toolapi.Result{Output: "no related memories found for " + in.ID}, nil
		}
		return toolapi.Result{Output: "related memories for " + in.ID + ":\n" + strings.Join(out, "\n")}, nil
	case "bulk_forget":
		if len(in.IDs) == 0 {
			return toolapi.Result{Output: "bulk_forget requires ids", IsError: true}, nil
		}
		if len(in.IDs) > 500 {
			return toolapi.Result{Output: "bulk_forget exceeds 500 ids per call", IsError: true}, nil
		}
		var forgotten, notFound int
		for _, id := range in.IDs {
			full, err := t.mgr.fullID(id)
			if err != nil {
				return toolapi.Result{Output: fmt.Sprintf("bulk_forget stopped after %d: %v", forgotten, err), IsError: true}, nil
			}
			ok, err := t.mgr.Forget(corr, full)
			if err != nil {
				return toolapi.Result{Output: "bulk_forget failed: " + err.Error(), IsError: true}, nil
			}
			if ok {
				forgotten++
			} else {
				notFound++
			}
		}
		return toolapi.Result{Output: fmt.Sprintf("forgotten: %d  not_found: %d", forgotten, notFound)}, nil
	default:
		return toolapi.Result{Output: "unknown action " + in.Action + " (remember|recall|forget|find_related|bulk_forget)", IsError: true}, nil
	}
}
