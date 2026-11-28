// SPDX-License-Identifier: MIT

package tenants

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// tenantFamily gathers every operation the tenant family declares: the four
// registry changes and the two reads.
func tenantFamily(t *testing.T) []app.Operation {
	t.Helper()
	operations, err := Operations(func(context.Context) *Service { return nil })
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

// TestTheTenantRowsCarryTheFamiliesOwnRules says the tenant family reads its
// arguments from the contract's own rows: the schema the door declares for an
// operation IS the schema derived from that row — the family keeps no schema
// of its own — a mistyped argument is refused at the door, and the family's
// own rules stay in the family.
func TestTheTenantRowsCarryTheFamiliesOwnRules(t *testing.T) {
	operations := tenantFamily(t)
	if len(operations) != 6 {
		t.Fatalf("the family declares %d operations, want 6", len(operations))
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
	// Two rows serve the family's six operations: the four registry changes
	// act on the same tenant, and the two reads ask for nothing at all.
	if len(rowTypes) != 2 {
		t.Fatalf("the family's six operations read %d rows, want 2", len(rowTypes))
	}
	for _, name := range []string{opapi.TenantCreate, opapi.TenantRelease, opapi.TenantRemove, opapi.TenantToken} {
		if !sameSchema(doorOf(t, operations, name), doorOf(t, operations, opapi.TenantCreate)) {
			t.Fatalf("%s must share the tenant row", name)
		}
	}
	if !sameSchema(doorOf(t, operations, opapi.TenantList), doorOf(t, operations, opapi.TenantStats)) {
		t.Fatal("the two reads must share their row")
	}
	// The door refuses the family's mistyped arguments: the strictness lives
	// in the rows, not in a second reading of the body beside them.
	for _, w := range []struct {
		name string
		raw  string
	}{
		{opapi.TenantCreate, `{"id":3}`},
		{opapi.TenantCreate, `{"id":null}`},
		{opapi.TenantCreate, `{"id":["acme"]}`},
		{opapi.TenantRelease, `{"id":3}`},
		{opapi.TenantRemove, `{"id":null}`},
		{opapi.TenantToken, `{"id":3}`},
	} {
		if err := schema.ValidateJSON(doorOf(t, operations, w.name), json.RawMessage(w.raw)); err == nil {
			t.Fatalf("%s admitted %s", w.name, w.raw)
		}
	}
	// The family's own rules stay in the family: a blank id is required, and
	// the id passes untrimmed — a tenant's name is the name it was given.
	if _, err := requiredID("   "); err == nil || err.Error() != "args.id required" {
		t.Fatalf("a blank id was %v, want the family's own refusal", err)
	}
	if _, err := requiredID(""); err == nil || err.Error() != "args.id required" {
		t.Fatalf("a missing id was %v, want the family's own refusal", err)
	}
	if id, err := requiredID(" acme "); err != nil || id != " acme " {
		t.Fatalf("the id passed as %q, want it untrimmed", id)
	}
	// The disabled check comes before the arguments: a daemon with no tenant
	// registry says so, whatever the body asked for.
	service := New(nil, nil, time.Now)
	if _, err := service.Create(context.Background(), opapi.TenantIDRequest{}); !errors.Is(err, ErrDisabled) {
		t.Fatalf("the disabled check came after the arguments: %v", err)
	}
}
