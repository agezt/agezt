// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/app/health"
)

func TestCmdDoctor_Help(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdDoctor([]string{"--help"}, &out, &errOut); code != 0 {
		t.Fatalf("exit=%d want 0", code)
	}
	if !strings.Contains(out.String(), "doctor [--json]") {
		t.Errorf("help missing usage; got %q", out.String())
	}
}

func TestCmdDoctor_RejectsBadArg(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdDoctor([]string{"--nope"}, &out, &errOut); code != 2 {
		t.Errorf("unknown arg should be exit 2, got %d", code)
	}
}

// checkBaseDir is the one diagnostic that runs without a daemon — exercise its
// branches directly so the check logic is covered regardless of environment.
func TestCheckBaseDir(t *testing.T) {
	t.Run("writable dir → OK", func(t *testing.T) {
		c := checkBaseDir(t.TempDir(), nil)
		if c.Status != health.StatusOK {
			t.Errorf("writable temp dir should be OK, got %s: %s", c.Status, c.Detail)
		}
	})

	t.Run("resolve error → FAIL", func(t *testing.T) {
		c := checkBaseDir("", errFake("boom"))
		if c.Status != health.StatusFail {
			t.Errorf("resolve error should be FAIL, got %s", c.Status)
		}
	})

	t.Run("missing dir → WARN", func(t *testing.T) {
		c := checkBaseDir(t.TempDir()+"/does-not-exist", nil)
		if c.Status != health.StatusWarn {
			t.Errorf("absent dir should be WARN, got %s", c.Status)
		}
	})
}

func TestCheckMemoryStoreFileRepair(t *testing.T) {
	base := t.TempDir()
	memDir := filepath.Join(base, "memory")
	if err := os.MkdirAll(memDir, 0o755); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(memDir, "memory.json")

	if err := os.WriteFile(path, []byte{0xEF, 0xBB, 0xBF, '{', '}', '\n'}, 0o600); err != nil {
		t.Fatal(err)
	}
	if c := checkMemoryStoreFile(base, false); c.Status != health.StatusWarn || !strings.Contains(c.Detail, "extra bytes") {
		t.Fatalf("BOM should warn before repair, got %+v", c)
	}
	if c := checkMemoryStoreFile(base, true); c.Status != health.StatusOK || !strings.Contains(c.Detail, "removed the extra bytes; ") {
		t.Fatalf("BOM repair should OK, got %+v", c)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.HasPrefix(raw, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatal("repair should remove BOM")
	}

	if err := os.WriteFile(path, []byte("not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	if c := checkMemoryStoreFile(base, false); c.Status != health.StatusFail {
		t.Fatalf("corrupt JSON should fail before repair, got %+v", c)
	}
	if c := checkMemoryStoreFile(base, true); c.Status != health.StatusOK || !strings.Contains(c.Detail, "memory.json was damaged; the old one is kept as memory.json.bad-") {
		t.Fatalf("corrupt repair should backup and recreate, got %+v", c)
	}
	raw, err = os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.TrimSpace(string(raw)) != "{}" {
		t.Fatalf("repair should recreate empty JSON object, got %q", string(raw))
	}
	matches, err := filepath.Glob(path + ".bad-*")
	if err != nil || len(matches) != 1 {
		t.Fatalf("expected one corrupt backup, matches=%v err=%v", matches, err)
	}
}

// TestDoctorSummaryExit verifies the exit-code contract: warnings don't fail by
// default, a FAIL does, and --strict makes warnings fail too (M165).
func TestDoctorSummaryExit(t *testing.T) {
	cases := []struct {
		name   string
		checks []health.Check
		strict bool
		want   int
	}{
		{"all ok", []health.Check{health.Pass("a", "x"), health.Pass("b", "y")}, false, 0},
		{"a warning, lenient", []health.Check{health.Pass("a", "x"), health.Warn("b", "y", "h")}, false, 0},
		{"a failure, lenient", []health.Check{health.Pass("a", "x"), health.Fail("b", "y", "h")}, false, 1},
		{"all ok, strict", []health.Check{health.Pass("a", "x"), health.Pass("b", "y")}, true, 0},
		{"a warning, strict", []health.Check{health.Pass("a", "x"), health.Warn("b", "y", "h")}, true, 1},
		{"a failure, strict", []health.Check{health.Pass("a", "x"), health.Fail("b", "y", "h")}, true, 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			if got := renderDoctorText(tc.checks, tc.strict, &out); got != tc.want {
				t.Errorf("exit = %d want %d", got, tc.want)
			}
		})
	}
}

// TestDoctorExitCode is the pure exit-code mapping (M165).
func TestDoctorExitCode(t *testing.T) {
	cases := []struct {
		worst  health.Status
		strict bool
		want   int
	}{
		{health.StatusOK, false, 0},
		{health.StatusOK, true, 0},
		{health.StatusWarn, false, 0},
		{health.StatusWarn, true, 1},
		{health.StatusFail, false, 1},
		{health.StatusFail, true, 1},
	}
	for _, tc := range cases {
		if got := doctorExitCode(tc.worst, tc.strict); got != tc.want {
			t.Errorf("doctorExitCode(%s, strict=%v) = %d want %d", tc.worst, tc.strict, got, tc.want)
		}
	}
}

func TestDoctorJSONShape(t *testing.T) {
	var out bytes.Buffer
	code := renderDoctorJSON([]health.Check{health.Pass("a", "x"), health.Fail("b", "y", "h")}, false, &out)
	if code != 1 {
		t.Errorf("a FAIL → exit 1, got %d", code)
	}
	s := out.String()
	for _, want := range []string{`"healthy"`, `"checks"`, `"status": "FAIL"`, `"hint": "h"`, `"ok": false`} {
		if !strings.Contains(s, want) {
			t.Errorf("json missing %q in:\n%s", want, s)
		}
	}

	// --strict: a WARN-only run reports ok=false and exits 1, but healthy stays
	// true (healthy tracks FAILs only; ok tracks the strict-aware exit verdict).
	var sout bytes.Buffer
	scode := renderDoctorJSON([]health.Check{health.Pass("a", "x"), health.Warn("b", "y", "h")}, true, &sout)
	if scode != 1 {
		t.Errorf("strict WARN → exit 1, got %d", scode)
	}
	ss := sout.String()
	for _, want := range []string{`"strict": true`, `"ok": false`, `"healthy": true`} {
		if !strings.Contains(ss, want) {
			t.Errorf("strict json missing %q in:\n%s", want, ss)
		}
	}
}

type errFake string

func (e errFake) Error() string { return string(e) }
