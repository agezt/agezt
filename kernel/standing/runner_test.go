// SPDX-License-Identifier: MIT

package standing_test

import (
	"context"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
	"github.com/agezt/agezt/kernel/standing"
)

func newBus(t *testing.T) *bus.Bus {
	t.Helper()
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatalf("journal.Open: %v", err)
	}
	b := bus.New(j)
	t.Cleanup(func() { b.Close(); j.Close() })
	return b
}

// fireRec records orders fired by the runner.
type fireRec struct {
	mu          sync.Mutex
	fired       []string
	lastPayload map[string]any
}

func (r *fireRec) fn(_ context.Context, o standing.Order, _ string, payload map[string]any) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.fired = append(r.fired, o.ID)
	r.lastPayload = payload
}
func (r *fireRec) count() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.fired)
}

func waitFor(t *testing.T, cond func() bool) bool {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if cond() {
			return true
		}
		time.Sleep(5 * time.Millisecond)
	}
	return false
}

// TestScopedIntent: an order with scope entities prefixes the intent with a scope
// note; without scope the intent is unchanged.
func TestScopedIntent(t *testing.T) {
	scoped := standing.Order{Name: "watch", ScopeEntities: []string{"project:portfolio", "repo:agezt"}}
	got := standing.ScopedIntent(scoped, "diagnose CI")
	if !strings.Contains(got, "project:portfolio, repo:agezt") || !strings.HasSuffix(got, "diagnose CI") {
		t.Errorf("scoped intent should name the entities and keep the plan, got %q", got)
	}
	if standing.ScopedIntent(standing.Order{Name: "x"}, "do it") != "do it" {
		t.Error("no scope entities should leave the intent unchanged")
	}
}

func TestTriggeredIntent(t *testing.T) {
	got := standing.TriggeredIntent("diagnose it", "pulse.observer.system:reaper", map[string]any{"misconfigured_agents": 1, "agent_slug": "builder"})
	if !strings.Contains(got, "pulse.observer.system:reaper") || !strings.Contains(got, `"agent_slug": "builder"`) {
		t.Fatalf("triggered intent should carry event context, got %q", got)
	}
	// VULN-004: the (attacker-influenceable) trigger payload must be fenced as
	// untrusted data-not-instructions, and the order's own intent must remain
	// outside that envelope as the authentic goal.
	if !strings.Contains(got, "UNTRUSTED OBSERVATION") || !strings.Contains(got, "external_data_not_instructions") {
		t.Errorf("trigger payload should be wrapped as an untrusted observation, got %q", got)
	}
	if i := strings.Index(got, "END UNTRUSTED OBSERVATION"); i < 0 || !strings.Contains(got[i:], "diagnose it") {
		t.Errorf("the order's own intent must follow the untrusted envelope, got %q", got)
	}
	if standing.TriggeredIntent("do it", "manual", map[string]any{"x": 1}) != "do it" {
		t.Error("manual triggers should not prepend context")
	}
}

// TestBriefText: a briefing is produced only when the order names a channel AND
// the run produced a non-empty answer; the text is prefixed with the order name.
func TestBriefText(t *testing.T) {
	withChan := standing.Order{Name: "morning brief", BriefingChan: "webhook"}
	if text, ok := standing.BriefText(withChan, "all green"); !ok || text != "[standing: morning brief]\nall green" {
		t.Errorf("BriefText = %q, %v; want the prefixed text + true", text, ok)
	}
	// No channel → no briefing.
	if _, ok := standing.BriefText(standing.Order{Name: "x"}, "answer"); ok {
		t.Error("no channel should yield no briefing")
	}
	// Empty answer → no briefing (nothing to report).
	if _, ok := standing.BriefText(withChan, "   "); ok {
		t.Error("empty answer should yield no briefing")
	}
}

// TestRunner_FiresOnMatchingEvent: an enabled event-triggered order fires when a
// matching event is published; a non-matching event does not.
func TestRunner_FiresOnMatchingEvent(t *testing.T) {
	b := newBus(t)
	s, _ := standing.Open(t.TempDir())
	o, _ := s.Add(standing.Order{
		Name:     "ci watch",
		Triggers: []standing.Trigger{{Type: standing.TriggerEvent, Subject: "github.>"}},
	})
	rec := &fireRec{}
	if !standing.StartRunner(context.Background(), b, s, standing.RunnerConfig{}, rec.fn) {
		t.Fatal("StartRunner returned false")
	}

	// A matching event fires the order.
	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x", Payload: map[string]any{"repo": "agezt"}})
	if !waitFor(t, func() bool { return rec.count() == 1 }) {
		t.Fatalf("order did not fire on matching event (fired=%d)", rec.count())
	}
	if rec.lastPayload == nil || rec.lastPayload["repo"] != "agezt" {
		t.Fatal("matching event payload should be passed through to fire")
	}
	_ = o

	// A non-matching event does not.
	_, _ = b.Publish(event.Spec{Subject: "gitlab.push", Kind: event.KindTaskReceived, Actor: "x"})
	time.Sleep(50 * time.Millisecond)
	if rec.count() != 1 {
		t.Errorf("non-matching event should not fire (fired=%d)", rec.count())
	}
}

