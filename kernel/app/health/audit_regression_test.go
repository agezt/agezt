// SPDX-License-Identifier: MIT

package health

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/platform/journalview"
)

type auditEmptyEvents struct{}

func (auditEmptyEvents) Range(func(*event.Event) error) error                        { return nil }
func (auditEmptyEvents) RangeBackAny([]string, int64, func(*event.Event) bool) error { return nil }

// TestRepair_IncompleteOrNoopRemainsWarn verifies F19: Repair does not report
// StatusOK when fewer than all targets were paused/quieted.
func TestRepair_IncompleteOrNoopRemainsWarn(t *testing.T) {
	sched := Repair(context.Background(), func(_ context.Context, op string, _ map[string]any) (map[string]any, error) {
		switch op {
		case opapi.ScheduleList:
			return map[string]any{
				"status":    map[string]any{"resident": true},
				"schedules": []any{map[string]any{"id": "s1", "enabled": true, "frequency_warning": "too frequent"}},
			}, nil
		case opapi.ScheduleEnable:
			return map[string]any{"updated": false}, nil
		default:
			return nil, nil
		}
	}, []Check{Warn("schedules", "1 schedule fires too often", "pause it")})
	if sched[0].Status != StatusWarn {
		t.Fatalf("no-op schedule repair status = %s, want WARN", sched[0].Status)
	}

	standing := Repair(context.Background(), func(_ context.Context, op string, _ map[string]any) (map[string]any, error) {
		switch op {
		case opapi.StandingList:
			return map[string]any{
				"orders": []any{map[string]any{"id": "o1", "enabled": true, "frequency_warning": "too frequent"}},
			}, nil
		case opapi.StandingSetEnabled:
			return map[string]any{}, nil
		default:
			return nil, nil
		}
	}, []Check{Warn("standing", "1 standing order fires too often", "pause it")})
	if standing[0].Status != StatusWarn {
		t.Fatalf("no-op standing repair status = %s, want WARN", standing[0].Status)
	}
}

// TestServiceChecks_ClonesSliceForCoalescedCallers verifies F20: concurrent
// callers sharing a run receive independent Checks slices.
func TestServiceChecks_ClonesSliceForCoalescedCallers(t *testing.T) {
	s := New(Ports{
		Journal:       func() journalview.Reader { return auditEmptyEvents{} },
		Profiles:      func() []agentapi.Profile { return nil },
		HasProvider:   func() bool { return true },
		ModelWarnings: func(string) ([]string, bool) { return nil, true },
	})
	entered := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once
	var calls atomic.Int32
	call := func(ctx context.Context, _ string, _ map[string]any) (map[string]any, error) {
		if calls.Add(1) == 1 {
			once.Do(func() { close(entered) })
			<-release
		}
		return map[string]any{}, nil
	}

	var out1, out2 Output
	d1, d2 := make(chan struct{}), make(chan struct{})
	go func() { defer close(d1); out1, _ = s.Checks(context.Background(), call) }()
	<-entered
	go func() { defer close(d2); out2, _ = s.Checks(context.Background(), call) }()
	close(release)
	<-d1
	<-d2

	orig := out2.Checks[0].Status
	out1.Checks[0].Status = StatusFail
	if out2.Checks[0].Status != orig {
		t.Fatalf("out2 mutated by out1: got %s want %s", out2.Checks[0].Status, orig)
	}
}

// TestServiceChecks_PreCanceledContextDoesNotRun verifies F21: an
// already-canceled context returns ctx.Err() without spawning a sweep.
func TestServiceChecks_PreCanceledContextDoesNotRun(t *testing.T) {
	s := New(Ports{
		Profiles:      func() []agentapi.Profile { return nil },
		HasProvider:   func() bool { return true },
		ModelWarnings: func(string) ([]string, bool) { return nil, true },
	})
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	var calls atomic.Int32
	_, err := s.Checks(ctx, func(context.Context, string, map[string]any) (map[string]any, error) {
		calls.Add(1)
		return map[string]any{}, nil
	})
	if !errors.Is(err, context.Canceled) || calls.Load() != 0 {
		t.Fatalf("pre-canceled Checks = (err=%v, calls=%d), want (context.Canceled, 0)", err, calls.Load())
	}
}

// TestServiceChecks_NilJournalDoesNotPanic verifies F31: a nil Ports.Journal or
// nil Reader returned by Ports.Journal() reports unchecked warnings instead of
// panicking in a background goroutine.
func TestServiceChecks_NilJournalDoesNotPanic(t *testing.T) {
	call := func(context.Context, string, map[string]any) (map[string]any, error) {
		return map[string]any{}, nil
	}
	for _, fn := range []func() journalview.Reader{nil, func() journalview.Reader { return nil }} {
		s := New(Ports{
			Journal:       fn,
			Profiles:      func() []agentapi.Profile { return nil },
			HasProvider:   func() bool { return true },
			ModelWarnings: func(string) ([]string, bool) { return nil, true },
		})
		out, err := s.Checks(context.Background(), call)
		if err != nil || len(out.Checks) == 0 {
			t.Fatalf("nil journal Checks = (len=%d, err=%v), want checks with nil error", len(out.Checks), err)
		}
	}
}

// TestGuardianQuietPatch_CanonicalizesWarnAndDoesNotMutateToolDeny verifies F32.
func TestGuardianQuietPatch_CanonicalizesWarnAndDoesNotMutateToolDeny(t *testing.T) {
	backing := make([]any, 1, 4)
	backing[0] = "shell"
	patch := guardianQuietPatch(map[string]any{
		"slug":         "g1",
		"tool_deny":    backing,
		"noise_policy": map[string]any{"min_notify_severity": "warn"},
	})
	np, _ := patch["noise_policy"].(map[string]any)
	if got := text(np["min_notify_severity"]); got != "warning" {
		t.Fatalf("min_notify_severity = %q, want warning", got)
	}
	if backing[:2][1] != nil {
		t.Fatalf("caller tool_deny backing array was mutated: %v", backing[:2])
	}
}
