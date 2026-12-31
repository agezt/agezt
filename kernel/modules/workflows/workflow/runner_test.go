// SPDX-License-Identifier: MIT

package workflow

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
)

// fireRecorder collects trigger firings.
type fireRecorder struct {
	mu    sync.Mutex
	fires []struct {
		name    string
		payload any
		reason  string
		trigger Trigger
	}
}

func (r *fireRecorder) fn(_ context.Context, w Workflow, payload any, t Trigger) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.fires = append(r.fires, struct {
		name    string
		payload any
		reason  string
		trigger Trigger
	}{w.Name, payload, t.Reason, t})
}

func (r *fireRecorder) count() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.fires)
}

func (r *fireRecorder) waitFor(t *testing.T, n int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if r.count() >= n {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("waited for %d fire(s), have %d", n, r.count())
}

func openBus(t *testing.T) *bus.Bus {
	t.Helper()
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatalf("journal: %v", err)
	}
	t.Cleanup(func() { j.Close() })
	b := bus.New(j)
	t.Cleanup(b.Close)
	return b
}

func eventTriggeredFlow(name, subject string) Workflow {
	return Workflow{
		Name: name,
		Nodes: []Node{
			{ID: "start", Type: NodeTrigger, Config: json.RawMessage(`{"kind":"event","subject":"` + subject + `"}`)},
			{ID: "shape", Type: NodeTransform, Config: json.RawMessage(`{"template":"got {{trigger.payload.subject}}"}`)},
		},
		Edges: []Edge{{From: "start", To: "shape"}},
	}
}

// TestEventTrigger_FiresWithPayloadAndCooldown: a matching journal event
// fires the workflow with subject+data in the payload; a second event inside
// the cooldown is suppressed; non-matching subjects and disabled workflows
// never fire; workflow.* events are never trigger fuel.
func TestEventTrigger_FiresWithPayloadAndCooldown(t *testing.T) {
	b := openBus(t)
	store, _ := OpenStore(t.TempDir())
	if _, _, err := store.Save(eventTriggeredFlow("on-fail", "task.failed")); err != nil {
		t.Fatalf("Save: %v", err)
	}
	rec := &fireRecorder{}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	// A clock of its own: a busy machine takes longer for a step than a short cooldown lasts.
	var passed atomic.Int64
	start := time.Now()
	clock := func() time.Time { return start.Add(time.Duration(passed.Load())) }
	if err := StartTriggers(ctx, b, store, RunnerConfig{EventCooldown: time.Minute, Tick: time.Hour, Now: clock}, rec.fn); err != nil {
		t.Fatalf("StartTriggers: %v", err)
	}

	pub := func(subject string) {
		if _, err := b.Publish(event.Spec{Subject: subject, Kind: "task.failed", Actor: "test",
			Payload: map[string]any{"reason": "boom"}}); err != nil {
			t.Fatalf("Publish: %v", err)
		}
	}
	pub("task.failed")
	rec.waitFor(t, 1)
	rec.mu.Lock()
	first := rec.fires[0]
	rec.mu.Unlock()
	if first.name != "on-fail" || !strings.HasPrefix(first.reason, "event ") {
		t.Fatalf("fire = %+v", first)
	}
	p, _ := first.payload.(map[string]any)
	if p["subject"] != "task.failed" || p["kind"] != "event" {
		t.Fatalf("payload = %v", p)
	}
	if data, _ := p["data"].(map[string]any); data["reason"] != "boom" {
		t.Fatalf("event body missing: %v", p)
	}

	// Cooldown suppresses an immediate repeat...
	pub("task.failed")
	time.Sleep(100 * time.Millisecond)
	if rec.count() != 1 {
		t.Fatalf("cooldown leaked: %d fires", rec.count())
	}
	// ...and a later one fires again.
	passed.Add(int64(2 * time.Minute))
	pub("task.failed")
	rec.waitFor(t, 2)

	// Non-matching + workflow.* + disabled → no fire.
	pub("task.completed")
	if _, err := b.Publish(event.Spec{Subject: "workflow.on-fail", Kind: "workflow.completed", Actor: "test"}); err != nil {
		t.Fatalf("Publish: %v", err)
	}
	if _, err := store.SetEnabled("on-fail", false); err != nil {
		t.Fatalf("SetEnabled: %v", err)
	}
	passed.Add(int64(2 * time.Minute))
	pub("task.failed")
	time.Sleep(150 * time.Millisecond)
	if rec.count() != 2 {
		t.Fatalf("unexpected extra fires: %d", rec.count())
	}
}

