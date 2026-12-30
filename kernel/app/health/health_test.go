// SPDX-License-Identifier: MIT

package health

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/platform/filestore"
	"github.com/agezt/agezt/kernel/platform/journalview"
)

type noEvents struct{}

func (noEvents) Range(func(*event.Event) error) error { return nil }

func quietPorts() Ports {
	return Ports{
		Journal:       func() journalview.Reader { return noEvents{} },
		Profiles:      func() []agentapi.Profile { return nil },
		HasProvider:   func() bool { return true },
		ModelWarnings: func(string) ([]string, bool) { return nil, false },
	}
}

func named(t *testing.T, checks []Check, name string) Check {
	t.Helper()
	for _, c := range checks {
		if c.Name == name {
			return c
		}
	}
	t.Fatalf("no %q in %+v", name, checks)
	return Check{}
}

// What could not be looked at is never reported as all right, and does not keep the
// rest from being shown.
func TestAReadThatFailsOrHangsIsSaid(t *testing.T) {
	release := make(chan struct{})
	defer close(release)
	call := func(_ context.Context, op string, _ map[string]any) (map[string]any, error) {
		switch op {
		case opapi.WardenStats:
			return nil, errors.New("disk gone")
		case opapi.ReaperScan:
			<-release // does not stop when told to
		}
		return map[string]any{"tools": float64(3)}, nil
	}
	checks := New(quietPorts()).run(context.Background(), call, 500*time.Millisecond)
	if c := named(t, checks, "sandbox (warden)"); c.Status != StatusWarn || !strings.Contains(c.Detail, "disk gone") {
		t.Errorf("failed read = %+v", c)
	}
	if c := named(t, checks, "agents"); c.Status != StatusWarn || !strings.Contains(c.Detail, "in time") {
		t.Errorf("hanging read = %+v", c)
	}
	if c := named(t, checks, "tools"); c.Status != StatusOK {
		t.Errorf("tools = %+v", c)
	}
}

func TestNoProviderIsAWarning(t *testing.T) {
	ports := quietPorts()
	ports.HasProvider = func() bool { return false }
	checks := New(ports).run(context.Background(), func(context.Context, string, map[string]any) (map[string]any, error) {
		return map[string]any{}, nil
	}, time.Second)
	if c := named(t, checks, "model provider"); c.Status != StatusWarn || c.Hint == "" {
		t.Errorf("model provider = %+v", c)
	}
}

func TestCallersAtTheSameTimeShareARun(t *testing.T) {
	var disk atomic.Int32
	started, release := make(chan struct{}), make(chan struct{})
	call := func(_ context.Context, op string, _ map[string]any) (map[string]any, error) {
		if op == opapi.DiskStats {
			if disk.Add(1) == 1 {
				close(started)
			}
			<-release
		}
		return map[string]any{}, nil
	}
	s := New(quietPorts())
	first, leave := context.WithCancel(context.Background())
	gone := make(chan error, 1)
	go func() { _, err := s.Checks(first, call); gone <- err }()
	<-started
	second := make(chan Output, 1)
	go func() { out, _ := s.Checks(context.Background(), call); second <- out }()
	leave() // the first caller hangs up; the second still gets the answer
	if err := <-gone; !errors.Is(err, context.Canceled) {
		t.Errorf("first caller = %v", err)
	}
	time.Sleep(50 * time.Millisecond)
	close(release)
	if out := <-second; len(out.Checks) == 0 || disk.Load() != 1 {
		t.Errorf("second caller got %d checks from %d runs", len(out.Checks), disk.Load())
	}
	if _, err := s.Checks(context.Background(), call); err != nil || disk.Load() != 2 {
		t.Errorf("a later caller must get a new run: runs=%d err=%v", disk.Load(), err)
	}
}

