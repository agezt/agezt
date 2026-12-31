// SPDX-License-Identifier: MIT

package standing

import (
	"context"
	"sync/atomic"
	"testing"
	"time"
)

func TestAMissedTimeIsMadeUpForOnce(t *testing.T) {
	day := func(d, h, m int) time.Time { return time.Date(2026, 6, d, h, m, 0, 0, time.UTC) }
	order := Order{ID: "a", UpdatedMS: day(1, 0, 0).UnixMilli(), Triggers: []Trigger{{Type: TriggerCron, Schedule: "0 9 * * *"}}}
	monday := order
	monday.Triggers = []Trigger{{Type: TriggerCron, Schedule: "0 9 * * 1"}}
	monthly := order
	monthly.Triggers = []Trigger{{Type: TriggerCron, Schedule: "0 9 2 * *"}}
	fresh := order
	fresh.UpdatedMS = day(8, 10, 0).UnixMilli()
	for name, tc := range map[string]struct {
		o        Order
		seen, at time.Time
		want     bool
	}{
		"on time":                          {order, day(8, 8, 59), day(8, 9, 0), true},
		"same minute again":                {order, day(8, 9, 0), day(8, 9, 0), false},
		"asleep at nine":                   {order, day(8, 8, 0), day(8, 11, 30), true},
		"asleep, but not over nine":        {order, day(8, 9, 30), day(8, 23, 0), false},
		"weekly, off since the day before": {monday, day(7, 20, 0), day(10, 12, 0), true}, // 8 June 2026 is a Monday
		"off for too long":                 {monthly, day(1, 9, 0), day(20, 12, 0), false},
		"made after nine":                  {fresh, time.Time{}, day(8, 11, 0), false},
		"clock set back":                   {order, day(28, 0, 0), day(8, 9, 0), true},
		"clock set back, not nine":         {order, day(28, 0, 0), day(8, 12, 0), false},
	} {
		seen := int64(0)
		if !tc.seen.IsZero() {
			seen = minuteStamp(tc.seen)
		}
		if got := missedCron(tc.o, seen, tc.at) != ""; got != tc.want {
			t.Errorf("%s: fires %v, want %v", name, got, tc.want)
		}
	}
}

func TestAnOrderIsNotStartedBesideItself(t *testing.T) {
	var runs atomic.Int32
	var clock atomic.Int64
	started, end := make(chan bool), make(chan bool)
	fire := oneAtATime(func() time.Time { return time.Unix(clock.Load(), 0) }, func(context.Context, Order, string, map[string]any) {
		runs.Add(1)
		started <- true
		<-end
	})
	go fire(context.Background(), Order{ID: "a"}, "cron:x", nil)
	<-started
	fire(context.Background(), Order{ID: "a"}, "cron:x", nil) // returns at once
	go fire(context.Background(), Order{ID: "b"}, "cron:x", nil)
	<-started
	if runs.Load() != 2 {
		t.Errorf("%d runs, want one of each order", runs.Load())
	}
	clock.Store(int64(StuckAfter / time.Second)) // the first never came back
	go fire(context.Background(), Order{ID: "a"}, "cron:x", nil)
	<-started
	close(end)
}

func TestATimeThatComesWhileAnOrderIsHeldIsMadeUpFor(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	day := time.Date(2026, 6, 2, 12, 0, 0, 0, time.Local)
	o, err := s.Add(Order{Name: "nine", Enabled: true, Triggers: []Trigger{{Type: TriggerCron, Schedule: "0 9 * * *"}}, Plan: "p"})
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]int64{o.ID: minuteStamp(day.Add(-27 * time.Hour))}
	held := true
	tick := func(at time.Time) int {
		return len(tickCron(context.Background(), s, at, seen, func(string) bool { return held }, func(context.Context, Order, string, map[string]any) {}))
	}
	if tick(day) != 0 {
		t.Error("it was started while it is held")
	}
	held = false
	if tick(day.Add(time.Minute)) != 1 {
		t.Error("the time was lost")
	}
}
