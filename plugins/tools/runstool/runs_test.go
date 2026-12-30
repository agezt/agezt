// SPDX-License-Identifier: MIT

package runstool

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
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

func TestResumedRunKeepsKnownMetadata(t *testing.T) {
	for _, tc := range []struct {
		fields        map[string]string
		intent, agent string
	}{
		{map[string]string{"intent": "continue"}, "continue", "reader"},
		{map[string]string{"agent": "writer"}, "review", "writer"},
		{map[string]string{}, "review", "reader"},
	} {
		rows := fold([]journalapi.Record{
			ev(event.KindTaskReceived, "r", 1, map[string]string{"intent": "review", "agent": "reader"}),
			ev(event.KindBudgetConsumed, "r", 2, map[string]int64{"cost_microcents": 10}),
			ev(event.KindTaskAbandoned, "r", 3, map[string]string{"reason": "restart"}),
			ev(event.KindTaskReceived, "r", 4, tc.fields),
		})
		if len(rows) != 1 || rows[0].Intent != tc.intent || rows[0].Agent != tc.agent ||
			rows[0].Status != "running" || rows[0].Reason != "" || rows[0].Spent != 10 || rows[0].TSMS != 4 {
			t.Errorf("resumed with %v: got %+v", tc.fields, rows)
		}
	}
}

func TestAbandonedRunAndRestart(t *testing.T) {
	start := ev(event.KindTaskReceived, "a", 100, map[string]string{"intent": "work"})
	stop := ev(event.KindTaskAbandoned, "a", 200, map[string]string{"reason": "daemon restart"})
	resume := ev(event.KindTaskReceived, "a", 300, map[string]string{"intent": "work"})
	rows := fold([]journalapi.Record{start, stop})
	if len(rows) != 1 || rows[0].Status != "abandoned" || rows[0].Reason != "daemon restart" || rows[0].TSMS != 200 {
		t.Errorf("abandoned run: %+v", rows)
	}
	if stats := statsOf(rows); stats["running"] != 0 || stats["abandoned"] != 1 || stats["failed"] != 0 {
		t.Errorf("abandoned stats: %v", stats)
	}
	rows = fold([]journalapi.Record{start, stop, resume})
	if len(rows) != 1 || rows[0].Status != "running" || rows[0].Reason != "" || rows[0].TSMS != 300 {
		t.Errorf("resumed run: %+v", rows)
	}
}

func TestSubagentAtHistoryBoundary(t *testing.T) {
	rows := make([]journalapi.Record, window+1)
	rows[0] = ev(event.KindSubAgentSpawned, "parent", 1, map[string]string{"child_correlation": "child"})
	rows[1] = ev(event.KindTaskReceived, "child", 2, map[string]string{
		"intent": "delegated", "wake_source": "subagent", "parent_correlation": "parent",
	})
	rows[2] = ev(event.KindTaskReceived, "lead", 3, map[string]string{"intent": "work"})
	for _, tail := range [][]journalapi.Record{rows[:window], rows[1:]} {
		if got := fold(tail); len(got) != 1 || got[0].Corr != "lead" {
			t.Errorf("top-level runs: %+v", got)
		}
	}
}

func TestSameMillisecondUsesJournalOrder(t *testing.T) {
	var records []journalapi.Record
	for i := 0; i < MaxLimit; i++ {
		id := fmt.Sprintf("run-%d", i)
		records = append(records, ev(event.KindTaskReceived, id, 100, map[string]string{"intent": "work"}))
	}
	records = append(records, ev(event.KindBudgetConsumed, "run-0", 100, map[string]int64{"cost_microcents": 10}))
	tool := New()
	tool.Bind(&fakeJournal{evs: records})
	for _, op := range []string{"recent", "search"} {
		out, bad := invoke(t, tool, map[string]any{"op": op, "query": "work", "limit": 3})
		if bad {
			t.Fatal(out)
		}
		var got []string
		for _, row := range out["runs"].([]any) {
			got = append(got, row.(map[string]any)["id"].(string))
		}
		want := fmt.Sprintf("run-0 run-%d run-%d", MaxLimit-1, MaxLimit-2)
		if strings.Join(got, " ") != want {
			t.Errorf("%s: got %v, want %s", op, got, want)
		}
	}
}

