// SPDX-License-Identifier: MIT

// Package db is the in-process `db` tool: it gives the agent a real database to
// work with — the Personal Data Lake (M834). One agent can create a collection
// (table), insert/query/update/delete records, and another agent (or the human
// in chat) reads the same data later. It is the agent-facing front of
// kernel/modules/artifacts/datalake; the Web UI renders the same collections.
//
// Capability-wise a db op reads or writes structured local state, mapped onto
// the memory capability (the existing "agent's own durable knowledge" axis) so
// it inherits the same allow-by-default posture without a new grant.
package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/agezt/agezt/kernel/contract/datalakeapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
)

// Store is the port the tool drives the lake through — the CONTRACT's port
// (kernel/contract/datalakeapi), so the tool names the rows and the port and
// never the module that keeps the lake.
type Store = datalakeapi.Lake

// Tool is the `db` implementation of toolapi.Tool.
type Tool struct {
	lake Store
}

// New returns an empty Tool; call SetStore before use.
func New() *Tool { return &Tool{} }

// SetStore injects the data lake (done by the daemon after the kernel opens).
func (t *Tool) SetStore(s Store) { t.lake = s }

// Definition implements toolapi.Tool.
func (t *Tool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{
		Name:       "db",
		Brief:      "tables you keep for the person: expenses, lists, habits, any records to add to and add up",
		Capability: toolapi.ToolCapability{Name: string(edict.CapMemory)},
		Description: "Your Personal Data Lake: real databases you can build and use, shared with the other agents and the human, " +
			"who sees them in the Data view. list_collections; create_collection {name, title?, icon?, view?, fields?}; " +
			"drop_collection {name}; insert {collection, record}; get/delete {collection, id}; update {collection, id, " +
			"record}; query {collection, search?, equals?, sort?, desc?, limit?}. For structured things (expenses, tasks, " +
			"contacts, notes, …) use it instead of free text.",
		InputSchema: json.RawMessage(`{
  "type": "object",
  "required": ["op"],
  "properties": {
    "op":         {"type":"string", "enum":["list_collections","create_collection","drop_collection","insert","get","update","delete","query"]},
    "collection": {"type":"string"},
    "name":       {"type":"string", "description":"The collection's name."},
    "title":      {"type":"string"},
    "icon":       {"type":"string", "description":"A lucide icon name."},
    "view":       {"type":"string", "description":"table|expense|calendar|tasks|notes|habits|bookmarks|contacts"},
    "fields":     {"type":"array", "items":{"type":"object"}, "description":"[{name,type,label}]"},
    "id":         {"type":"string", "description":"The record."},
    "record":     {"type":"object", "description":"Its fields."},
    "search":     {"type":"string", "description":"Text in any field, any case."},
    "equals":     {"type":"object", "description":"Exact field values."},
    "sort":       {"type":"string", "description":"Field to sort by."},
    "desc":       {"type":"boolean"},
    "limit":      {"type":"integer", "description":"Default 50, max 500."}
  }
}`),
		Effect: toolapi.ToolEffect{
			Class: toolapi.EffectCompensable,
			PredictedEffects: []string{
				"Read data lake schemas and records for list/get/query operations.",
				"Create or drop collections and insert, update, or delete structured records for mutating operations.",
			},
			AffectedResources: []string{"Personal Data Lake collections", "shared structured records visible to agents and the human"},
			RollbackNotes:     "Reads need no rollback; compensate mutations by recreating dropped collections, deleting inserted records, or writing corrective updates from journal/provenance.",
			Confidence:        0.75,
		},
	}
}

type input struct {
	Op         string              `json:"op"`
	Collection string              `json:"collection,omitempty"`
	Name       string              `json:"name,omitempty"`
	Title      string              `json:"title,omitempty"`
	Icon       string              `json:"icon,omitempty"`
	View       string              `json:"view,omitempty"`
	Fields     []datalakeapi.Field `json:"fields,omitempty"`
	ID         string              `json:"id,omitempty"`
	Record     map[string]any      `json:"record,omitempty"`
	Search     string              `json:"search,omitempty"`
	Equals     map[string]any      `json:"equals,omitempty"`
	Sort       string              `json:"sort,omitempty"`
	Desc       bool                `json:"desc,omitempty"`
	Limit      int                 `json:"limit,omitempty"`
}

const defaultQueryLimit = 50

// Invoke implements toolapi.Tool.
func (t *Tool) Invoke(ctx context.Context, raw json.RawMessage) (toolapi.Result, error) {
	var in input
	if err := json.Unmarshal(raw, &in); err != nil {
		return toolapi.Result{}, fmt.Errorf("db: parse input: %w", err)
	}
	if t.lake == nil {
		return errResult("data lake unavailable"), nil
	}
	// Provenance: stamp both the acting durable agent and the run correlation
	// when available, so Data Lake rows answer "which agent wrote this?" without
	// requiring a journal lookup.
	actor := dataLakeActor(ctx)

	switch strings.ToLower(strings.TrimSpace(in.Op)) {
	case "list_collections":
		return jsonResult(map[string]any{"collections": t.lake.ListCollections()})
	case "create_collection":
		return t.create(in, actor)
	case "drop_collection":
		return t.drop(in)
	case "insert":
		return t.insert(in, actor)
	case "get":
		return t.get(in)
	case "update":
		return t.update(in, actor)
	case "delete":
		return t.del(in)
	case "query":
		return t.query(in)
	default:
		return errResult("op must be one of list_collections, create_collection, drop_collection, insert, get, update, delete, query"), nil
	}
}

