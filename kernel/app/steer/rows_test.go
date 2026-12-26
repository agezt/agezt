// SPDX-License-Identifier: MIT

package steer

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// steerFamily gathers every operation the steering family declares: the
// targeted cancel, the three run controls, the steer and the intervention.
func steerFamily(t *testing.T) []app.Operation {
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

// TestTheSteerRowsCarryTheFamiliesOwnRules says the steering family reads its
// arguments from the contract's own rows: the schema the door declares for an
// operation IS the schema derived from that row — the family keeps no schema
// of its own — a mistyped argument is refused at the door, and the family's own
// rules stay in the family.
func TestTheSteerRowsCarryTheFamiliesOwnRules(t *testing.T) {
	operations := steerFamily(t)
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
	// Four rows serve the family's six operations: the three run controls act
	// on the same run, and the other three ask for their own shape.
	if len(rowTypes) != 4 {
		t.Fatalf("the family's six operations read %d rows, want 4", len(rowTypes))
	}
	for _, name := range []string{opapi.RunPause, opapi.RunResume, opapi.RunStep} {
		if !sameSchema(doorOf(t, operations, name), doorOf(t, operations, opapi.RunPause)) {
			t.Fatalf("%s must share the run row", name)
		}
	}
	// The cancel carries the routing tenant too: it is a different request
	// from the three controls, even though it acts on the same run.
	if sameSchema(doorOf(t, operations, opapi.CancelRun), doorOf(t, operations, opapi.RunPause)) {
		t.Fatal("the cancel must not share the controls' row")
	}
	// The door refuses the family's mistyped arguments: the strictness lives in
	// the rows, not in a second reading of the body beside them.
	for _, w := range []struct {
		name string
		raw  string
	}{
		{opapi.CancelRun, `{"correlation":3}`},
		{opapi.CancelRun, `{"correlation":null}`},
		{opapi.CancelRun, `{"correlation":"r","tenant":3}`},
		{opapi.CancelRun, `{"correlation":"r","tenant":null}`},
		{opapi.CancelRun, `{"correlation":"r","tenant":["a"]}`},
		{opapi.RunPause, `{"correlation":3}`},
		{opapi.RunResume, `{"correlation":null}`},
		{opapi.RunStep, `{"correlation":["r"]}`},
		{opapi.RunSteer, `{"correlation":"r","directive":5}`},
		{opapi.RunSteer, `{"correlation":"r","directive":"d","mode":3}`},
		{opapi.RunIntervene, `{"correlation":"r","primitive":1}`},
		{opapi.RunIntervene, `{"correlation":"r","scope":3}`},
		{opapi.RunIntervene, `{"correlation":"r","idempotency_key":4}`},
		{opapi.RunIntervene, `{"correlation":"r","lease_ms":"5"}`},
		{opapi.RunIntervene, `{"correlation":"r","lease_ms":null}`},
	} {
		if err := schema.ValidateJSON(doorOf(t, operations, w.name), json.RawMessage(w.raw)); err == nil {
			t.Fatalf("%s admitted %s", w.name, w.raw)
		}
	}
	// The door admits the bodies the family can answer.
	for _, w := range []struct {
		name string
		raw  string
	}{
		{opapi.CancelRun, `{"correlation":"r","tenant":"acme"}`},
		{opapi.RunPause, `{"correlation":"r"}`},
		{opapi.RunSteer, `{"correlation":"r","directive":"d","mode":"note"}`},
		{opapi.RunIntervene, `{"correlation":"r","primitive":"pause","lease_ms":1500}`},
	} {
		if err := schema.ValidateJSON(doorOf(t, operations, w.name), json.RawMessage(w.raw)); err != nil {
			t.Fatalf("%s refused %s: %v", w.name, w.raw, err)
		}
	}
	// The family's own rules stay in the family: a blank correlation is
	// required, and it passes through untrimmed — the run is named as it was
	// given.
	runs := &fakeRuns{known: map[string]bool{" r1 ": true, "r": true}}
	service := New(runs)
	if _, err := service.Pause(context.Background(), opapi.SteerControlRequest{}); err == nil || err.Error() != "args.correlation required" {
		t.Fatalf("a blank correlation was %v, want the family's own refusal", err)
	}
	out, err := service.Pause(context.Background(), opapi.SteerControlRequest{Correlation: " r1 "})
	if err != nil || out.Correlation != " r1 " || !out.OK {
		t.Fatalf("the correlation passed as %q, want it untrimmed", out.Correlation)
	}
	// The steer's mode is its own spelling: "note" is the soft BTW, and
	// anything else is a forceful steer.
	steered, err := service.Steer(context.Background(), opapi.SteerRequest{Correlation: "r", Directive: "go", Mode: "note"})
	if err != nil || steered.Mode != "note" || !steered.Accepted {
		t.Fatalf("the note mode was %+v %v", steered, err)
	}
	steered, err = service.Steer(context.Background(), opapi.SteerRequest{Correlation: "r", Directive: "go", Mode: " note"})
	if err != nil || steered.Mode != "steer" {
		t.Fatalf("the mode is not trimmed: %+v %v", steered, err)
	}
	// The lease is the family's own rule: only a positive number of
	// milliseconds is a lease.
	service.Intervene(context.Background(), decode[opapi.SteerInterveneRequest](t, `{"correlation":"r"}`))
	if runs.got.Lease != 0 {
		t.Fatalf("a lease that was not asked for is %v", runs.got.Lease)
	}
	service.Intervene(context.Background(), decode[opapi.SteerInterveneRequest](t, `{"correlation":"r","lease_ms":1500}`))
	if runs.got.Lease != 1500*time.Millisecond {
		t.Fatalf("the lease is %v, want 1.5s", runs.got.Lease)
	}
	service.Intervene(context.Background(), decode[opapi.SteerInterveneRequest](t, `{"correlation":"r","lease_ms":-5}`))
	if runs.got.Lease != 0 {
		t.Fatalf("a lease that is not positive is %v", runs.got.Lease)
	}
	service.Intervene(context.Background(), decode[opapi.SteerInterveneRequest](t, `{"correlation":"r","lease_ms":1e300}`))
	if runs.got.Lease <= 0 {
		t.Fatalf("a very long lease wrapped around to %v", runs.got.Lease)
	}
}
