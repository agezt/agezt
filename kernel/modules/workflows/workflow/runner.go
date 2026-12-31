// SPDX-License-Identifier: MIT

package workflow

// The trigger runner (M799): arms enabled workflows' cron and event
// triggers. Mirrors kernel/standing's runner shape — the daemon injects a
// FireFunc (a closure over Kernel.RunWorkflow) and the runner decides WHEN
// to call it. Event triggers ride a single bus subscription with glob
// matching and a per-workflow cooldown (event storms must not launch run
// floods); workflow.* events are never trigger sources (validation also
// refuses such subjects — defense in both layers). Cron triggers tick on a
// coarse clock: interval_sec counts from the last run, or from when the workflow was
// saved or enabled; daily_at fires once for each time of day, up to a day late. What ran
// before a restart is read from the journal (LastCron).

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/contract/workflowapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
)

// Trigger says why a workflow fired. The host turns it into the run's
// provenance, so a cron-triggered run is never labelled "manual".
// Trigger says what fired a workflow: the trigger kind ("cron" or "event"),
// the matched event subject (event triggers only) and a short human label
// for the daemon's logging.
//
// The row lives in the contract layer (kernel/contract/workflowapi) — the
// HOST's trigger runner carries it, and the host may not name a module's row.
// The name stays here as an alias.

// FireFunc executes one triggered workflow. payload becomes
// {{trigger.payload}}; t says what fired it.
type FireFunc func(ctx context.Context, w Workflow, payload any, t Trigger)

// RunnerConfig tunes the trigger runner. Zero values mean defaults.
type RunnerConfig struct {
	// EventCooldown is the minimum gap between event-triggered fires of ONE
	// workflow (default 30s).
	EventCooldown time.Duration
	// Tick is the cron resolution (default 15s).
	Tick time.Duration
	// Now is the clock (default time.Now) — injectable for tests.
	Now func() time.Time
	// LastCron says when the clock last fired each workflow, by its id (LastCron).
	LastCron map[string]time.Time
	// Paused holds every workflow back while it is true. What comes due meanwhile runs once
	// afterwards, for the last event that asked for it.
	Paused func() bool
}

// LastCron reads from the journal when the clock last fired each workflow, as far back as
// it matters to any of them.
func LastCron(j journal.Ranger, workflows []Workflow, now time.Time) (map[string]time.Time, error) {
	longest := 48 * time.Hour
	for _, w := range workflows {
		longest = max(longest, time.Duration(w.TriggerSpec().IntervalSec)*time.Second)
	}
	fired := map[string]time.Time{}
	err := journal.RangeSince(j, now.Add(-longest).UnixMilli(), func(e *event.Event) error {
		var p struct {
			ID     string `json:"id"`
			Source string `json:"source"`
			Sub    bool   `json:"subworkflow"`
		}
		if json.Unmarshal(e.Payload, &p) == nil && p.Source == "cron" && !p.Sub {
			if at := time.UnixMilli(e.TSUnixMS); at.After(fired[p.ID]) {
				fired[p.ID] = at
			}
		}
		return nil
	}, event.KindWorkflowStarted)
	return fired, err
}

// StartTriggers arms cron + event triggers for every ENABLED workflow in
// store, firing through fire. It returns after spawning its goroutines;
// ctx cancellation stops both. The store is consulted live on every tick /
// event, so saves, enables, and removes take effect without a restart.
func StartTriggers(ctx context.Context, b *bus.Bus, store workflowapi.Store, cfg RunnerConfig, fire FireFunc) error {
	if cfg.EventCooldown <= 0 {
		cfg.EventCooldown = 30 * time.Second
	}
	if cfg.Tick <= 0 {
		cfg.Tick = 15 * time.Second
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	r := &triggerRunner{
		store: store, cfg: cfg, fire: fire, bus: b,
		lastEvent: map[string]time.Time{},
		lastCron:  map[string]time.Time{},
		waiting:   map[string]*event.Event{},
		armedAt:   cfg.Now(),
	}

	maps.Copy(r.lastCron, cfg.LastCron)

	sub, err := b.Subscribe(">", 256)
	if err != nil {
		return err
	}
	go func() {
		defer sub.Cancel()
		for {
			select {
			case <-ctx.Done():
				return
			case ev, ok := <-sub.C:
				if !ok {
					return
				}
				r.onEvent(ctx, ev)
			}
		}
	}()
	go func() {
		t := time.NewTicker(cfg.Tick)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				r.onTick(ctx)
			}
		}
	}()
	return nil
}

type triggerRunner struct {
	store workflowapi.Store
	cfg   RunnerConfig
	fire  FireFunc
	bus   *bus.Bus // may be nil; used only to journal a contained panic

	// The event goroutine alone uses these.
	wakes   bus.Wakes
	waiting map[string]*event.Event // workflow id → what it is started for when all goes on

	mu        sync.Mutex
	lastEvent map[string]time.Time // workflow id → last event-fire
	lastCron  map[string]time.Time // workflow id → last fire by the clock
	armedAt   time.Time
}