// TestCronTrigger_IntervalAndDaily: an interval trigger fires once per
// elapsed interval (anchored at arm time); a daily trigger fires once per
// local day after HH:MM. Driven by an injected clock + fast tick.
func TestCronTrigger_IntervalAndDaily(t *testing.T) {
	b := openBus(t)
	store, _ := OpenStore(t.TempDir())
	if _, _, err := store.Save(Workflow{
		Name:  "every-min",
		Nodes: []Node{{ID: "start", Type: NodeTrigger, Config: json.RawMessage(`{"kind":"cron","interval_sec":60}`)}},
	}); err != nil {
		t.Fatalf("Save interval: %v", err)
	}
	if _, _, err := store.Save(Workflow{
		Name:  "daily-nine",
		Nodes: []Node{{ID: "start", Type: NodeTrigger, Config: json.RawMessage(`{"kind":"cron","daily_at":"09:00"}`)}},
	}); err != nil {
		t.Fatalf("Save daily: %v", err)
	}

	var mu sync.Mutex
	now := time.Date(2026, 6, 10, 8, 59, 0, 0, time.Local)
	clock := func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		return now
	}
	advance := func(d time.Duration) {
		mu.Lock()
		now = now.Add(d)
		mu.Unlock()
	}

	rec := &fireRecorder{}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := StartTriggers(ctx, b, store, RunnerConfig{Tick: 20 * time.Millisecond, Now: clock}, rec.fn); err != nil {
		t.Fatalf("StartTriggers: %v", err)
	}

	// Before the interval elapses and before 09:00 — nothing fires.
	time.Sleep(80 * time.Millisecond)
	if rec.count() != 0 {
		t.Fatalf("premature fire: %d", rec.count())
	}

	// +61s: interval due. Clock still 08:59+61s < 09:01 — daily not yet.
	advance(61 * time.Second)
	rec.waitFor(t, 1)

	// +2min → 09:02: daily fires once; interval fires again (another 60s elapsed).
	advance(2 * time.Minute)
	rec.waitFor(t, 3)
	time.Sleep(80 * time.Millisecond)
	if rec.count() != 3 {
		t.Fatalf("daily fired more than once per day: %d", rec.count())
	}

	names := map[string]int{}
	rec.mu.Lock()
	for _, f := range rec.fires {
		names[f.name]++
	}
	rec.mu.Unlock()
	if names["every-min"] != 2 || names["daily-nine"] != 1 {
		t.Fatalf("fires by name = %v", names)
	}
}

// TestCronTrigger_UnpaddedDailyAtFires pins the daily_at ordering bug.
//
// Validate has always accepted a one-digit hour ("9:05"), but onTick decided
// "has today's time arrived?" by comparing that string against the ALWAYS
// two-digit now.Format("15:04"). Every possible clock value starts with '0',
// '1' or '2', which all sort below '9', so "9:05" read as "not yet due" for
// all 1440 minutes of the day: the workflow saved cleanly, showed "daily at
// 9:05" in the console, and never fired.
func TestCronTrigger_UnpaddedDailyAtFires(t *testing.T) {
	b := openBus(t)
	store, _ := OpenStore(t.TempDir())
	if _, _, err := store.Save(Workflow{
		Name:  "daily-half-five",
		Nodes: []Node{{ID: "start", Type: NodeTrigger, Config: json.RawMessage(`{"kind":"cron","daily_at":"9:05"}`)}},
	}); err != nil {
		t.Fatalf("Save: %v", err)
	}

	var mu sync.Mutex
	now := time.Date(2026, 6, 10, 9, 4, 0, 0, time.Local)
	clock := func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		return now
	}
	advance := func(d time.Duration) {
		mu.Lock()
		defer mu.Unlock()
		now = now.Add(d)
	}

	rec := &fireRecorder{}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := StartTriggers(ctx, b, store, RunnerConfig{Tick: 20 * time.Millisecond, Now: clock}, rec.fn); err != nil {
		t.Fatalf("StartTriggers: %v", err)
	}

	// 09:04 — a minute early. The boundary must still be respected after
	// normalization: padding "9:05" must not turn the trigger into "always due".
	time.Sleep(80 * time.Millisecond)
	if got := rec.count(); got != 0 {
		t.Fatalf("fired before its time at 09:04: %d", got)
	}

	// 09:05 — due. Pre-fix this line was unreachable at ANY hour of the day.
	advance(time.Minute)
	rec.waitFor(t, 1)

	// Still exactly one fire per local day once the clock rolls forward.
	advance(6 * time.Hour)
	time.Sleep(120 * time.Millisecond)
	if got := rec.count(); got != 1 {
		t.Fatalf("daily trigger fired %d times, want exactly 1", got)
	}
}