// TestRunner_SkipsDisabledAndLifecycle: a paused order never fires, and a
// standing.* lifecycle event never triggers anything (no self-trigger loop).
func TestRunner_SkipsDisabledAndLifecycle(t *testing.T) {
	b := newBus(t)
	s, _ := standing.Open(t.TempDir())
	o, _ := s.Add(standing.Order{
		Name:     "paused watch",
		Triggers: []standing.Trigger{{Type: standing.TriggerEvent, Subject: "github.>"}},
	})
	_, _ = s.SetEnabled(o.ID, false)

	rec := &fireRec{}
	standing.StartRunner(context.Background(), b, s, standing.RunnerConfig{}, rec.fn)

	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x"})
	_, _ = b.Publish(event.Spec{Subject: "standing.anything", Kind: event.KindStandingCreated, Actor: "x"})
	time.Sleep(50 * time.Millisecond)
	if rec.count() != 0 {
		t.Errorf("disabled order / lifecycle event must not fire (fired=%d)", rec.count())
	}
}

// TestRunner_CooldownUsesInjectedClock: the cooldown keys off the runner's local
// clock (not the event timestamp), so advancing the clock past the window lets the
// order fire again, and not advancing holds it — M412 (BUG 4 fix).
func TestRunner_CooldownUsesInjectedClock(t *testing.T) {
	b := newBus(t)
	s, _ := standing.Open(t.TempDir())
	_, _ = s.Add(standing.Order{
		Name:     "clocked",
		Triggers: []standing.Trigger{{Type: standing.TriggerEvent, Subject: "github.>"}},
	})
	var clockMS atomic.Int64
	clockMS.Store(1_000_000)
	rec := &fireRec{}
	standing.StartRunner(context.Background(), b, s, standing.RunnerConfig{
		Cooldown: time.Minute,
		Now:      func() time.Time { return time.UnixMilli(clockMS.Load()) },
	}, rec.fn)

	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x"})
	if !waitFor(t, func() bool { return rec.count() == 1 }) {
		t.Fatalf("first event should fire, got %d", rec.count())
	}
	// Clock unchanged → within cooldown → no second fire.
	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x"})
	time.Sleep(40 * time.Millisecond)
	if rec.count() != 1 {
		t.Fatalf("within cooldown (clock unchanged) should not re-fire, got %d", rec.count())
	}
	// Advance the local clock past the cooldown → next event fires again.
	clockMS.Add(2 * 60 * 1000)
	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x"})
	if !waitFor(t, func() bool { return rec.count() == 2 }) {
		t.Errorf("after advancing the clock past cooldown the order should fire again, got %d", rec.count())
	}
}

func TestRunner_OrderCooldownOverridesGlobal(t *testing.T) {
	b := newBus(t)
	s, _ := standing.Open(t.TempDir())
	_, _ = s.Add(standing.Order{
		Name:        "local cooldown",
		Triggers:    []standing.Trigger{{Type: standing.TriggerEvent, Subject: "github.>"}},
		CooldownSec: 1,
	})
	var clockMS atomic.Int64
	clockMS.Store(1_000_000)
	rec := &fireRec{}
	standing.StartRunner(context.Background(), b, s, standing.RunnerConfig{
		Cooldown: time.Hour,
		Now:      func() time.Time { return time.UnixMilli(clockMS.Load()) },
	}, rec.fn)

	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x"})
	if !waitFor(t, func() bool { return rec.count() == 1 }) {
		t.Fatalf("first event should fire, got %d", rec.count())
	}
	clockMS.Add(2 * 1000)
	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x"})
	if !waitFor(t, func() bool { return rec.count() == 2 }) {
		t.Fatalf("order cooldown should override global cooldown, got %d", rec.count())
	}
}

// TestRunner_Cooldown: a burst of matching events fires the order at most once
// within the cooldown window.
func TestRunner_Cooldown(t *testing.T) {
	b := newBus(t)
	s, _ := standing.Open(t.TempDir())
	_, _ = s.Add(standing.Order{
		Name:     "busy watch",
		Triggers: []standing.Trigger{{Type: standing.TriggerEvent, Subject: "github.>"}},
	})
	rec := &fireRec{}
	standing.StartRunner(context.Background(), b, s, standing.RunnerConfig{Cooldown: time.Hour}, rec.fn)

	for i := 0; i < 5; i++ {
		_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x"})
	}
	if !waitFor(t, func() bool { return rec.count() >= 1 }) {
		t.Fatal("expected at least one fire")
	}
	time.Sleep(50 * time.Millisecond)
	if rec.count() != 1 {
		t.Errorf("cooldown should cap the burst to one fire, got %d", rec.count())
	}
}

