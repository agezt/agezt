// SPDX-License-Identifier: MIT

package standing

import (
	"context"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/contract/standingapi"
)

// cronTickInterval is how often the cron ticker wakes. Sub-minute so every
// matching minute is caught; per-order per-minute dedup makes the extra ticks
// harmless.
const cronTickInterval = 30 * time.Second

// minuteStamp identifies the minute t falls in, for once-per-minute dedup.
func minuteStamp(t time.Time) int64 { return t.Unix() / 60 }

// cronLookBack bounds how late a missed time is still made up for: a weekly order that a
// computer slept through still runs that week.
const cronLookBack = 7 * 24 * time.Hour

// tickCron fires every enabled cron-triggered order whose schedule matched a minute since
// it was last looked at, up to t, and once however many there were: a computer that was
// asleep or off at nine does the nine o'clock order when it is back. seen holds the last
// minute looked at for each order. Returns the ids fired — used by tests; the daemon ignores
// the return. fire is dispatched on its own goroutine so a long run never stalls the ticker.
func tickCron(ctx context.Context, store *Store, t time.Time, seen map[string]int64, fire FireFunc) []string {
	// Shutdown gate: a select with both ctx.Done() and tk.C ready picks a case at
	// random, so a tick can be chosen after cancellation has begun. Without this
	// check that tick would launch fresh order goroutines during teardown (racing
	// stores being closed, briefs sent post-shutdown). Fire nothing once ctx is done.
	if ctx.Err() != nil {
		return nil
	}
	var fired []string
	orders := store.List()
	for _, o := range orders {
		if !o.Enabled {
			continue
		}
		if sched := missedCron(o, seen[o.ID], t); sched != "" {
			go fire(ctx, o, "cron:"+sched, nil)
			fired = append(fired, o.ID)
		}
		seen[o.ID] = minuteStamp(t)
	}
	pruneToLive(seen, orders) // bound the dedup map to live orders
	return fired
}

// missedCron returns the schedule of o that last matched after the minute seen, up to t.
// What was before the order was made, changed or resumed does not count.
func missedCron(o Order, seen int64, t time.Time) string {
	now := minuteStamp(t)
	if since := o.UpdatedMS/60_000 - 1; since < now {
		seen = max(seen, since)
	}
	if seen > now {
		seen = now - 1 // the clock was set back
	}
	seen = max(seen, now-int64(cronLookBack/time.Minute))
	for back := range now - seen {
		at := t.Add(-time.Duration(back) * time.Minute)
		for _, tr := range o.Triggers {
			if tr.Type == TriggerCron && matchesCron(tr.Schedule, at) {
				return tr.Schedule
			}
		}
	}
	return ""
}

// CronConfig says how StartCron works. The zero value is fine.
type CronConfig struct {
	Now func() time.Time // nil → time.Now
	// LastFired says when a time last fired each order, by its id (LastCron). Without it an
	// order may run once more right after a restart.
	LastFired map[string]time.Time
	// Paused holds every order back while it is true. What comes due meanwhile runs once
	// afterwards.
	Paused func() bool
	// Working holds the orders that are at work already, from before the start.
	Working *Working
}

// StartCron drives cron-triggered standing orders (SPEC-16 §4): a background
// ticker fires each enabled order whose cron schedule matches the current minute, or one
// that was missed. An order that is still at work is not started again beside itself.
// Returns false when it can't start (nil store/fire). The goroutine stops on ctx
// cancellation; a panic is recovered.
func StartCron(ctx context.Context, store *Store, cfg CronConfig, fire FireFunc) bool {
	if store == nil || fire == nil {
		return false
	}
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	working := cfg.Working
	if working == nil {
		working = &Working{}
	}
	fire = oneAtATime(working, now, safeFire(fire)) // safeFire contains a panicking order to its own goroutine
	seen := map[string]int64{}
	for id, at := range cfg.LastFired {
		seen[id] = minuteStamp(at)
	}
	go func() {
		defer func() { _ = recover() }()
		tk := time.NewTicker(cronTickInterval)
		defer tk.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tk.C:
				if ctx.Err() != nil {
					return
				}
				if cfg.Paused == nil || !cfg.Paused() {
					tickCron(ctx, store, now(), seen, fire)
				}
			}
		}
	}()
	return true
}

// stuckAfter is when an order that never came back no longer keeps the next one from
// starting. A run has no time limit of its own unless the owner set one.
const stuckAfter = 12 * time.Hour

// Working knows which orders are at work. The zero value is ready.
type Working struct {
	mu    sync.Mutex
	since map[string]time.Time
}

// Hold marks an order as at work since start, and reports false when it already was. The boot
// uses it for an order whose run a restart cut off and that goes on. Call Release after.
func (w *Working) Hold(id string, start time.Time) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	if last, busy := w.since[id]; busy && start.Sub(last) < stuckAfter {
		return false
	}
	if w.since == nil {
		w.since = map[string]time.Time{}
	}
	w.since[id] = start
	return true
}

// Release ends the Hold that began at start.
func (w *Working) Release(id string, start time.Time) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.since[id].Equal(start) {
		delete(w.since, id)
	}
}

// oneAtATime leaves out a firing of an order that is still at work from the one before.
func oneAtATime(w *Working, now func() time.Time, fire FireFunc) FireFunc {
	return func(ctx context.Context, o Order, subject string, payload map[string]any) {
		start := now()
		if !w.Hold(o.ID, start) {
			return
		}
		defer w.Release(o.ID, start)
		fire(ctx, o, subject, payload)
	}
}

// matchesCron reports whether t satisfies a standard 5-field cron expression
// (minute hour day-of-month month day-of-week). It is a stdlib-only matcher — no
// dependency — supporting the usual grammar per field: `*`, a single value, a
// range `a-b`, a step `*/n` or `a-b/n`, and comma lists of those. Day-of-week
// accepts 0 or 7 for Sunday. Per cron convention, when BOTH day-of-month and
// day-of-week are restricted (neither is `*`) the day matches if EITHER does.
//
// A malformed expression never matches (returns false) rather than erroring, so
// a bad standing-order cron simply never fires instead of crashing the ticker.
func matchesCron(spec string, t time.Time) bool {
	c, err := standingapi.ParseCron(spec)
	if err != nil {
		return false
	}
	min, hour, dom, mon, dow := c[0], c[1], c[2], c[3], c[4]
	if !min[t.Minute()] || !hour[t.Hour()] || !mon[int(t.Month())] {
		return false
	}
	// Day match: cron's dom/dow OR-when-both-restricted rule.
	wd := int(t.Weekday()) // 0=Sunday
	domMatch := dom[t.Day()]
	dowMatch := dow[wd] || (wd == 0 && dow[7]) || (wd == 7 && dow[0])
	fields := strings.Fields(spec)
	domRestricted, dowRestricted := fields[2] != "*", fields[4] != "*"
	switch {
	case domRestricted && dowRestricted:
		return domMatch || dowMatch
	case domRestricted:
		return domMatch
	case dowRestricted:
		return dowMatch
	default:
		return true // both wild
	}
}
