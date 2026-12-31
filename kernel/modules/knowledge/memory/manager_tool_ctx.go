// SPDX-License-Identifier: MIT

package memory

// Provenance: Package memory: context.Context readers for the memory tool's
//             correlation + scope threading (CorrelationFrom + ScopeFrom).
//             Extracted from manager_tool.go during the Day-211 god-file split.
//
// The SEAM moved to the CONTRACT (W3.57): the runtime sets the correlation and
// the scope on a run's context, and the module's tool reads them — so the
// layers above the module would have to name this module to set them. The
// keys live in the contract with the helpers: a context key is an identity,
// and two packages that each define one would not see each other's values.
//
// The SETTERS are the contract's alone now: the layers above the module write
// the seam, and they may not name the module to do it. The module only READS
// it — so it keeps the readers and no longer re-exports the writers.

import (
	"context"

	"github.com/agezt/agezt/kernel/contract/memoryapi"
)

// CorrelationFrom extracts the correlation id set by WithCorrelation.
func CorrelationFrom(ctx context.Context) string {
	return memoryapi.CorrelationFrom(ctx)
}

// ScopeFrom extracts the per-agent memory scope set by WithScope ("" = none).
func ScopeFrom(ctx context.Context) string {
	return memoryapi.ScopeFrom(ctx)
}

// --- agent tool -----------------------------------------------------------

// toolInputSchema is the JSON Schema advertised to the model for the
// in-process `memory` tool.
const toolInputSchema = `{
  "type": "object",
  "properties": {
    "action":  {"type": "string", "enum": ["remember", "recall", "forget", "find_related", "bulk_forget"]},
    "subject": {"type": "string", "description": "remember: who or what it is about"},
    "content": {"type": "string", "description": "remember: the fact"},
    "type":    {"type": "string", "enum": ["FACT","SUMMARY","RELATION","PREFERENCE","OBSERVATION"], "description": "remember: default FACT"},
    "evidence":{"type": "string", "enum": ["observed","inferred","curated","constraint"], "description": "remember: how you know it; default inferred"},
    "half_life_ms":{"type": "integer", "description": "remember: milliseconds until it fades (a day is 86400000); leave out for the usual time"},
    "query":   {"type": "string", "description": "For recall: what to look for"},
    "limit":   {"type": "integer", "description": "recall: default 5"},
    "id":      {"type": "string", "description": "forget/find_related: the id recall shows"},
    "ids":     {"type": "array", "items": {"type": "string"}, "description": "bulk_forget: the records"},
    "shared":  {"type": "boolean", "description": "remember: write it for every agent. Default false: private to you."},
    "scope":   {"type": "string", "description": "A namespace of its own, e.g. a role like \"researcher\". remember: keep the note there (default: your own). recall: look there too; shared notes are always found, other agents' never."}
  },
  "required": ["action"]
}`
