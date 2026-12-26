// SPDX-License-Identifier: MIT

package schedule

import (
	"context"

	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
)

// lastFired is a schedule's latest firing and the run it started.
type lastFired struct {
	run string
	ts  int64
}

var lastFirings = journal.Fold[map[string]lastFired]{
	Name: "schedule.last", Kinds: []event.Kind{event.KindScheduleFired},
	New: func() map[string]lastFired { return map[string]lastFired{} },
	Add: func(latest map[string]lastFired, e *event.Event) {
		id := extractScheduleFired(e.Payload).ScheduleID
		if id == "" {
			return
		}
		if cur, ok := latest[id]; ok && cur.ts >= e.TSUnixMS {
			return // already have a newer (or same-ms) firing for this schedule
		}
		latest[id] = lastFired{e.CorrelationID, e.TSUnixMS}
	},
}

func (s *FiringService) Latest(_ context.Context) (map[string]LastFiring, error) {
	runs, err := s.runs()
	if err != nil {
		return nil, err
	}
	latest := map[string]LastFiring{}
	err = journal.Follow(s.journal, lastFirings, "", func(last map[string]lastFired) {
		for id, f := range last {
			run := runs[f.run]
			lf := LastFiring{FiredMS: f.ts, Status: firingRunStatus(run)}
			if lf.Status == "failed" {
				lf.Reason, lf.Error = run.FailReason, run.FailError
			}
			latest[id] = lf
		}
	})
	if err != nil {
		return nil, err
	}
	return latest, nil
}
