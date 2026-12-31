// SPDX-License-Identifier: MIT

package cadence

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestWhatComesDueWhileEverythingIsStoppedRunsAfterwards(t *testing.T) {
	s := mustStore(t)
	base := time.Date(2026, 5, 30, 0, 0, 0, 0, time.UTC)
	if _, err := s.AddOnce("remind me", base.Add(time.Hour), "", SourceOperator, base); err != nil {
		t.Fatal(err)
	}
	rec := &recorder{}
	e := NewEngine(s, rec.run, 0, nil)
	stopped := true
	e.Paused = func() bool { return stopped }
	e.fireDue(context.Background(), base.Add(2*time.Hour))
	if e.RunningCount() != 0 || len(s.List()) != 1 {
		t.Fatal("it was used up while everything was stopped")
	}
	stopped = false
	e.fireDue(context.Background(), base.Add(3*time.Hour))
	waitCount(t, rec, 1)
}

func TestAClockThatWasAheadDoesNotSilenceASchedule(t *testing.T) {
	s := mustStore(t)
	now := time.Date(2026, 5, 30, 12, 0, 0, 0, time.UTC)
	ahead := now.AddDate(3, 0, 0)
	hourly, _ := s.Add("hourly", time.Hour, "", SourceOperator, ahead)
	daily, _ := s.AddDaily("daily", 9*60, 0, "", "", SourceOperator, ahead)
	once, _ := s.AddOnce("once", ahead.Add(time.Hour), "", SourceOperator, ahead)
	if due := s.Due(now); len(due) != 0 {
		t.Fatalf("due: %v", due)
	}
	for _, tc := range []struct {
		id   string
		want time.Time
	}{{hourly.ID, now.Add(time.Hour)}, {daily.ID, now.Add(21 * time.Hour)}, {once.ID, ahead.Add(time.Hour)}} {
		if got, _ := s.Get(tc.id); got.NextRunUnix != tc.want.Unix() {
			t.Errorf("%s runs next at %v, want %v", got.Intent, time.Unix(got.NextRunUnix, 0).UTC(), tc.want)
		}
	}
}

// A one-shot that was refused or cut off because AGEZT stops was removed as if it had run.
func TestAOneShotThatDidNotEndStays(t *testing.T) {
	s := mustStore(t)
	base := time.Date(2026, 5, 30, 0, 0, 0, 0, time.UTC)
	ent, err := s.AddOnce("remind me", base.Add(time.Hour), "", SourceOperator, base)
	if err != nil {
		t.Fatal(err)
	}
	stops, fails := errors.New("everything stops"), errors.New("it failed")
	answer := stops
	e := NewEngine(s, func(context.Context, string, string, string) error { return answer }, 0, nil)
	e.Unfinished = func(err error) bool { return errors.Is(err, stops) }
	e.fireOne(context.Background(), ent)
	if len(s.List()) != 1 {
		t.Fatal("it is gone, though it did not run")
	}
	answer = fails
	e.fireOne(context.Background(), ent)
	if len(s.List()) != 0 {
		t.Error("one that failed stays for ever")
	}
}
