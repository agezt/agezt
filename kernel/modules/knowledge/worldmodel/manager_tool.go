// SPDX-License-Identifier: MIT

package worldmodel

// Provenance: World model tool + correlation: CorrelationFrom +
//             Tool/Definition/Invoke + renderResolve + renderNeighbors. Code
//             extracted from manager.go during the Day-65 god-file split. Public API
//             unchanged.

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
)

// CorrelationFrom extracts the correlation id set by opapi.WithCorrelation.
//
// The binder itself lives in the CONTRACT's shared helper
// (kernel/contract/opapi): the correlation id is the host's operation
// identity, and it must be the SAME key the layers above the module write
// and the tool reads. The module only reads it.
func CorrelationFrom(ctx context.Context) string {
	return opapi.CorrelationFromContext(ctx)
}

// --- agent tool -----------------------------------------------------------

const toolInputSchema = `{
  "type": "object",
  "properties": {
    "action":  {"type": "string", "enum": ["add", "relate", "resolve", "neighbors"]},
    "kind":    {"type": "string", "description": "add: project|repo|person|org|account|device|channel|topic|task; default topic"},
    "name":    {"type": "string", "description": "add: the entity"},
    "aliases": {"type": "array", "items": {"type": "string"}, "description": "add: other phrases for it"},
    "from":    {"type": "string", "description": "relate: an entity"},
    "verb":    {"type": "string", "description": "relate: owns|depends_on|member_of|prefers|relates_to|assigned_to|derived_from"},
    "to":      {"type": "string", "description": "relate: the other entity"},
    "query":   {"type": "string", "description": "resolve: a phrase; neighbors: an entity"},
    "limit":   {"type": "integer", "description": "resolve: default 5"}
  },
  "required": ["action"]
}`

type toolInput struct {
	Action  string            `json:"action"`
	Kind    Kind              `json:"kind"`
	Name    string            `json:"name"`
	Aliases []string          `json:"aliases"`
	Attrs   map[string]string `json:"attrs"`
	From    string            `json:"from"`
	Verb    Verb              `json:"verb"`
	To      string            `json:"to"`
	Query   string            `json:"query"`
	Limit   int               `json:"limit"`
}

type worldTool struct{ g *Graph }

// Tool returns the agent-facing world-model tool. Register it under the name
// "world" in the agent loop's tool map.
func (g *Graph) Tool() toolapi.Tool { return worldTool{g: g} }

func (t worldTool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{
		Name:       "world",
		Brief:      "people, projects and things, and how they belong together",
		Capability: toolapi.ToolCapability{Name: string(edict.CapWorld)},
		Description: "The world model: the graph of the operator's projects, repos, people and topics and how they relate. " +
			"add records an entity, relate links two, resolve finds what a phrase refers to, neighbors lists what an " +
			"entity connects to.",
		Effect: toolapi.ToolEffect{
			Class: toolapi.EffectReversible,
			PredictedEffects: []string{
				"read world-model entities and relationships for resolve/neighbors",
				"upsert entities or relationships for add/relate",
			},
			AffectedResources: []string{"world-model graph"},
			RollbackNotes:     "Read operations need no rollback. Added entities/relations are journaled and can be superseded or removed by a later world-model correction.",
			Confidence:        0.85,
		},
		InputSchema: json.RawMessage(toolInputSchema),
	}
}

func (t worldTool) Invoke(ctx context.Context, input json.RawMessage) (toolapi.Result, error) {
	var in toolInput
	if err := json.Unmarshal(input, &in); err != nil {
		return toolapi.Result{Output: "invalid world input: " + err.Error(), IsError: true}, nil
	}
	corr := CorrelationFrom(ctx)
	switch strings.ToLower(strings.TrimSpace(in.Action)) {
	case "add":
		e, created, err := t.g.Upsert(corr, UpsertSpec{Kind: in.Kind, Name: in.Name, Aliases: in.Aliases, Attrs: in.Attrs})
		if err != nil {
			return toolapi.Result{Output: "add failed: " + err.Error(), IsError: true}, nil
		}
		verb := "reinforced"
		if created {
			verb = "added"
		}
		return toolapi.Result{Output: fmt.Sprintf("%s entity %s (%s: %s)", verb, e.ID[:12], e.Kind, e.Name)}, nil
	case "relate":
		r, err := t.g.Relate(corr, in.From, in.Verb, in.To)
		if err != nil {
			return toolapi.Result{Output: "relate failed: " + err.Error(), IsError: true}, nil
		}
		return toolapi.Result{Output: fmt.Sprintf("related %s %s %s", in.From, r.Verb, in.To)}, nil
	case "resolve":
		limit := in.Limit
		if limit <= 0 {
			limit = 5
		}
		hits, err := t.g.Resolve(corr, in.Query, limit)
		if err != nil {
			return toolapi.Result{Output: "resolve failed: " + err.Error(), IsError: true}, nil
		}
		return toolapi.Result{Output: renderResolve(in.Query, hits)}, nil
	case "neighbors":
		hits, err := t.g.ResolveQuiet(in.Query, 1)
		if err != nil || len(hits) == 0 {
			return toolapi.Result{Output: "no entity matches " + in.Query, IsError: true}, nil
		}
		ns, err := t.g.Neighbors(hits[0].Entity.ID)
		if err != nil {
			return toolapi.Result{Output: "neighbors failed: " + err.Error(), IsError: true}, nil
		}
		return toolapi.Result{Output: renderNeighbors(hits[0].Entity, ns)}, nil
	default:
		return toolapi.Result{Output: "unknown action " + in.Action + " (add|relate|resolve|neighbors)", IsError: true}, nil
	}
}

func renderResolve(phrase string, hits []ScoredEntity) string {
	if len(hits) == 0 {
		return fmt.Sprintf("%q resolves to nothing known", phrase)
	}
	var b strings.Builder
	fmt.Fprintf(&b, "%q resolves to:\n", phrase)
	for _, h := range hits {
		fmt.Fprintf(&b, "- [%s] %s\n", h.Entity.Kind, h.Entity.Name)
	}
	return strings.TrimRight(b.String(), "\n")
}

func renderNeighbors(e Entity, ns []Neighbor) string {
	if len(ns) == 0 {
		return e.Name + " has no known relations"
	}
	var b strings.Builder
	fmt.Fprintf(&b, "%s connects to:\n", e.Name)
	for _, n := range ns {
		other := n.Other.Name
		if other == "" {
			other = "(forgotten)"
		}
		if n.Outgoing {
			fmt.Fprintf(&b, "- %s %s\n", n.Relation.Verb, other)
		} else {
			fmt.Fprintf(&b, "- %s %s (incoming)\n", n.Relation.Verb, other)
		}
	}
	return strings.TrimRight(b.String(), "\n")
}
