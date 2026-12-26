// SPDX-License-Identifier: MIT

package shell

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/wardenapi"
)

type auditWarden struct {
	gotTimeout time.Duration
}

func (w *auditWarden) Run(_ context.Context, spec wardenapi.Spec) (*wardenapi.Result, error) {
	w.gotTimeout = spec.Limits.Timeout
	return &wardenapi.Result{ExitCode: 0, Stdout: []byte("ok")}, nil
}

func (w *auditWarden) EffectiveProfile(p wardenapi.Profile) wardenapi.Profile { return p }

func TestShell_TimeoutMSMayExceedTheDefaultButNeverOverflows(t *testing.T) {
	w := &auditWarden{}
	tool := NewWithWarden(w)

	for ms, want := range map[int64]time.Duration{
		600_000:             10 * time.Minute, // a long build
		100:                 100 * time.Millisecond,
		9223372036855:       9223372036854 * time.Millisecond,
		9223372036854775807: 9223372036854 * time.Millisecond,
	} {
		raw, _ := json.Marshal(map[string]any{"command": "echo hi", "timeout_ms": ms})
		if _, err := tool.Invoke(context.Background(), raw); err != nil {
			t.Fatalf("Invoke(%d): %v", ms, err)
		}
		if w.gotTimeout != want {
			t.Errorf("timeout_ms=%d gave %v, want %v", ms, w.gotTimeout, want)
		}
	}
}
