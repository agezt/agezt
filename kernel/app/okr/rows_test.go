// SPDX-License-Identifier: MIT

package okr

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/okrapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
	workapi "github.com/agezt/agezt/kernel/modules/work/api"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// rowsReader is the objective library's READ port. It remembers the filter it
// was asked for, so the test can see the family's own rules at work.
type rowsReader struct {
	rows   []okrapi.Objective
	filter okrapi.Filter
}

func (r *rowsReader) List(filter okrapi.Filter) []okrapi.Objective {
	r.filter = filter
	return r.rows
}

func (r *rowsReader) Get(id string) (okrapi.Objective, bool) {
	for _, objective := range r.rows {
		if objective.ID == id {
			return objective, true
		}
	}
	return okrapi.Objective{}, false
}

// rowsLibrary is the WORK MODULE's objective service. It remembers the verb it
// was asked for and the arguments it was given, and it answers with one
// objective.
type rowsLibrary struct {
	objective okrapi.Objective
	cause     error
	method    string
	corr      string
	args      []any
}

// The fake answers the MODULE's face, not the daemon's: the family binds the
// work module's objective service.
var _ workapi.ObjectiveService = (*rowsLibrary)(nil)

func (l *rowsLibrary) Create(corr string, spec okrapi.CreateSpec) (okrapi.Objective, error) {
	l.method, l.corr, l.args = "create", corr, []any{spec}
	return l.objective, l.cause
}

func (l *rowsLibrary) AddKeyResult(corr, id, title string, target int) (okrapi.Objective, error) {
	l.method, l.corr, l.args = "keyresult", corr, []any{id, title, target}
	return l.objective, l.cause
}

func (l *rowsLibrary) LinkTask(corr, id, kr, task string) (okrapi.Objective, error) {
	l.method, l.corr, l.args = "link", corr, []any{id, kr, task}
	return l.objective, l.cause
}

func (l *rowsLibrary) UnlinkTask(corr, id, kr, task string) (okrapi.Objective, error) {
	l.method, l.corr, l.args = "unlink", corr, []any{id, kr, task}
	return l.objective, l.cause
}

func (l *rowsLibrary) Archive(corr, id string) (okrapi.Objective, error) {
	l.method, l.corr, l.args = "archive", corr, []any{id}
	return l.objective, l.cause
}

func (l *rowsLibrary) Progress(o okrapi.Objective) okrapi.ObjectiveProgress {
	return okrapi.ObjectiveProgress{ObjectiveID: o.ID}
}

func (l *rowsLibrary) ProgressOf(id string) (okrapi.Objective, okrapi.ObjectiveProgress, bool) {
	return l.objective, okrapi.ObjectiveProgress{ObjectiveID: id}, l.objective.ID == id
}

func (l *rowsLibrary) RecomputeForTask(corr, taskID string) {}

// rowsAuth, rowsRouter and rowsAudit are the dispatcher's three ports. The
// door is what this test is about, so the ports say nothing and let every
// request through.
type rowsAuth struct{}

func (rowsAuth) Authenticate(context.Context, opapi.Caller) (opapi.Principal, error) {
	return opapi.Principal{Kind: opapi.Operator}, nil
}

type rowsRouter struct{}

func (rowsRouter) Route(ctx context.Context, _ opapi.Principal, _ opapi.Spec) (context.Context, error) {
	return ctx, nil
}

type rowsAudit struct{}

func (rowsAudit) Begin(context.Context, opapi.AuditRecord) (opapi.AuditSpan, error) {
	return rowsSpan{}, nil
}

type rowsSpan struct{}

func (rowsSpan) End(context.Context, error) error { return nil }

// okrFamily gathers every operation the objective family declares: the two
// reads and the five writes.
func okrFamily(t *testing.T, reader *rowsReader, library *rowsLibrary) []app.Operation {
	t.Helper()
	ops, err := Operations(
		func(context.Context) *Service { return New(reader, library) },
		func(context.Context) *Lifecycle { return NewLifecycle(library, New(reader, library)) },
	)
	if err != nil {
		t.Fatal(err)
	}
	return ops
}