// TestTriggerRunner_PanicIsContained is the WF-001 regression test.
//
// A fired workflow runs arbitrary third-party code — plugin subprocesses, MCP
// servers, scripts — and the runner dispatches every fire with a bare `go`.
// Nothing above a bare goroutine can recover it, so before safeFire a single
// panicking node terminated the whole daemon. kernel/standing, kernel/cadence,
// kernel/pulse and kernel/agent all had this firewall; kernel/workflow did not.
//
// The test panics inside the FireFunc and then requires the runner to still be
// alive and firing. Without the recover this test does not fail — it takes the
// whole test binary down, which is exactly the production symptom.
func TestTriggerRunner_PanicIsContained(t *testing.T) {
	b := openBus(t)
	store, _ := OpenStore(t.TempDir())
	if _, _, err := store.Save(eventTriggeredFlow("boomer", "task.failed")); err != nil {
		t.Fatalf("Save: %v", err)
	}

	var mu sync.Mutex
	calls := 0
	fire := func(_ context.Context, _ Workflow, _ any, _ Trigger) {
		mu.Lock()
		calls++
		n := calls
		mu.Unlock()
		if n == 1 {
			panic("node exploded")
		}
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	// Cooldown short enough that the second publish is not suppressed.
	if err := StartTriggers(ctx, b, store, RunnerConfig{EventCooldown: time.Millisecond, Tick: time.Hour}, fire); err != nil {
		t.Fatalf("StartTriggers: %v", err)
	}

	pub := func() {
		if _, err := b.Publish(event.Spec{Subject: "task.failed", Kind: "task.failed", Actor: "test"}); err != nil {
			t.Fatalf("Publish: %v", err)
		}
	}

	// First fire panics and must be contained.
	pub()
	waitUntil(t, func() bool { mu.Lock(); defer mu.Unlock(); return calls >= 1 })

	// The runner must still be armed afterwards — containment, not just
	// survival: a recover that killed the subscription would pass a
	// "daemon still alive" check while silently disarming every trigger.
	time.Sleep(10 * time.Millisecond)
	pub()
	waitUntil(t, func() bool { mu.Lock(); defer mu.Unlock(); return calls >= 2 })
}

// waitUntil polls cond for up to two seconds so the panic test does not depend
// on goroutine scheduling order.
func waitUntil(t *testing.T, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("condition not met within 2s")
}

// The daemon sends a run's end as subject "agent.<id>.task" and kind "task.failed"; a
// workflow asks for "task.failed". It is not started by the work it started itself.
func TestEventTrigger_AsksByWhatHappenedAndDoesNotWakeItself(t *testing.T) {
	b := openBus(t)
	store, _ := OpenStore(t.TempDir())
	w, _, err := store.Save(eventTriggeredFlow("on-fail", "task.failed"))
	if err != nil {
		t.Fatal(err)
	}
	rec := &fireRecorder{}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := StartTriggers(ctx, b, store, RunnerConfig{EventCooldown: time.Nanosecond, Tick: time.Hour}, rec.fn); err != nil {
		t.Fatal(err)
	}
	pub := func(subject string, kind event.Kind, corr string, payload map[string]any) {
		if _, err := b.Publish(event.Spec{Subject: subject, Kind: kind, CorrelationID: corr, Actor: "test", Payload: payload}); err != nil {
			t.Fatal(err)
		}
	}
	pub("workflow.on-fail", event.KindWorkflowStarted, "run-own", map[string]any{"id": w.ID})
	pub("agent.a.task", event.KindTaskFailed, "run-own", nil)
	pub("agent.b.task", event.KindTaskFailed, "run-other", nil)
	rec.waitFor(t, 1)
	rec.mu.Lock()
	defer rec.mu.Unlock()
	if len(rec.fires) != 1 {
		t.Fatalf("fired %d times", len(rec.fires))
	}
}
