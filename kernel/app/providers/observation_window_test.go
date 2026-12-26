// SPDX-License-Identifier: MIT

package providers

import (
	"math"
	"testing"
	"time"
)

// A window longer than all of time means "from the start", not a moment in the future.
func TestObservationWindowNeverWrapsAround(t *testing.T) {
	for _, since := range []float64{math.NaN(), math.Inf(1), -1, 0, 1e300, math.MaxInt64} {
		if in := observationWindow(since); in.CutoffMS != 0 || in.WindowMS < 0 {
			t.Errorf("observationWindow(%v) = %+v", since, in)
		}
	}
	now := time.Now().UnixMilli()
	if in := observationWindow(10_000); in.WindowMS != 10_000 || in.CutoffMS < now-10_000 || in.CutoffMS > now {
		t.Errorf("ten seconds: %+v at %d", in, now)
	}
}