// doorOf returns the schema the door declares for one operation.
func doorOf(t *testing.T, ops []app.Operation, name string) json.RawMessage {
	t.Helper()
	for _, op := range ops {
		if op.Spec().Name == name {
			return op.Spec().InputSchema
		}
	}
	t.Fatalf("the family declares no %s operation", name)
	return nil
}

// sameSchema reports whether two schemas say the same thing, whatever order
// their keys are written in.
func sameSchema(a, b json.RawMessage) bool {
	var x, y any
	if json.Unmarshal(a, &x) != nil || json.Unmarshal(b, &y) != nil {
		return false
	}
	return reflect.DeepEqual(x, y)
}

// TestTheOKRRowsCarryTheFamiliesOwnRules says the objective family reads its
// arguments from the contract's own rows: the schema the door declares for an
// operation IS the schema derived from that row — the family keeps no schema
// of its own — a mistyped argument is refused at the door, and the family's
// own rules stay in the family.
func TestTheOKRRowsCarryTheFamiliesOwnRules(t *testing.T) {
	reader := &rowsReader{rows: []okrapi.Objective{{ID: "owned", Title: "title", Status: okrapi.StatusActive}}}
	library := &rowsLibrary{objective: okrapi.Objective{ID: "owned", Title: "title", Status: okrapi.StatusActive}}
	ops := okrFamily(t, reader, library)
	if len(ops) != 7 {
		t.Fatalf("the family declares %d operations, want 7", len(ops))
	}
	rows := map[string]any{}
	for _, binding := range opapi.RequestRows {
		rows[binding.Operation] = binding.Row
	}
	rowTypes := map[string]bool{}
	for _, op := range ops {
		spec := op.Spec()
		row, ok := rows[spec.Name]
		if !ok {
			t.Fatalf("the contract names no request row for %s", spec.Name)
		}
		derived, err := schema.FromType(reflect.TypeOf(row), true)
		if err != nil {
			t.Fatal(spec.Name, err)
		}
		if !sameSchema(spec.InputSchema, derived) {
			t.Fatalf("%s declares a schema of its own:\n declared: %s\n derived:  %s", spec.Name, spec.InputSchema, derived)
		}
		rowTypes[reflect.TypeOf(row).String()] = true
	}
	// Six rows serve the family's seven operations: the link and the unlink
	// share the one row they both take.
	if len(rowTypes) != 6 {
		t.Fatalf("the family's seven operations read %d rows, want 6", len(rowTypes))
	}
	if !sameSchema(doorOf(t, ops, opapi.OKRLink), doorOf(t, ops, opapi.OKRUnlink)) {
		t.Fatal("the link and the unlink must share their row")
	}
	// The door refuses the family's mistyped arguments: the strictness lives
	// in the rows, not in a second reading of the body beside them.
	for _, w := range []struct {
		name string
		raw  string
	}{
		{opapi.OKRList, `{"status":3}`},
		{opapi.OKRList, `{"status":null}`},
		{opapi.OKRList, `{"tenant":3}`},
		{opapi.OKRList, `{"include_archived":7}`},
		{opapi.OKRList, `{"limit":"5"}`},
		{opapi.OKRList, `{"limit":null}`},
		{opapi.OKRShow, `{"id":3}`},
		{opapi.OKRShow, `{"id":null}`},
		{opapi.OKRCreate, `{"title":3}`},
		{opapi.OKRCreate, `{"description":3}`},
		{opapi.OKRCreate, `{"owner":3}`},
		{opapi.OKRCreate, `{"tenant":3}`},
		{opapi.OKRCreate, `{"correlation_id":3}`},
		{opapi.OKRKeyResult, `{"id":3}`},
		{opapi.OKRKeyResult, `{"title":3}`},
		{opapi.OKRKeyResult, `{"target":"3"}`},
		{opapi.OKRLink, `{"key_result":3}`},
		{opapi.OKRUnlink, `{"task":3}`},
		{opapi.OKRArchive, `{"id":3}`},
	} {
		if err := schema.ValidateJSON(doorOf(t, ops, w.name), json.RawMessage(w.raw)); err == nil {
			t.Fatalf("%s admitted %s", w.name, w.raw)
		}
	}
	// The family's own rules stay in the family: the page is two hundred rows
	// unless a number was asked for, and two hundred again when that number is
	// below one; the text is trimmed; the title and the id are required; the
	// correlation is the caller's own, or the one the context carries.
	dispatcher, err := app.NewDispatcher(ops, app.Dependencies{Auth: rowsAuth{}, Router: rowsRouter{}, Audit: rowsAudit{}})
	if err != nil {
		t.Fatal(err)
	}
	call := func(ctx context.Context, name, raw string) (any, error) {
		return dispatcher.Dispatch(ctx, opapi.Caller{}, name, json.RawMessage(raw), nil)
	}
	for raw, want := range map[string]int{`{}`: 200, `{"limit":5}`: 5, `{"limit":0}`: 200, `{"limit":-4}`: 200, `{"limit":7.9}`: 7} {
		if _, err := call(context.Background(), opapi.OKRList, raw); err != nil {
			t.Fatal(raw, err)
		}
		if reader.filter.Limit != want {
			t.Fatalf("%s asked for %d rows, want %d", raw, reader.filter.Limit, want)
		}
	}
	if _, err := call(context.Background(), opapi.OKRList, `{"status":"  active  ","tenant":" team "}`); err != nil {
		t.Fatal(err)
	}
	if reader.filter.Status != okrapi.StatusActive || reader.filter.Tenant != "team" {
		t.Fatalf("the family's text is trimmed: %+v", reader.filter)
	}
	for _, w := range []struct {
		name string
		raw  string
		want string
	}{
		{opapi.OKRCreate, `{}`, "okr_create requires title"},
		{opapi.OKRCreate, `{"title":"   "}`, "okr_create requires title"},
		{opapi.OKRKeyResult, `{"id":"owned"}`, "okr_keyresult requires id and title"},
		{opapi.OKRKeyResult, `{"title":"criterion"}`, "okr_keyresult requires id and title"},
		{opapi.OKRShow, `{}`, "okr_show requires id"},
	} {
		if _, err := call(context.Background(), w.name, w.raw); err == nil || err.Error() != w.want {
			t.Fatalf("%s %s answered %v, want %q", w.name, w.raw, err, w.want)
		}
	}
	// The correlation is the caller's own, or the one the context carries.
	if _, err := call(context.Background(), opapi.OKRCreate, `{"title":"objective"}`); err != nil {
		t.Fatal(err)
	}
	if library.corr != "" {
		t.Fatalf("the correlation fell back to %q, want none", library.corr)
	}
	if _, err := call(opapi.WithCorrelation(context.Background(), "from-context"), opapi.OKRCreate, `{"title":"objective"}`); err != nil {
		t.Fatal(err)
	}
	if library.corr != "from-context" {
		t.Fatalf("the correlation fell back to %q, want from-context", library.corr)
	}
	if _, err := call(opapi.WithCorrelation(context.Background(), "from-context"), opapi.OKRCreate, `{"title":"objective","correlation_id":"own"}`); err != nil {
		t.Fatal(err)
	}
	if library.corr != "own" {
		t.Fatalf("the caller's own correlation was %q, want own", library.corr)
	}
	// The key result's target is a number, and the objective's id and title
	// are the ones the caller asked for.
	if _, err := call(context.Background(), opapi.OKRKeyResult, `{"id":" owned ","title":" criterion ","target":3}`); err != nil {
		t.Fatal(err)
	}
	if library.method != "keyresult" || !reflect.DeepEqual(library.args, []any{"owned", "criterion", 3}) {
		t.Fatalf("the key result was %s %v", library.method, library.args)
	}
	// An objective the library does not know is named in the refusal.
	library.cause = okrapi.ErrNotFound
	if _, err := call(context.Background(), opapi.OKRArchive, `{"id":"missing"}`); err == nil || err.Error() != "unknown objective: missing" {
		t.Fatalf("the archive answered %v, want the unknown objective", err)
	}
}
