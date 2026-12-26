// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/cadence"
)

// TestCmdScheduleFires_HelpExitsCleanly — `--help` prints usage and exits 0
// without needing a daemon (M54).
func TestCmdScheduleFires_HelpExitsCleanly(t *testing.T) {
	var out, errOut bytes.Buffer
	code := cmdScheduleFires([]string{"--help"}, &out, &errOut)
	if code != 0 {
		t.Fatalf("exit=%d want 0; stderr=%q", code, errOut.String())
	}
	for _, want := range []string{"fires", "outcomes", "runs show"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("--help missing %q; got %q", want, out.String())
		}
	}
}

func TestScheduleTargetStatusText(t *testing.T) {
	if got := scheduleTargetStatusText(map[string]any{"target_status": "ready"}); got != "ready" {
		t.Fatalf("ready target status = %q, want ready", got)
	}
	blocked := scheduleTargetStatusText(map[string]any{
		"target_status": "blocked",
		"target_error":  "unknown workflow: nightly",
	})
	if blocked != "blocked (unknown workflow: nightly)" {
		t.Fatalf("blocked target status = %q", blocked)
	}
	if got := scheduleTargetStatusText(map[string]any{"target_error": "unknown tool: shell"}); !strings.Contains(got, "unknown tool: shell") {
		t.Fatalf("target error status = %q, want error surfaced", got)
	}
	if got := scheduleTargetStatusText(map[string]any{}); got != "" {
		t.Fatalf("missing target status = %q, want empty", got)
	}
}

// TestCmdScheduleFires_RejectsBadArg — an unknown flag is a usage error
// (exit 2) before any daemon dial (M54).
func TestCmdScheduleFires_RejectsBadArg(t *testing.T) {
	var out, errOut bytes.Buffer
	code := cmdScheduleFires([]string{"--nonsense"}, &out, &errOut)
	if code != 2 {
		t.Errorf("exit=%d want 2", code)
	}
	if !strings.Contains(errOut.String(), "unexpected") {
		t.Errorf("stderr should reject the arg; got %q", errOut.String())
	}
}

// TestCmdScheduleFires_IdFlagNeedsValue — `--id` without a value is a usage
// error before any dial (M55). `--help` documents --id.
func TestCmdScheduleFires_IdFlagNeedsValue(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdScheduleFires([]string{"--id"}, &out, &errOut); code != 2 {
		t.Errorf("--id with no value exit=%d want 2", code)
	}
	if !strings.Contains(errOut.String(), "--id needs a schedule id") {
		t.Errorf("stderr should explain --id needs a value; got %q", errOut.String())
	}
	var h, hErr bytes.Buffer
	cmdScheduleFires([]string{"--help"}, &h, &hErr)
	if !strings.Contains(h.String(), "--id") {
		t.Errorf("--help should document --id; got %q", h.String())
	}
}

// TestCmdSchedule_DispatchesFires — the `fires` subcommand (and its `history`
// alias) reach cmdScheduleFires via the dispatcher (M54).
func TestCmdSchedule_DispatchesFires(t *testing.T) {
	for _, sub := range []string{"fires", "history"} {
		var out, errOut bytes.Buffer
		code := cmdSchedule([]string{sub, "--help"}, &out, &errOut)
		if code != 0 {
			t.Errorf("schedule %s --help exit=%d want 0; stderr=%q", sub, code, errOut.String())
		}
		if !strings.Contains(out.String(), "firings") {
			t.Errorf("schedule %s --help should render fires usage; got %q", sub, out.String())
		}
	}
}

func TestScheduleSystemTaskUsageMatchesCadence(t *testing.T) {
	want := strings.Join(cadence.SystemTasks(), "|")
	if got := scheduleSystemTaskUsage(); got != want {
		t.Fatalf("schedule system task usage = %q want %q", got, want)
	}
}

func TestCmdScheduleAdd_RequiresAgentTaskOrTypedTarget(t *testing.T) {
	var out, errOut bytes.Buffer
	code := cmdSchedule([]string{"add", "--every", "1h"}, &out, &errOut)
	if code != 2 {
		t.Fatalf("exit=%d want 2", code)
	}
	if !strings.Contains(errOut.String(), "what should be done?") {
		t.Fatalf("stderr = %q, want typed-target usage", errOut.String())
	}
}

