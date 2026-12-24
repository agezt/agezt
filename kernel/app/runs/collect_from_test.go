// SPDX-License-Identifier: MIT

package runs

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
	"github.com/agezt/agezt/kernel/ulid"
)

type listed []*event.Event

func (l listed) Range(fn func(*event.Event) error) error {
	for _, e := range l {
		if err := fn(e); err != nil {
			return err
		}
	}
	return nil
}

// CollectFrom skips kinds; skipping one that Collect uses would change the runs
// without an error. Each prefix is compared, because the phase shows only the
// latest event.
func TestCollectFromSkipsOnlyWhatCollectIgnores(t *testing.T) {
	payload, _ := json.Marshal(map[string]any{
		"intent": "i", "agent": "a", "iters": 2, "answer": "done", "reason": "r", "tool": "shell",
		"model": "m", "cost_microcents": 5, "child_correlation": "kid", "parent": "c",
	})
	kinds := []event.Kind{
		event.KindScheduleFired, event.KindTaskReceived, event.KindLLMRequest, event.KindRoutingDecision, event.KindBudgetConsumed,
		event.KindToolInvoked, event.KindPolicyDecision, event.KindToolResult, event.KindSubAgentSpawned, event.KindTaskContinued,
		event.KindLLMResponse, event.KindTaskFailed, event.KindTaskAbandoned, event.KindTaskCompleted,
	}
	var evs listed
	for i, k := range kinds {
		evs = append(evs, &event.Event{Seq: int64(i), TSUnixMS: int64(i), Kind: k, CorrelationID: "c", Payload: payload})
		want, err := Collect(evs.Range)
		if err != nil {
			t.Fatal(err)
		}
		if got, err := CollectFrom(evs); err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("after %s: got %+v, want %+v (%v)", k, got, want, err)
		}
	}
}

// The rows kept with a journal follow it, and a caller may change what it got.
func TestCollectFromFollowsTheJournal(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	for i := range 30 {
		kind := []event.Kind{event.KindTaskReceived, event.KindBudgetConsumed, event.KindToolInvoked, event.KindTaskCompleted}[i/3%4]
		if _, err := j.Append(event.Spec{Subject: "s", Actor: "a", Kind: kind, CorrelationID: []string{"x", "y", "z"}[i%3], Payload: map[string]any{"cost_microcents": 1, "tool": "t"}}); err != nil {
			t.Fatal(err)
		}
		got, err := CollectFrom(j)
		if err != nil {
			t.Fatal(err)
		}
		if want, _ := Collect(j.Range); !reflect.DeepEqual(got, want) {
			t.Fatalf("after %d events: %+v, want %+v", i+1, got, want)
		}
		clear(got)
	}
}

// One run's row must be the row it has among all runs, its parent included.
func TestCollectOneIsTheSameRow(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	lead, kid := "run-"+ulid.New(), "sub-"+ulid.New()
	for _, e := range []struct {
		kind event.Kind
		corr string
		p    map[string]any
	}{
		{event.KindTaskReceived, lead, map[string]any{"intent": "lead"}},
		{event.KindSubAgentSpawned, lead, map[string]any{"child_correlation": kid, "parent": lead}},
		{event.KindTaskReceived, kid, map[string]any{"intent": "kid", "agent": "a"}},
		{event.KindBudgetConsumed, kid, map[string]any{"cost_microcents": 5, "model": "first"}},
		{event.KindBudgetConsumed, lead, map[string]any{"cost_microcents": 9, "model": "x"}},
		{event.KindBudgetConsumed, kid, map[string]any{"cost_microcents": 7, "model": "second"}},
		{event.KindTaskCompleted, kid, map[string]any{"answer": "done", "iters": 2}},
	} {
		if _, err := j.Append(event.Spec{Subject: "s", Actor: "a", Kind: e.kind, CorrelationID: e.corr, Payload: e.p}); err != nil {
			t.Fatal(err)
		}
	}
	all, err := Collect(j.Range)
	if err != nil {
		t.Fatal(err)
	}
	for _, corr := range []string{lead, kid} {
		got, ok, err := CollectOne(j, corr)
		if err != nil || !ok || !reflect.DeepEqual(got, all[corr]) {
			t.Errorf("%s: got %+v, want %+v (%v)", corr, got, all[corr], err)
		}
	}
	if all[kid].ParentCorrelation != lead || all[kid].SpentMicrocents == 0 {
		t.Fatalf("the rows prove nothing: %+v", all[kid])
	}
	if _, ok, _ := CollectOne(j, "run-"+ulid.New()); ok {
		t.Error("a run that never was has a row")
	}
}
