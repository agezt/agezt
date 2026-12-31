// SPDX-License-Identifier: MIT

package standing_test

import (
	"context"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/standing"
)

// An event that came while everything was stopped started a run that was refused, and used
// the cooldown up, too.
func TestAnEventThatComesWhileEverythingIsStoppedStartsItsOrderAfterwards(t *testing.T) {
	b := newBus(t)
	s, _ := standing.Open(t.TempDir())
	for _, subject := range []string{"github.push", "task.failed"} {
		if _, err := s.Add(standing.Order{Name: "on " + subject, Triggers: []standing.Trigger{{Type: standing.TriggerEvent, Subject: subject}}}); err != nil {
			t.Fatal(err)
		}
	}
	rec := &fireRec{}
	var stopped atomic.Bool
	stopped.Store(true)
	standing.StartRunner(context.Background(), b, s, standing.RunnerConfig{Paused: stopped.Load}, rec.fn)
	for _, commit := range []string{"a", "b"} {
		_, _ = b.Publish(event.Spec{Subject: "github.push", Kind: event.KindInfo, Actor: "x", Payload: map[string]any{"commit": commit}})
	}
	// The stop itself ends runs. That is no work for afterwards.
	_, _ = b.Publish(event.Spec{Subject: "agent.run", Kind: event.KindTaskFailed, Actor: "x", CorrelationID: "run-1", Payload: map[string]any{"reason": "canceled"}})
	time.Sleep(100 * time.Millisecond)
	if rec.count() != 0 {
		t.Fatalf("%d runs while everything is stopped", rec.count())
	}
	stopped.Store(false)
	_, _ = b.Publish(event.Spec{Subject: "kernel.resume", Kind: event.KindResume, Actor: "kernel"})
	if !waitFor(t, func() bool { return rec.count() > 0 }) {
		t.Fatal("the event was lost")
	}
	time.Sleep(100 * time.Millisecond)
	if rec.count() != 1 || rec.lastPayload["commit"] != "b" {
		t.Errorf("%d runs, the last for %v; want one for the last commit", rec.count(), rec.lastPayload)
	}
}
