// SPDX-License-Identifier: MIT

package memory

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// memoryFamily gathers every operation the memory family declares: the
// records, their hygiene, the log and the distillation.
func memoryFamily(t *testing.T) []app.Operation {
	t.Helper()
	operations, err := Operations(
		func(context.Context) *Service { return nil },
		func(context.Context) *Distillation { return nil },
		func(context.Context) *LogService { return nil },
	)
	if err != nil {
		t.Fatal(err)
	}
	return operations
}

// doorOf returns the schema the door declares for one operation.
func doorOf(t *testing.T, operations []app.Operation, name string) json.RawMessage {
	t.Helper()
	for _, operation := range operations {
		if operation.Spec().Name == name {
			return operation.Spec().InputSchema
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

// decode reads a request row the way the door reads it: the row is the body.
func decode[T any](t *testing.T, raw string) T {
	t.Helper()
	var row T
	if err := json.Unmarshal([]byte(raw), &row); err != nil {
		t.Fatalf("read the request row %s: %v", raw, err)
	}
	return row
}

// TestTheMemoryRowsCarryTheFamiliesOwnRules says the memory family reads its
// arguments from the contract's own rows: the schema the door declares for an
// operation IS the schema derived from that row — the family keeps no schema
// of its own — a mistyped argument is refused at the door, and the family's
// own rules stay in the family.
func TestTheMemoryRowsCarryTheFamiliesOwnRules(t *testing.T) {
	operations := memoryFamily(t)
	if len(operations) != 16 {
		t.Fatalf("the family declares %d operations, want 16", len(operations))
	}
	rows := map[string]any{}
	for _, binding := range opapi.RequestRows {
		rows[binding.Operation] = binding.Row
	}
	rowTypes := map[string]bool{}
	for _, operation := range operations {
		spec := operation.Spec()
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
	// Twelve rows serve the family's sixteen operations: the get, the forget
	// and the promote share the record they act on; the tidy and the clean
	// share the hygiene they are; and the consolidate and the profile rebuild
	// ask for nothing at all.
	if len(rowTypes) != 12 {
		t.Fatalf("the family's sixteen operations read %d rows, want 12", len(rowTypes))
	}
	if !sameSchema(doorOf(t, operations, opapi.MemoryGet), doorOf(t, operations, opapi.MemoryForget)) ||
		!sameSchema(doorOf(t, operations, opapi.MemoryForget), doorOf(t, operations, opapi.MemoryPromote)) {
		t.Fatal("the record operations must share their row")
	}
	if !sameSchema(doorOf(t, operations, opapi.MemoryTidy), doorOf(t, operations, opapi.MemoryClean)) {
		t.Fatal("the hygiene operations must share their row")
	}
	if !sameSchema(doorOf(t, operations, opapi.MemoryConsolidate), doorOf(t, operations, opapi.ProfileRebuild)) {
		t.Fatal("the distillation operations must share their row")
	}
	// The door refuses the family's mistyped arguments: the strictness lives
	// in the rows, not in a second reading of the body beside them.
	for _, w := range []struct {
		name string
		raw  string
	}{
		{opapi.MemoryGet, `{"id":1}`},
		{opapi.MemoryGet, `{"id":null}`},
		{opapi.MemoryForget, `{"id":1}`},
		{opapi.MemoryPromote, `{"id":1}`},
		{opapi.MemoryList, `{"limit":"5"}`},
		{opapi.MemoryList, `{"cursor":1}`},
		{opapi.MemorySearch, `{"query":1}`},
		{opapi.MemorySearch, `{"query":"fixture","limit":"5"}`},
		{opapi.MemoryFindRelated, `{"id":1}`},
		{opapi.MemoryFindRelated, `{"id":"fixture","limit":"5"}`},
		{opapi.MemoryAdd, `{"content":true}`},
		{opapi.MemoryAdd, `{"content":"fixture","tags":null}`},
		{opapi.MemoryAdd, `{"content":"fixture","tags":{"scope":1}}`},
		{opapi.MemoryAdd, `{"content":"fixture","confidence":"1"}`},
		{opapi.MemoryAdd, `{"content":"fixture","half_life_ms":"1"}`},
		{opapi.MemorySupersede, `{"old_id":1,"content":"fixture"}`},
		{opapi.MemorySupersede, `{"old_id":"fixture","content":true}`},
		{opapi.MemoryBulkForget, `{"ids":null}`},
		{opapi.MemoryBulkForget, `{"ids":[true]}`},
		{opapi.MemoryPrune, `{"older_than_days":true}`},
		{opapi.MemoryPrune, `{"dry_run":1}`},
		{opapi.MemoryPrune, `{"dry_run":null}`},
		{opapi.MemoryTidy, `{"dry_run":1}`},
		{opapi.MemoryTidy, `{"dry_run":null}`},
		{opapi.MemoryClean, `{"dry_run":1}`},
		{opapi.MemoryLog, `{"limit":"5"}`},
		{opapi.MemoryLog, `{"since_ms":"x"}`},
		{opapi.MemoryLog, `{"cursor":1}`},
		{opapi.MemoryLog, `{"op":1}`},
	} {
		if err := schema.ValidateJSON(doorOf(t, operations, w.name), json.RawMessage(w.raw)); err == nil {
			t.Fatalf("%s admitted %s", w.name, w.raw)
		}
	}
	// The family's own rules stay in the family: the dry-run flag is off only
	// when it says "false" or "0"; an age is a number of days, and a string
	// that is not digits is no age at all; the pages are twenty, ten and a
	// hundred rows unless a number was asked for, and each page has its own
	// ceiling.
	// A flag that was not sent at all is the zero value — the door refuses a
	// null one before it ever reaches the family.
	if !dryRun(opapi.BoolFlag{}) {
		t.Fatal("a dry-run flag that was not sent means only report")
	}
	for raw, want := range map[string]bool{`true`: true, `false`: false, `"false"`: false, `"0"`: false, `"False"`: true, `"anything"`: true} {
		if got := dryRun(decode[opapi.BoolFlag](t, raw)); got != want {
			t.Fatalf("the dry-run flag %s read as %v, want %v", raw, got, want)
		}
	}
	for raw, want := range map[string]int{`7`: 7, `7.9`: 7, `"7"`: 7, `"bad"`: 0, `"-1"`: 0, `0`: 0} {
		if got := days(decode[opapi.NumberFlag](t, raw)); got != want {
			t.Fatalf("the age %s read as %d, want %d", raw, got, want)
		}
	}
	for raw, want := range map[string]int{`{}`: 20, `{"limit":5}`: 5, `{"limit":0}`: 1, `{"limit":-4}`: 1, `{"limit":5000}`: 1000} {
		if got := logPage(decode[opapi.MemoryLogRequest](t, raw)).Limit; got != want {
			t.Fatalf("the log page %s asked for %d rows, want %d", raw, got, want)
		}
	}
	if logPage(decode[opapi.MemoryLogRequest](t, `{"since_ms":1000}`)).CutoffMS <= 0 {
		t.Fatal("the log window is the daemon clock minus the asked-for span")
	}
	if got := searchLimit(decode[opapi.Limit](t, `5`)); got != 5 {
		t.Fatalf("the search page asked for %d rows, want 5", got)
	}
	if got := searchLimit(decode[opapi.Limit](t, `500`)); got != 100 {
		t.Fatalf("the search page asked for %d rows, want 100", got)
	}
}