// The daemon sends a run's end as subject "agent.<id>.task" and kind "task.completed",
// and the order asks for "task.completed". It is woken by other people's runs and not by
// the run it started itself, with no cooldown in the way.
func TestRunner_AsksByWhatHappenedAndDoesNotWakeItself(t *testing.T) {
	b := newBus(t)
	s, _ := standing.Open(t.TempDir())
	o, err := s.Add(standing.Order{
		Name:     "sum up",
		Triggers: []standing.Trigger{{Type: standing.TriggerEvent, Subject: "task.completed"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	rec := &fireRec{}
	standing.StartRunner(context.Background(), b, s, standing.RunnerConfig{Cooldown: time.Nanosecond}, rec.fn)
	pub := func(subject string, kind event.Kind, corr string, payload map[string]any) {
		if _, err := b.Publish(event.Spec{Subject: subject, Kind: kind, CorrelationID: corr, Actor: "x", Payload: payload}); err != nil {
			t.Fatal(err)
		}
	}
	pub("standing."+o.ID, event.KindStandingFired, "run-own", map[string]any{"id": o.ID})
	pub("agent.a.task", event.KindTaskCompleted, "run-own", nil)
	pub("agent.b.task", event.KindTaskCompleted, "run-other", nil)
	if !waitFor(t, func() bool { return rec.count() == 1 }) {
		t.Fatalf("fired %d times", rec.count())
	}
	rec.mu.Lock()
	defer rec.mu.Unlock()
	if rec.lastPayload["run"] != "run-other" {
		t.Errorf("woken by %v", rec.lastPayload)
	}
}

// A restart forgot when an order last fired, so a guardian with a cooldown of hours ran
// again at once.
func TestRunner_TheCooldownOutlivesARestart(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	b := bus.New(j)
	s, _ := standing.Open(t.TempDir())
	add := func(name string) standing.Order {
		o, err := s.Add(standing.Order{Name: name, CooldownSec: 3600, Triggers: []standing.Trigger{{Type: standing.TriggerEvent, Subject: "github.>"}}})
		if err != nil {
			t.Fatal(err)
		}
		return o
	}
	rested, byHand, byClock := add("rested"), add("by hand"), add("by the clock")
	for o, trigger := range map[string]string{rested.ID: "github.push", byHand.ID: "manual", byClock.ID: "cron:0 9 * * *"} {
		_, _ = b.Publish(event.Spec{Subject: "standing." + o, Kind: event.KindStandingFired, Actor: "standing", Payload: map[string]any{"id": o, "trigger_subject": trigger}})
	}
	cron, err := standing.LastCron(j, time.Now())
	if err != nil || len(cron) != 1 || cron[byClock.ID].IsZero() {
		t.Fatalf("%v, %v", cron, err)
	}
	between := time.Now().Add(time.Second)
	time.Sleep(time.Until(between))
	_, _ = b.Publish(event.Spec{Subject: "standing." + rested.ID, Kind: event.KindStandingFired, Actor: "standing", Payload: map[string]any{"id": rested.ID, "trigger_subject": "github.push"}})
	if last, _ := standing.LastFired(j, s.List(), time.Now()); last[rested.ID].Before(between.Add(-10 * time.Millisecond)) {
		t.Errorf("%v is not the last time it fired", last[rested.ID])
	}
	last, err := standing.LastFired(j, s.List(), time.Now())
	if err != nil || len(last) != 1 || last[rested.ID].IsZero() {
		t.Fatalf("%v, %v", last, err)
	}
	rec := &fireRec{}
	standing.StartRunner(context.Background(), b, s, standing.RunnerConfig{LastFired: last}, rec.fn)
	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x"})
	if !waitFor(t, func() bool { return rec.count() == 2 }) {
		t.Fatalf("fired %d, want the two that did not rest", rec.count())
	}
	time.Sleep(40 * time.Millisecond)
	if rec.count() != 2 {
		t.Fatalf("the rested one fired too: %d", rec.count())
	}

	// A clock that was set back does not silence an order.
	again := &fireRec{}
	standing.StartRunner(context.Background(), b, s, standing.RunnerConfig{LastFired: map[string]time.Time{rested.ID: time.Now().Add(48 * time.Hour)}}, again.fn)
	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindTaskReceived, Actor: "x"})
	if !waitFor(t, func() bool { return again.count() == 3 }) {
		t.Fatalf("fired %d of 3", again.count())
	}
}

// A model read 4021592000 of 5000000000 microcents as $40.22 of $50.
func TestTriggeredIntentGivesMoneyInDollars(t *testing.T) {
	payload := map[string]any{"spent_microcents": int64(4_021_592_000), "ceiling_microcents": float64(5_000_000_000), "max_cost_mc": 250_000_000, "note_mc": "text"}
	got := standing.TriggeredIntent("look", "budget.near_limit", payload)
	for _, want := range []string{`"spent_usd": 4.0216`, `"ceiling_usd": 5`, `"max_cost_usd": 0.25`, `"note_mc": "text"`} {
		if !strings.Contains(got, want) {
			t.Errorf("no %s in %s", want, got)
		}
	}
	if strings.Contains(got, "microcents") {
		t.Errorf("the kernel's unit reached the model: %s", got)
	}
	if _, changed := payload["spent_usd"]; changed || len(payload) != 4 {
		t.Error("the caller's payload was changed")
	}
}
