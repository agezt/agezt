// SPDX-License-Identifier: MIT

package runstool

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/journalapi"
	"github.com/agezt/agezt/kernel/event"
)

type fakeJournal struct{ evs []journalapi.Record }

func (f *fakeJournal) Tail(n int) ([]journalapi.Record, error) { return f.evs, nil }

func ev(kind event.Kind, corr string, ts int64, payload any) journalapi.Record {
	b, _ := json.Marshal(payload)
	return journalapi.Record{Kind: kind, CorrelationID: corr, TSUnixMS: ts, Payload: b}
}

// sample journal: lead-1 completed ($0.002), lead-2 failed, lead-3 running,
// plus a sub-agent (child of lead-1) that must be folded OUT.
func sampleJournal() *fakeJournal {
	return &fakeJournal{evs: []journalapi.Record{
		ev(event.KindTaskReceived, "lead-1", 100, map[string]any{"intent": "research the Go website"}),
		ev(event.KindSubAgentSpawned, "lead-1", 101, map[string]any{"child_correlation": "sub-1"}),
		ev(event.KindTaskReceived, "sub-1", 102, map[string]any{"intent": "confirm the URL"}),
		ev(event.KindBudgetConsumed, "lead-1", 103, map[string]any{"cost_microcents": 2_000_000}),
		ev(event.KindTaskCompleted, "sub-1", 104, nil),
		ev(event.KindTaskCompleted, "lead-1", 105, nil),
		ev(event.KindTaskReceived, "lead-2", 200, map[string]any{"intent": "deploy the service"}),
		ev(event.KindTaskFailed, "lead-2", 201, map[string]any{"reason": "max_iters"}),
		ev(event.KindTaskReceived, "lead-3", 300, map[string]any{"intent": "ongoing analysis"}),
	}}
}

func newTool() *Tool {
	t := New()
	t.hist = sampleJournal()
	return t
}

func invoke(t *testing.T, tool *Tool, in map[string]any) (map[string]any, bool) {
	t.Helper()
	raw, _ := json.Marshal(in)
	res, err := tool.Invoke(context.Background(), raw)
	if err != nil {
		t.Fatalf("Invoke error: %v", err)
	}
	var out map[string]any
	_ = json.Unmarshal([]byte(res.Output), &out)
	return out, res.IsError
}

func TestDefinitionValid(t *testing.T) {
	d := New().Definition()
	if d.Name != "runs" || !json.Valid(d.InputSchema) {
		t.Fatalf("bad definition: %+v", d)
	}
}

func TestRecent_ExcludesSubAgents_NewestFirst(t *testing.T) {
	out, isErr := invoke(t, newTool(), map[string]any{"op": "recent"})
	if isErr {
		t.Fatalf("unexpected error: %v", out)
	}
	runs := out["runs"].([]any)
	if len(runs) != 3 {
		t.Fatalf("want 3 top-level runs (sub-agent folded out), got %d", len(runs))
	}
	// Newest first → lead-3 (ts 300), lead-2 (201), lead-1 (105).
	first := runs[0].(map[string]any)
	if first["id"] != "lead-3" {
		t.Errorf("newest run id = %v, want lead-3", first["id"])
	}
	// No sub-agent in the results.
	for _, r := range runs {
		if r.(map[string]any)["id"] == "sub-1" {
			t.Error("sub-agent run must be folded out")
		}
	}
}

func TestRecent_FoldsIntentStatusSpend(t *testing.T) {
	out, _ := invoke(t, newTool(), map[string]any{"op": "recent"})
	runs := out["runs"].([]any)
	byID := map[string]map[string]any{}
	for _, r := range runs {
		m := r.(map[string]any)
		byID[m["id"].(string)] = m
	}
	if byID["lead-1"]["status"] != "completed" || byID["lead-1"]["intent"] != "research the Go website" {
		t.Errorf("lead-1 folded wrong: %+v", byID["lead-1"])
	}
	if byID["lead-1"]["spent_usd"].(float64) != 0.002 {
		t.Errorf("lead-1 spend = %v, want 0.002", byID["lead-1"]["spent_usd"])
	}
	if byID["lead-2"]["status"] != "failed" || byID["lead-2"]["reason"] != "max_iters" {
		t.Errorf("lead-2 folded wrong: %+v", byID["lead-2"])
	}
	if byID["lead-3"]["status"] != "running" {
		t.Errorf("lead-3 status = %v, want running", byID["lead-3"]["status"])
	}
}