func TestCmdScheduleAdd_ContinuousValidationBeforeDial(t *testing.T) {
	cases := []struct {
		name string
		args []string
		want string
	}{
		{
			name: "needs value",
			args: []string{"add", "cycle repo-watch", "--continuous"},
			want: "--continuous needs a cooldown duration",
		},
		{
			name: "rejects extra cadence",
			args: []string{"add", "cycle repo-watch", "--continuous", "5m", "--every", "1h"},
			want: "when? One of --at 09:00",
		},
		{
			name: "rejects schedule-only modifiers",
			args: []string{"add", "cycle repo-watch", "--continuous", "5m", "--days", "mon-fri"},
			want: "--continuous cannot combine with --between, --days, --tz, or --once",
		},
		{
			name: "rejects tiny cooldown",
			args: []string{"add", "cycle repo-watch", "--continuous", "500ms"},
			want: "--continuous cooldown must be at least 1s",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var out, errOut bytes.Buffer
			code := cmdSchedule(tc.args, &out, &errOut)
			if code != 2 {
				t.Fatalf("exit=%d want 2; stdout=%q stderr=%q", code, out.String(), errOut.String())
			}
			if !strings.Contains(errOut.String(), tc.want) {
				t.Fatalf("stderr = %q, want %q", errOut.String(), tc.want)
			}
		})
	}
}

func TestCmdScheduleEdit_ContinuousValidationBeforeDial(t *testing.T) {
	cases := []struct {
		name string
		args []string
		want string
	}{
		{
			name: "needs value",
			args: []string{"edit", "sch-1", "--continuous"},
			want: "--continuous needs a value",
		},
		{
			name: "rejects extra cadence",
			args: []string{"edit", "sch-1", "--continuous", "5m", "--in", "10m"},
			want: "pass at most one of --every, --continuous, --at, or --in",
		},
		{
			name: "rejects schedule-only modifiers",
			args: []string{"edit", "sch-1", "--continuous", "5m", "--tz", "Europe/Istanbul"},
			want: "--continuous cannot combine with --between, --days, --tz, or --once",
		},
		{
			name: "rejects tiny cooldown",
			args: []string{"edit", "sch-1", "--continuous", "500ms"},
			want: "bad --continuous duration",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var out, errOut bytes.Buffer
			code := cmdSchedule(tc.args, &out, &errOut)
			if code != 2 {
				t.Fatalf("exit=%d want 2; stdout=%q stderr=%q", code, out.String(), errOut.String())
			}
			if !strings.Contains(errOut.String(), tc.want) {
				t.Fatalf("stderr = %q, want %q", errOut.String(), tc.want)
			}
		})
	}
}

func TestCmdScheduleAdd_UnknownFlagIsNotPartOfTheTask(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdSchedule([]string{"add", "news", "--cron", "0 9 * * 1-5"}, &out, &errOut); code != 2 {
		t.Fatalf("exit=%d", code)
	}
	if got := errOut.String(); !strings.Contains(got, "there is no --cron") || !strings.Contains(got, "--days mon-fri") {
		t.Fatalf("stderr = %q", got)
	}
}

func TestPrintSchedulesPutsTheOwnersFirst(t *testing.T) {
	now := time.Date(2026, 12, 26, 20, 0, 0, 0, time.Local)
	var out bytes.Buffer
	printSchedules([]any{
		map[string]any{"id": "sched-A", "source": "system", "intent": "Check health", "enabled": true, "cadence": "every 12h"},
		map[string]any{"id": "sched-B", "source": "operator", "intent": "tell me the news", "enabled": true, "cadence": "daily at 09:00",
			"next_run_unix": float64(now.Add(13 * time.Hour).Unix()), "target_status": "ready", "last_status": "failed", "last_reason": "no model"},
		map[string]any{"id": "sched-C", "source": "operator", "intent": "x", "enabled": false, "cadence": "every 24h0m0s", "last_status": "failed", "last_reason": "error", "last_error": "the provider does not accept the key"},
	}, now, &out)
	got := out.String()
	for _, want := range []string{"daily at 09:00 · next tomorrow 09:00 · last failed (no model)\n    sched-B", "every 24h · paused · last failed\n    the provider does not accept the key\n    sched-C"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in:\n%s", want, got)
		}
	}
	if strings.Index(got, "Check health") < strings.Index(got, "tell me the news") {
		t.Errorf("order:\n%s", got)
	}
}
