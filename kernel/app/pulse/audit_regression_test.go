// SPDX-License-Identifier: MIT

package pulse

import (
	"context"
	"testing"
	"time"
)

type auditPulseCtrl struct{ Controller }

func (auditPulseCtrl) SetCadence(d time.Duration) time.Duration { return d }

func TestControlsCadence_RejectsOverflowingSeconds(t *testing.T) {
	c := NewControls(auditPulseCtrl{}, nil, func(string, string) error { return nil })
	if _, err := c.Cadence(context.Background(), CadenceInput{Seconds: 1e10}); err == nil {
		t.Fatal("expected overflowing Seconds to be rejected")
	}
}
