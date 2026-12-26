// SPDX-License-Identifier: MIT

package standing

import (
	"context"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/contract/standingapi"
)

// cronTickInterval is how often the cron ticker wakes. Sub-minute so every
// matching minute is caught; per-order per-minute dedup makes the extra ticks
// harmless.
const cronTickInterval = 30 * time.Second

// minuteStamp identifies the minute t falls in, for once-per-minute dedup.
func minuteStamp(t time.Time) int64 { return t.Unix() / 60 }

// tickCron fires every enabled cron-triggered order whose schedule matches t, at
// most once per matching minute (tracked in lastFired). Returns the ids fired —
// used by tests; the daemon ignores the return. fire is dispatched on its own
// goroutine so a long run never stalls the ticker.
func tickCron(ctx context.Context, store *Store, t time.Time, lastFired map[string]int64, fire FireFunc) []string {
	// Shutdown gate: a select with both ctx.Done() and tk.C ready picks a case at
	// random, so a tick can be chosen after cancellation has begun. Without this
	// check that tick would launch fresh order goroutines during teardown (racing
	// stores being closed, briefs sent post-shutdown). Fire nothing once ctx is done.
	if ctx.Err() != nil {
		return nil
	}
	stamp := minuteStamp(t)
	var fired []string
	orders := store.List()
	for _, o := range orders {
		if !o.Enabled {
			continue
		}
		for _, tr := range o.Triggers {
			if tr.Type != TriggerCron || !matchesCron(tr.Schedule, t) {
				continue
			}
			if lastFired[o.ID] == stamp {
				continue // already fired this minute
			}
			lastFired[o.ID] = stamp
			ord := o
			sched := tr.Schedule
			go fire(ctx, ord, "cron:"+sched, nil)
			fired = append(fired, o.ID)
			break
		}
	}
	pruneToLive(lastFired, orders) // bound the dedup map to live orders
	return fired
}

// StartCron drives cron-triggered standing orders (SPEC-16 §4): a background
// ticker fires each enabled order whose cron schedule matches the current minute.
// now is injectable for tests (nil → time.Now). Returns false when it can't start
// (nil store/fire). The goroutine stops on ctx cancellation; a panic is recovered.
func StartCron(ctx context.Context, store *Store, now func() time.Time, fire FireFunc) bool {
	if store == nil || fire == nil {
		return false
	}
	if now == nil {
		now = time.Now
	}
	fire = safeFire(fire) // contain a panicking order to its own goroutine
	lastFired := map[string]int64{}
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
				tickCron(ctx, store, now(), lastFired, fire)
			}
		}
	}()
	return true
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