func TestStats(t *testing.T) {
	out, _ := invoke(t, newTool(), map[string]any{"op": "stats"})
	if out["total"].(float64) != 3 || out["completed"].(float64) != 1 || out["failed"].(float64) != 1 || out["running"].(float64) != 1 {
		t.Fatalf("stats wrong: %+v", out)
	}
	// success_rate = completed / (completed+failed) = 1/2.
	if out["success_rate"].(float64) != 0.5 {
		t.Errorf("success_rate = %v, want 0.5", out["success_rate"])
	}
	if out["total_spent_usd"].(float64) != 0.002 {
		t.Errorf("spend = %v", out["total_spent_usd"])
	}
}

func TestSearch(t *testing.T) {
	out, _ := invoke(t, newTool(), map[string]any{"op": "search", "query": "DEPLOY"})
	if out["matches"].(float64) != 1 {
		t.Fatalf("want 1 match for 'deploy', got %v", out["matches"])
	}
	runs := out["runs"].([]any)
	if runs[0].(map[string]any)["id"] != "lead-2" {
		t.Errorf("match id = %v, want lead-2", runs[0].(map[string]any)["id"])
	}
}

func TestSearch_EmptyQueryErrors(t *testing.T) {
	if _, isErr := invoke(t, newTool(), map[string]any{"op": "search"}); !isErr {
		t.Error("empty query should be an error")
	}
}

func TestBadOps(t *testing.T) {
	for _, op := range []string{"", "bogus"} {
		if _, isErr := invoke(t, newTool(), map[string]any{"op": op}); !isErr {
			t.Errorf("op %q should be an error", op)
		}
	}
}

func TestUnboundIsSafe(t *testing.T) {
	res, err := New().Invoke(context.Background(), json.RawMessage(`{"op":"stats"}`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.IsError {
		t.Error("an unbound tool should return an error result")
	}
}

// The day's money by agent and run, in dollars; the total is the governor's own count,
// also when the journal's tail does not reach back to midnight.
func TestStatsSayWhereTheDaysMoneyWent(t *testing.T) {
	now := time.Now().UTC()
	at := now.UnixMilli()
	yesterday := now.Truncate(24*time.Hour).UnixMilli() - 1
	spend := func(corr, agent string, ts, cost, today int64) journalapi.Record {
		return ev(event.KindBudgetConsumed, corr, ts, map[string]any{
			"agent": agent, "cost_microcents": cost, "spent_today_mc": today, "ceiling_mc": 5_000_000_000})
	}
	tool := New()
	tool.hist = &fakeJournal{evs: []journalapi.Record{
		spend("old", "", yesterday, 9_000_000_000, 9_000_000_000),
		ev(event.KindTaskReceived, "a", at, map[string]any{"intent": "review the code\n\nlong text", "agent": "guardian-code"}),
		spend("a", "guardian-code", at, 571_500_000, 3_600_000_000),
		ev(event.KindTaskReceived, "b", at, map[string]any{"intent": "greet"}),
		spend("b", "", at, 36_000_000, 4_021_592_000),
		spend("c", "", at, 36_000_000, 4_021_592_000),
	}}
	out, _ := invoke(t, tool, map[string]any{"op": "stats"})
	today := out["today"].(map[string]any)
	if today["spent_usd"] != 4.0216 || today["daily_ceiling_usd"] != 5.0 {
		t.Errorf("spent %v of %v, want 4.0216 of 5", today["spent_usd"], today["daily_ceiling_usd"])
	}
	if got := today["by_agent_usd"].(map[string]any)["guardian-code"]; got != 0.5715 {
		t.Errorf("guardian-code = %v, want 0.5715", got)
	}
	top := today["most_expensive_runs"].([]any)
	if len(top) != 3 || top[1].(map[string]any)["id"] != "b" {
		t.Fatalf("want today's runs a, b, c: %v", top)
	}
	if first := top[0].(map[string]any); first["id"] != "a" || first["agent"] != "guardian-code" || first["intent"] != "review the code" {
		t.Errorf("most expensive run = %v", first)
	}
	if _, has := today["note"]; has {
		t.Error("the lists cover the whole day, so there is nothing to note")
	}

	full := make([]journalapi.Record, window)
	for i := range full {
		full[i] = spend("a", "", max(at-1, yesterday+1), 0, 1_000_000_000)
	}
	tool.hist = &fakeJournal{evs: full}
	out, _ = invoke(t, tool, map[string]any{"op": "stats"})
	if now.Hour()+now.Minute() > 0 && out["today"].(map[string]any)["note"] == nil {
		t.Error("the lists do not reach the start of the day, and nothing says so")
	}
}