// safeFire runs one triggered workflow behind a panic firewall (WF-001).
//
// A fired workflow executes arbitrary third-party code — plugin subprocesses,
// MCP servers, scripts — through nodes this package never sees. Every fire is
// dispatched with a bare `go`, so no caller above can recover it: one bad node
// took the whole daemon down.
//
// Containment belongs HERE, not in each FireFunc, because the runner is what
// spawns the goroutine. Wrapping at the dispatch point gives every caller of
// StartTriggers the guarantee — the daemon's wfFire closure and any future one.
//
// kernel/standing, kernel/cadence, kernel/pulse and kernel/agent all already do
// this; the standing-order FireFunc carries an eight-line comment explaining
// this exact hazard. kernel/workflow was the gap.
func (r *triggerRunner) safeFire(ctx context.Context, wf Workflow, payload map[string]any, t Trigger) {
	defer func() {
		rec := recover()
		if rec == nil {
			return
		}
		fmt.Fprintf(os.Stderr, "workflow %q (%s) panicked: %v\n", wf.Name, wf.ID, rec)
		if r.bus == nil {
			return
		}
		_, _ = r.bus.Publish(event.Spec{
			Subject: "workflow." + wf.ID,
			Kind:    event.KindWorkflowPanic,
			Actor:   "workflow",
			Payload: map[string]any{
				"id":     wf.ID,
				"name":   wf.Name,
				"reason": t.Reason,
				"panic":  fmt.Sprintf("%v", rec),
			},
		})
	}()
	r.fire(ctx, wf, payload, t)
}

func (r *triggerRunner) paused() bool { return r.cfg.Paused != nil && r.cfg.Paused() }

// onEvent matches one journal event against every enabled event trigger.
func (r *triggerRunner) onEvent(ctx context.Context, ev *event.Event) {
	r.wakes.Learn(ev)
	paused := r.paused()
	workflows := r.store.List()
	if !paused && len(r.waiting) > 0 { // going on is an event itself
		for _, w := range workflows {
			if held := r.waiting[w.ID]; held != nil {
				r.wake(ctx, w, held, false)
			}
		}
		clear(r.waiting)
	}
	// A workflow run's own events must never become trigger fuel — the
	// feedback loop would be immediate. Validation refuses workflow.*
	// subjects too; this is the second layer.
	if strings.HasPrefix(ev.Subject, "workflow.") || r.wakes.StoppedByHalt(ev, paused) {
		return
	}
	for _, w := range workflows {
		r.wake(ctx, w, ev, paused)
	}
}

// wake starts w if it asks for ev, or lets it wait.
func (r *triggerRunner) wake(ctx context.Context, w Workflow, ev *event.Event, paused bool) {
	spec := w.TriggerSpec()
	if !w.Enabled || spec.Kind != "event" {
		return
	}
	name, fits := bus.MatchEvent(spec.Subject, ev)
	if !fits || r.wakes.LedTo(w.ID, ev.CorrelationID) {
		return
	}
	now := r.cfg.Now()
	r.mu.Lock()
	early := now.Sub(r.lastEvent[w.ID]) < r.cfg.EventCooldown
	if !early && !paused {
		r.lastEvent[w.ID] = now
	}
	r.mu.Unlock()
	if early {
		return
	}
	if paused {
		r.waiting[w.ID] = ev
		return
	}

	payload := map[string]any{
		"kind":    "event",
		"subject": ev.Subject,
		"event":   string(ev.Kind),
	}
	if ev.CorrelationID != "" {
		payload["run"] = ev.CorrelationID
	}
	if len(ev.Payload) > 0 {
		var body any
		if err := json.Unmarshal(ev.Payload, &body); err == nil {
			payload["data"] = body
		}
	}
	go r.safeFire(bus.WithCause(ctx, ev.CorrelationID), w, payload, Trigger{Source: "event", Subject: name, Reason: "event " + name})
}

// onTick starts the workflows whose time has come.
func (r *triggerRunner) onTick(ctx context.Context) {
	if r.paused() {
		return
	}
	now := r.cfg.Now().Round(0) // the time on the wall, which can be set back
	for _, w := range r.store.List() {
		spec := w.TriggerSpec()
		if !w.Enabled || spec.Kind != "cron" {
			continue
		}
		r.mu.Lock()
		reason := cronDue(spec, r.since(w, now), now)
		if reason != "" {
			r.lastCron[w.ID] = now
		}
		r.mu.Unlock()
		if reason != "" {
			go r.safeFire(ctx, w, map[string]any{"kind": "cron", "fired_at": now.Format(time.RFC3339)}, Trigger{Source: "cron", Reason: reason})
		}
	}
}

// since is the time from which the clock of w counts: its last run by the clock, or later,
// when it was saved or enabled. The caller holds mu.
func (r *triggerRunner) since(w Workflow, now time.Time) time.Time {
	from := time.UnixMilli(w.UpdatedMS)
	if from.After(now) { // the clock was set back
		if r.armedAt.Round(0).After(now) {
			r.armedAt = now
		}
		from = r.armedAt
	}
	last := r.lastCron[w.ID]
	if last.After(now) {
		last = now
		r.lastCron[w.ID] = now
	}
	if w.TriggerSpec().DailyAt != "" {
		from = from.Add(-time.Minute) // saved in the very minute it is for
	}
	if last.After(from) {
		return last
	}
	return from
}

// cronDue returns why a workflow that counts from since is to start now, or "".
func cronDue(spec TriggerConfig, since, now time.Time) string {
	if spec.IntervalSec > 0 {
		if now.Sub(since) >= time.Duration(spec.IntervalSec)*time.Second {
			return "cron interval"
		}
		return ""
	}
	at, err := time.Parse("15:04", spec.DailyAt)
	if err != nil {
		return ""
	}
	y, m, d := now.Date()
	due := time.Date(y, m, d, at.Hour(), at.Minute(), 0, 0, now.Location())
	if due.After(now) {
		due = time.Date(y, m, d-1, at.Hour(), at.Minute(), 0, 0, now.Location())
	}
	if since.Before(due) {
		return "cron daily " + spec.DailyAt
	}
	return ""
}
