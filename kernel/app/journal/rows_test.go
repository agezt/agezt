// SPDX-License-Identifier: MIT

package journal

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// journalFamily gathers every operation the journal family declares: the seven
// reads of the journal itself and the one trace.
func journalFamily(t *testing.T) []app.Operation {
	t.Helper()
	operations, err := Operations(func(context.Context) *Service { return nil })
	if err != nil {
		t.Fatal(err)
	}
	traces, err := TraceOperations(func(context.Context) *Trace { return nil })
	if err != nil {
		t.Fatal(err)
	}
	return append(operations, traces...)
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

// TestTheJournalRowsCarryTheFamiliesOwnRules says the journal family reads its
// arguments from the contract's own rows: the schema the door declares for an
// operation IS the schema derived from that row — the family keeps no schema
// of its own — a mistyped argument is refused at the door, and the family's own
// rules stay in the family.
func TestTheJournalRowsCarryTheFamiliesOwnRules(t *testing.T) {
	operations := journalFamily(t)
	if len(operations) != 9 {
		t.Fatalf("the family declares %d operations, want 9", len(operations))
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
	// Seven rows serve the family's nine operations: the head, the alerts
	// and the statistics ask for nothing at all, and the six reads that do ask each
	// ask for their own shape.
	if len(rowTypes) != 7 {
		t.Fatalf("the family's nine operations read %d rows, want 7", len(rowTypes))
	}
	if !sameSchema(doorOf(t, operations, opapi.JournalHead), doorOf(t, operations, opapi.JournalStats)) {
		t.Fatal("the two plain reads must share their row")
	}
	// The cache statistics ask for their window ALONE: the changelog's window
	// row carries a page size too, and a caller that sent one here would be
	// told it was the wrong shape — a question the statistics cannot answer.
	if sameSchema(doorOf(t, operations, opapi.CacheStats), doorOf(t, operations, opapi.Changelog)) {
		t.Fatal("the cache statistics must not share the changelog's row")
	}
	// The door refuses the family's mistyped arguments: the strictness lives in
	// the rows, not in a second reading of the body beside them.
	for _, w := range []struct {
		name string
		raw  string
	}{
		{opapi.JournalTail, `{"n":"7"}`},
		{opapi.JournalTail, `{"n":null}`},
		{opapi.JournalGrep, `{"pattern":1}`},
		{opapi.JournalGrep, `{"kind":null,"subject":3}`},
		{opapi.JournalGrep, `{"subject":[]}`},
		{opapi.JournalGrep, `{"actor":true,"correlation_id":4}`},
		{opapi.JournalGrep, `{"correlation_id":{},"limit":"x"}`},
		{opapi.JournalExport, `{"since_ms":"3000"}`},
		{opapi.JournalExport, `{"correlation":3}`},
		{opapi.Changelog, `{"limit":"1"}`},
		{opapi.Changelog, `{"since_ms":"1000"}`},
		{opapi.CacheStats, `{"since_ms":"9"}`},
		{opapi.Why, `{"event_id":3}`},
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
		{opapi.JournalTail, `{"n":5}`},
		{opapi.JournalGrep, `{"pattern":"x","limit":2}`},
		{opapi.JournalExport, `{"since_ms":3000,"correlation":"c1"}`},
		{opapi.Changelog, `{"limit":2,"since_ms":1000}`},
		{opapi.CacheStats, `{"since_ms":1000}`},
		{opapi.Why, `{"event_id":"e1"}`},
		{opapi.JournalHead, `{}`},
		{opapi.JournalStats, `{}`},
	} {
		if err := schema.ValidateJSON(doorOf(t, operations, w.name), json.RawMessage(w.raw)); err != nil {
			t.Fatalf("%s refused %s: %v", w.name, w.raw, err)
		}
	}
	// The family's own rules stay in the family: the tail reads twenty events
	// when none was asked for, the grep a hundred matches, the changelog
	// twenty entries — the row says a count may be left out, and the family
	// says what it means then.
	if got := tailCount(t, opapi.JournalTailRequest{}); got != 20 {
		t.Fatalf("the tail's default count is %d, want 20", got)
	}
	if got := tailCount(t, decode[opapi.JournalTailRequest](t, `{"n":5}`)); got != 5 {
		t.Fatalf("the tail read %d events, want the 5 the row asked for", got)
	}
	events := make([]*event.Event, 0, 150)
	for i := range 150 {
		events = append(events, &event.Event{Seq: int64(i), TSUnixMS: int64(i) * 100, Kind: event.KindPolicyChanged})
	}
	journal := &fakeJournal{seq: 149, events: events}
	if out, _ := New(journal, nil, nil).Grep(context.Background(), opapi.JournalGrepRequest{}); out.Count != 100 {
		t.Fatalf("the grep's default count is %d, want 100", out.Count)
	}
	clock := func() time.Time { return time.UnixMilli(10_000) }
	if out, _ := New(journal, nil, clock).Changelog(context.Background(), opapi.JournalChangelogRequest{}); out.Count != 20 {
		t.Fatalf("the changelog's default page is %d, want 20", out.Count)
	}
	// The window the row carries is the family's own rule: the changelog folds
	// the events stamped at or after now-since.
	windowed, _ := New(journal, nil, clock).Changelog(context.Background(), decode[opapi.JournalChangelogRequest](t, `{"since_ms":6000,"limit":200}`))
	if windowed.Count != 110 {
		t.Fatalf("the changelog folded %d entries, want the 110 inside the window", windowed.Count)
	}
	cost := func(string, int, int) int64 { return 0 }
	stats, _ := New(journal, nil, clock).WithCost(cost).CacheStats(context.Background(), decode[opapi.JournalCacheStatsRequest](t, `{"since_ms":4000}`))
	if stats.WindowMS != 4000 {
		t.Fatalf("the cache statistics echoed a window of %d, want 4000", stats.WindowMS)
	}
	// A blank event id is the family's own refusal.
	if _, err := NewTrace(&fakeTracer{}).Why(context.Background(), opapi.JournalWhyRequest{}); err == nil || err.Error() != "args.event_id required" {
		t.Fatalf("a blank event id was %v, want the family's own refusal", err)
	}
}

// tailCount reports how many events the tail asked the journal for.
func tailCount(t *testing.T, in opapi.JournalTailRequest) int {
	t.Helper()
	journal := &fakeJournal{}
	if _, err := New(journal, nil, nil).Tail(context.Background(), in); err != nil {
		t.Fatal(err)
	}
	if len(journal.asked) != 1 {
		t.Fatalf("the tail asked %d times, want once", len(journal.asked))
	}
	return journal.asked[0]
}