// A lower cap that someone chose survives the repair, and only what warned is touched.
func TestRepair(t *testing.T) {
	var patched []map[string]any
	call := func(_ context.Context, op string, args map[string]any) (map[string]any, error) {
		switch op {
		case opapi.AgentList:
			return map[string]any{"profiles": []any{map[string]any{"slug": "guardian-x", "system": true, "max_cost_mc": float64(7), "max_daily_mc": float64(9e12)}}}, nil
		case opapi.AgentCapabilities:
			patched = append(patched, args)
			return map[string]any{}, nil
		}
		t.Errorf("unexpected call %s", op)
		return nil, errors.New("unexpected")
	}
	out := Repair(context.Background(), func(ctx context.Context, op string, args map[string]any) (map[string]any, error) {
		if op == opapi.ScheduleList {
			return map[string]any{"schedules": []any{map[string]any{"id": "s1", "enabled": true}}}, nil
		}
		return call(ctx, op, args)
	}, []Check{Warn("schedules", "resident not attached", "restart"), Warn("guardian noise", "noisy", ""), Warn("disk", "low", "")})
	if len(patched) != 1 || patched[0]["max_cost_mc"] != int64(7) || patched[0]["max_daily_mc"] != int64(10_000_000_000) {
		t.Errorf("patched = %v", patched)
	}
	if out[0].Status != StatusWarn || out[0].Detail != "resident not attached" || out[1].Status != StatusOK || out[2].Status != StatusWarn {
		t.Errorf("after repair = %+v", out)
	}
}

func TestRunsCheck(t *testing.T) {
	ok := func(seq int64) runEnd { return runEnd{seq: seq} }
	bad := func(seq int64) runEnd { return runEnd{seq, true, "model is down"} }
	for _, tc := range []struct {
		name string
		ends []runEnd
		want Status
	}{
		{"none", nil, StatusOK},
		{"the only one failed", []runEnd{bad(1)}, StatusWarn},
		{"two after a success", []runEnd{ok(1), bad(2), bad(3)}, StatusOK},
		{"three after a success, in any order", []runEnd{bad(4), ok(1), bad(2), bad(3)}, StatusWarn},
		{"cleared by a success", []runEnd{bad(1), bad(2), bad(3), ok(4)}, StatusOK},
	} {
		if c := runsCheck(tc.ends); c.Status != tc.want {
			t.Errorf("%s = %+v, want %s", tc.name, c, tc.want)
		}
	}
}

// The repair only takes away: a tighter trust level stays, and a list of allowed tools
// never becomes empty, which would allow them all.
func TestQuietPatchDoesNotWiden(t *testing.T) {
	patch := guardianQuietPatch(map[string]any{"slug": "g", "trust_ceiling": "L1", "tool_allow": []any{"memory"}})
	if patch["trust_ceiling"] != "L1" {
		t.Errorf("trust = %v, want L1 kept", patch["trust_ceiling"])
	}
	for level, want := range map[string]string{"deny": "deny", "ask": "ask", "allow": "L2", "": "L2", "odd": "L2"} {
		if got := guardianQuietPatch(map[string]any{"slug": "g", "trust_ceiling": level})["trust_ceiling"]; got != want {
			t.Errorf("trust %q becomes %v, want %q", level, got, want)
		}
	}
	if allow, _ := patch["tool_allow"].([]any); len(allow) != 1 || allow[0] != "memory" {
		t.Errorf("tool_allow = %v, want it to stay restricted", patch["tool_allow"])
	}
	if deny, _ := patch["tool_deny"].([]any); len(deny) != 1 || deny[0] != "memory" {
		t.Errorf("tool_deny = %v, want memory", patch["tool_deny"])
	}
}

func TestFilesThatWereSetAsideAreShown(t *testing.T) {
	home := t.TempDir()
	if got := damagedFilesCheck(home); got != nil {
		t.Fatalf("nothing is damaged: %+v", got)
	}
	for _, name := range []string{"config.json", filepath.Join("memory", "memory.json")} {
		path := filepath.Join(home, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("{"), 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := filestore.SetAside(path); err != nil {
			t.Fatal(err)
		}
	}
	got := damagedFilesCheck(home)
	if len(got) != 1 || got[0].Status != StatusWarn || !strings.Contains(got[0].Detail, "config.json.damaged-") || !strings.Contains(got[0].Detail, "memory/memory.json.damaged-") {
		t.Fatalf("%+v", got)
	}
}
