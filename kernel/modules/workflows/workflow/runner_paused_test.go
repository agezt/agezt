// SPDX-License-Identifier: MIT

package workflow

import (
	"encoding/json"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
)

func clockFlow(name, config string) Workflow {
	return Workflow{Name: name, Enabled: true, Nodes: []Node{{ID: "start", Type: NodeTrigger, Config: json.RawMessage(config)}}}
}

func TestWhatAsksForAWorkflowWhileEverythingIsStoppedRunsAfterwards(t *testing.T) {
	b := openBus(t)
	store, _ := OpenStore(t.TempDir())
	saved, _, err := store.Save(eventTriggeredFlow("on-push", "github.push"))
	if err != nil {
		t.Fatal(err)
	}
	daily, _, err := store.Save(clockFlow("daily", `{"kind":"cron","daily_at":"09:00"}`))
	if err != nil {
		t.Fatal(err)
	}
	rec := &fireRecorder{}
	var stopped atomic.Bool
	stopped.Store(true)
	noon := time.Date(2099, 6, 10, 12, 0, 0, 0, time.Local)
	cfg := RunnerConfig{Tick: 10 * time.Millisecond, Paused: stopped.Load, Now: func() time.Time { return noon },
		LastCron: map[string]time.Time{daily.ID: noon.AddDate(0, 0, -1)}}
	if err := StartTriggers(t.Context(), b, store, cfg, rec.fn); err != nil {
		t.Fatal(err)
	}
	_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindInfo, Actor: "x"})
	time.Sleep(100 * time.Millisecond)
	if rec.count() != 0 {
		t.Fatalf("%d runs while everything is stopped", rec.count())
	}
	stopped.Store(false)
	_, _ = b.Publish(event.Spec{Subject: "kernel.resume", Kind: event.KindResume, Actor: "kernel"})
	rec.waitFor(t, 2)
	time.Sleep(100 * time.Millisecond)
	if rec.count() != 2 {
		t.Errorf("%d runs, want one of %s and one of %s", rec.count(), saved.Name, daily.Name)
	}
}

func TestTheClockOfAWorkflowOutlivesARestart(t *testing.T) {
	now := time.Date(2026, 6, 10, 15, 0, 0, 0, time.Local)
	hours := func(h int) time.Time { return now.Add(time.Duration(h) * time.Hour) }
	daily, interval := clockFlow("d", `{"kind":"cron","daily_at":"09:00"}`), clockFlow("i", `{"kind":"cron","interval_sec":86400}`)
	for _, c := range []struct {
		name        string
		w           Workflow
		saved, last time.Time
		due         bool
	}{
		{"daily, ran today", daily, hours(-900), hours(-5), false},
		{"daily, off at nine", daily, hours(-900), hours(-29), true},
		{"daily, saved this afternoon", daily, hours(-1), time.Time{}, false},
		{"daily, saved yesterday and never ran", daily, hours(-24), time.Time{}, true},
		{"interval, ran an hour ago", interval, hours(-900), hours(-1), false},
		{"interval, off when it came due", interval, hours(-900), hours(-25), true},
		{"interval, saved two days ago and never ran", interval, hours(-48), time.Time{}, true},
		{"interval, enabled again just now", interval, hours(0), hours(-500), false},
		{"interval, the clock was ahead", interval, hours(-900), hours(900), false},
	} {
		c.w.ID, c.w.UpdatedMS = "w", c.saved.UnixMilli()
		r := &triggerRunner{armedAt: now, lastCron: map[string]time.Time{}}
		if !c.last.IsZero() {
			r.lastCron["w"] = c.last
		}
		if got := cronDue(c.w.TriggerSpec(), r.since(c.w, now), now) != ""; got != c.due {
			t.Errorf("%s: due %v, want %v", c.name, got, c.due)
		}
	}
}

func TestLastCronReadsTheJournal(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	for _, p := range []map[string]any{{"id": "a", "source": "cron"}, {"id": "b", "source": "manual"}} {
		if _, err := j.Append(event.Spec{Subject: "workflow.x", Kind: event.KindWorkflowStarted, Actor: "workflow", Payload: p}); err != nil {
			t.Fatal(err)
		}
	}
	got, err := LastCron(j, nil, time.Now())
	if err != nil || len(got) != 1 || time.Since(got["a"]) > time.Minute {
		t.Errorf("%v, %v", got, err)
	}
}
