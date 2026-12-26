// SPDX-License-Identifier: MIT

package lifecycle

import (
	"testing"
	"time"
)

func TestDrainAndHalt_ReportsInFlightRunsAfterHaltClearsEntries(t *testing.T) {
	m, reg, _ := newFixture()
	reg.Lock()
	reg.Register("r1", func() {})
	reg.Unlock()
	reg.Add(1)

	if timedOut, active := m.DrainAndHalt(0); timedOut || active != 1 {
		t.Fatalf("DrainAndHalt(0) = (%v, %d), want (false, 1)", timedOut, active)
	}
	if timedOut, active := m.DrainAndHalt(10 * time.Millisecond); !timedOut || active != 1 {
		t.Fatalf("DrainAndHalt(10ms) = (%v, %d), want (true, 1)", timedOut, active)
	}
	reg.Done()
	if timedOut, active := m.DrainAndHalt(10 * time.Millisecond); timedOut || active != 0 {
		t.Fatalf("settled DrainAndHalt(10ms) = (%v, %d), want (false, 0)", timedOut, active)
	}
}