func TestLimitedRunsIncludeLatestBudgetActivity(t *testing.T) {
	tool := New()
	tool.Bind(&fakeJournal{evs: []journalapi.Record{
		ev(event.KindTaskReceived, "a", 100, map[string]string{"intent": "work A"}),
		ev(event.KindTaskReceived, "b", 200, map[string]string{"intent": "work B"}),
		ev(event.KindBudgetConsumed, "a", 300, map[string]int64{"cost_microcents": 2_000_000}),
	}})
	for _, op := range []string{"recent", "search"} {
		out, bad := invoke(t, tool, map[string]any{"op": op, "query": "work", "limit": 1})
		if bad {
			t.Fatal(out)
		}
		rows := out["runs"].([]any)
		if len(rows) != 1 {
			t.Fatalf("%s returned %d runs", op, len(rows))
		}
		row := rows[0].(map[string]any)
		if row["id"] != "a" || row["last_ts_unix_ms"] != float64(300) || row["spent_usd"] != 0.002 {
			t.Errorf("%s returned %v, want a with latest spend at 300", op, row)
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

func TestMixedChargesDoNotImplyASoleAgent(t *testing.T) {
	now := time.Date(2026, 1, 2, 15, 0, 0, 0, time.UTC)
	charge := func(agent string) journalapi.Record {
		return ev(event.KindBudgetConsumed, "r", now.UnixMilli(), map[string]any{"cost_microcents": 1_000_000_000, "agent": agent})
	}
	for _, records := range [][]journalapi.Record{
		{charge("reader"), charge("")},
		{charge(""), charge("reader")},
	} {
		today := spentToday(records, nil, now)
		if today["spent_usd"] != usd(2_000_000_000) || today["by_agent_usd"].(map[string]usd)["reader"] != 1_000_000_000 {
			t.Fatalf("incorrect totals: %v", today)
		}
		raw, err := json.Marshal(today["most_expensive_runs"])
		if err != nil {
			t.Fatal(err)
		}
		var top []struct {
			ID    string
			Agent string
			Spent float64 `json:"spent_usd"`
		}
		if err := json.Unmarshal(raw, &top); err != nil || len(top) != 1 || top[0].ID != "r" || top[0].Agent != "" || top[0].Spent != 2 {
			t.Errorf("expected a mixed $2 run, got %s, err=%v", raw, err)
		}
	}
}

func TestMalformedDailyTotalCannotCertifyZero(t *testing.T) {
	now := time.Date(2026, 1, 2, 15, 0, 0, 0, time.UTC)
	records := make([]journalapi.Record, window)
	records[0] = ev(event.KindInfo, "", now.Add(-time.Hour).UnixMilli(), nil)
	for _, value := range []any{"unknown", false, 1.5} {
		records[window-1] = ev(event.KindBudgetConsumed, "r", now.UnixMilli(), map[string]any{"spent_today_mc": value})
		today := spentToday(records, nil, now)
		if note, _ := today["note"].(string); !strings.Contains(note, "partial") {
			t.Errorf("invalid daily total %v: %q", value, note)
		}
	}
}

func TestRankedSpendKeepsDelegatedAgent(t *testing.T) {
	now := time.Date(2026, 1, 2, 15, 0, 0, 0, time.UTC)
	records := []journalapi.Record{
		ev(event.KindSubAgentSpawned, "parent", now.UnixMilli(), map[string]string{"child_correlation": "child"}),
		ev(event.KindTaskReceived, "child", now.UnixMilli(), map[string]string{"intent": "read", "agent": "reader"}),
		ev(event.KindBudgetConsumed, "child", now.UnixMilli(), map[string]any{"cost_microcents": 1_000_000_000, "agent": "reader"}),
	}
	for _, tail := range [][]journalapi.Record{records, records[2:]} {
		today := spentToday(tail, fold(tail), now)
		raw, err := json.Marshal(today["most_expensive_runs"])
		if err != nil {
			t.Fatal(err)
		}
		var top []struct {
			ID    string
			Agent string
			Spent float64 `json:"spent_usd"`
		}
		if err := json.Unmarshal(raw, &top); err != nil || len(top) != 1 || top[0].ID != "child" || top[0].Agent != "reader" || top[0].Spent != 1 {
			t.Errorf("expected a $1 charge for reader on child, got %s, err=%v", raw, err)
		}
	}
}

func TestOutOfRunSpendIsNotRanked(t *testing.T) {
	now := time.Date(2026, 1, 2, 15, 0, 0, 0, time.UTC)
	records := []journalapi.Record{
		ev(event.KindBudgetConsumed, "", now.UnixMilli(), map[string]any{"agent": "worker", "cost_microcents": 30}),
		ev(event.KindBudgetConsumed, "a", now.UnixMilli(), map[string]any{"agent": "worker", "cost_microcents": 10}),
	}
	today := spentToday(records, nil, now)
	if today["spent_usd"] != usd(40) || today["by_agent_usd"].(map[string]usd)["worker"] != 40 {
		t.Fatalf("lost spending: %v", today)
	}
	raw, err := json.Marshal(today["most_expensive_runs"])
	if err != nil {
		t.Fatal(err)
	}
	var top []struct{ ID string }
	if err := json.Unmarshal(raw, &top); err != nil || len(top) != 1 || top[0].ID != "a" {
		t.Fatalf("want only run a, got %s, err=%v", raw, err)
	}
}

func TestWindowWithoutDailyTotalWarnsAboutPartialSpend(t *testing.T) {
	now := time.Date(2026, 1, 2, 15, 0, 0, 0, time.UTC)
	records := make([]journalapi.Record, window)
	for i := range records {
		records[i] = ev(event.KindInfo, "", now.UnixMilli(), nil)
	}
	today := spentToday(records, nil, now)
	if note, _ := today["note"].(string); !strings.Contains(note, "partial") {
		t.Fatalf("expected a partial spend warning, got %q", note)
	}
	records[window-1] = ev(event.KindBudgetConsumed, "a", now.UnixMilli(), map[string]int64{"spent_today_mc": 0})
	today = spentToday(records, nil, now)
	if note, _ := today["note"].(string); !strings.Contains(note, "whole day") {
		t.Fatalf("explicit zero total should count, got %q", note)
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

func TestAFinishedRunStaysCompleted(t *testing.T) {
	start := ev(event.KindTaskReceived, "a", 100, map[string]string{"intent": "work"})
	done := ev(event.KindTaskCompleted, "a", 200, nil)
	for _, late := range []event.Kind{event.KindTaskFailed, event.KindTaskAbandoned} {
		rows := fold([]journalapi.Record{start, done, ev(late, "a", 300, map[string]string{"reason": "too late"})})
		if len(rows) != 1 || rows[0].Status != "completed" || rows[0].Reason != "" {
			t.Errorf("%s after completion: %+v", late, rows)
		}
	}
}
