// SPDX-License-Identifier: MIT

package journal

import (
	"context"
	"encoding/json"
	"slices"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
	corejournal "github.com/agezt/agezt/kernel/journal"
)

func TestAlertsAreTheWeeksProblemsNewestFirst(t *testing.T) {
	j, err := corejournal.Open(t.TempDir(), corejournal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer j.Close()
	add := func(kind event.Kind, subject string, payload map[string]any) {
		t.Helper()
		if _, err := j.Append(event.Spec{Kind: kind, Subject: subject, Actor: "t", Payload: payload}); err != nil {
			t.Fatal(err)
		}
	}
	add(event.KindTaskFailed, "one", map[string]any{"reason": "x"})
	add(event.KindTaskFailed, "no: somebody stopped it", map[string]any{"reason": "canceled"})
	add(event.KindTaskCompleted, "no: went well", map[string]any{"answer": "task.failed"})
	add(event.KindObserverDelta, "no: only informs", map[string]any{"hints": map[string]any{"severity": "low"}})
	add(event.KindObserverDelta, "two", map[string]any{"hints": map[string]any{"severity": "critical"}})
	add(event.KindBriefingSent, "no: a digest", map[string]any{"disposition": "digest"})
	add(event.KindAnomalyDetected, "doctor.auto_repair", map[string]any{"phase": "repaired"})
	add(event.KindAnomalyDetected, "doctor.auto_repair", map[string]any{"phase": "resolution_failed"})
	add(event.KindAnomalyDetected, "run.resume.quarantined", map[string]any{"reason": "its agent is gone"})
	add(event.KindHalt, "no: a normal stop", map[string]any{"shutdown": true})
	add(event.KindChannelError, "four", map[string]any{"channel": "telegram"})

	subjects := func(now time.Time) (out []string, more bool) {
		t.Helper()
		got, err := New(j, nil, func() time.Time { return now }).Alerts(context.Background(), opapi.JournalReadRequest{})
		if err != nil {
			t.Fatal(err)
		}
		for _, e := range got.Events {
			out = append(out, e.Subject)
		}
		return out, got.More
	}
	want := []string{"four", "run.resume.quarantined", "doctor.auto_repair", "two", "one"}
	if got, more := subjects(time.Now()); !slices.Equal(got, want) || more {
		t.Errorf("alerts %q (more %v), want %q", got, more, want)
	}
	if got, _ := subjects(time.Now().Add(8 * 24 * time.Hour)); len(got) != 0 {
		t.Errorf("a week later: %q", got)
	}
	for range maxPerKind + 1 {
		add(event.KindRateLimited, "again", nil)
	}
	if got, more := subjects(time.Now()); len(got) != maxPerKind+len(want) || !more || got[0] != "again" || got[len(got)-1] != "one" {
		t.Errorf("%d alerts, more %v", len(got), more)
	}
}

func TestNoAlertsIsAnEmptyList(t *testing.T) {
	out, err := New(&fakeJournal{}, nil, time.Now).Alerts(context.Background(), opapi.JournalReadRequest{})
	if raw, _ := json.Marshal(out); err != nil || string(raw) != `{"events":[],"more":false}` {
		t.Errorf("%s, %v", raw, err)
	}
}