func dataLakeActor(ctx context.Context) string {
	agentSlug := strings.TrimSpace(toolapi.AgentFromContext(ctx))
	corr := strings.TrimSpace(toolapi.CorrelationFromContext(ctx))
	switch {
	case agentSlug != "" && corr != "":
		return agentSlug + ":" + corr
	case agentSlug != "":
		return agentSlug
	case corr != "":
		return corr
	default:
		return "agent"
	}
}

func (t *Tool) create(in input, actor string) (toolapi.Result, error) {
	name := firstNonEmpty(in.Name, in.Collection)
	sc, err := t.lake.CreateCollection(datalakeapi.Schema{
		Name: name, Title: in.Title, Icon: in.Icon, View: in.View, Fields: in.Fields,
	}, actor)
	if err != nil {
		if errors.Is(err, datalakeapi.ErrExists) {
			return errResult(fmt.Sprintf("collection %q already exists", name)), nil
		}
		return errResult(err.Error()), nil
	}
	return jsonResult(map[string]any{"created": true, "collection": sc})
}

func (t *Tool) drop(in input) (toolapi.Result, error) {
	name := firstNonEmpty(in.Name, in.Collection)
	if err := t.lake.DropCollection(name); err != nil {
		return errResult(dropErr(name, err)), nil
	}
	return jsonResult(map[string]any{"dropped": name})
}

func dropErr(name string, err error) string {
	switch {
	case errors.Is(err, datalakeapi.ErrNotFound):
		return fmt.Sprintf("no such collection %q", name)
	case errors.Is(err, datalakeapi.ErrSystem):
		return fmt.Sprintf("%q is a built-in collection and cannot be dropped", name)
	default:
		return err.Error()
	}
}

func (t *Tool) insert(in input, actor string) (toolapi.Result, error) {
	if in.Collection == "" {
		return errResult("collection required for insert"), nil
	}
	r, err := t.lake.Insert(in.Collection, in.Record, actor)
	if err != nil {
		return errResult(notFoundOr(in.Collection, err)), nil
	}
	return jsonResult(map[string]any{"inserted": true, "record": r})
}

func (t *Tool) get(in input) (toolapi.Result, error) {
	if in.Collection == "" || in.ID == "" {
		return errResult("collection and id required for get"), nil
	}
	r, err := t.lake.Get(in.Collection, in.ID)
	if err != nil {
		return errResult(notFoundOr(in.Collection+"/"+in.ID, err)), nil
	}
	return jsonResult(map[string]any{"record": r})
}

func (t *Tool) update(in input, actor string) (toolapi.Result, error) {
	if in.Collection == "" || in.ID == "" {
		return errResult("collection and id required for update"), nil
	}
	r, err := t.lake.Update(in.Collection, in.ID, in.Record, actor)
	if err != nil {
		return errResult(notFoundOr(in.Collection+"/"+in.ID, err)), nil
	}
	return jsonResult(map[string]any{"updated": true, "record": r})
}

func (t *Tool) del(in input) (toolapi.Result, error) {
	if in.Collection == "" || in.ID == "" {
		return errResult("collection and id required for delete"), nil
	}
	if err := t.lake.Delete(in.Collection, in.ID); err != nil {
		return errResult(notFoundOr(in.Collection+"/"+in.ID, err)), nil
	}
	return jsonResult(map[string]any{"deleted": in.ID})
}

const maxQueryLimit = 500

func (t *Tool) query(in input) (toolapi.Result, error) {
	if in.Collection == "" {
		return errResult("collection required for query"), nil
	}
	limit := in.Limit
	if limit <= 0 {
		limit = defaultQueryLimit
	} else if limit > maxQueryLimit {
		limit = maxQueryLimit
	}
	recs, err := t.lake.Query(in.Collection, datalakeapi.Query{
		Search: in.Search, Equals: in.Equals, SortBy: in.Sort, Desc: in.Desc, Limit: limit,
	})
	if err != nil {
		return errResult(notFoundOr(in.Collection, err)), nil
	}
	return jsonResult(map[string]any{"count": len(recs), "records": recs})
}

func notFoundOr(what string, err error) string {
	if errors.Is(err, datalakeapi.ErrNotFound) {
		return fmt.Sprintf("no such collection or record: %s", what)
	}
	return err.Error()
}

func firstNonEmpty(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return a
	}
	return b
}

func jsonResult(v any) (toolapi.Result, error) {
	out, err := toolapi.Indent(v)
	if err != nil {
		return errResult("encode: " + err.Error()), nil
	}
	return toolapi.Result{Output: string(out)}, nil
}

func errResult(msg string) toolapi.Result {
	return toolapi.Result{Output: "db: " + msg, IsError: true}
}
