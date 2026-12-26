// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestRenderStandingOrder(t *testing.T) {
	o := map[string]any{
		"id": "01ABC", "name": "portfolio watch", "enabled": false,
		"triggers": []any{
			map[string]any{"type": "cron", "schedule": "0 9 * * 1-5"},
			map[string]any{"type": "event", "subject": "task.failed"},
		},
		"initiative":   map[string]any{"mode": "ask"},
		"target_error": "standing agent ops is retired",
	}
	want := "  portfolio watch (paused)\n    at 0 9 * * 1-5 · on task.failed · asks first · ⚠ standing agent ops is retired\n    01ABC"
	if got := renderStandingOrder(o); got != want {
		t.Errorf("got:\n%s\nwant:\n%s", got, want)
	}
}

func TestPickByWords(t *testing.T) {
	rows := []any{
		map[string]any{"id": "01AAA", "name": "Morning"},
		map[string]any{"id": "01AAB", "name": "Morning mail"},
		map[string]any{"id": "01BBB", "name": "Failures", "agent": "ops"},
	}
	name := func(m map[string]any) string { return str(m["name"]) }
	for ref, want := range map[string]string{
		"morning": "01AAA", "mail": "01AAB", "01bb": "01BBB", "ops": "01BBB", "01AAB": "01AAB",
		"01AA": "", "nothing": "", "": "",
	} {
		var errOut bytes.Buffer
		if got, ok := pickByWords(rows, ref, "standing", name, &errOut); got != want || ok != (want != "") {
			t.Errorf("%q: %q %v; %s", ref, got, ok, errOut.String())
		}
	}
}

func TestCmdStandingAdd_RequiresNameAndTrigger(t *testing.T) {
	var out, errOut bytes.Buffer
	// No args → usage error (exit 2).
	if code := cmdStandingAdd([]string{"--name", "x"}, &out, &errOut); code != 2 {
		t.Errorf("add without a trigger should exit 2, got %d", code)
	}
	if !strings.Contains(errOut.String(), "required") {
		t.Errorf("expected a 'required' message, got %q", errOut.String())
	}
}

func TestCmdStandingAdd_RejectsBadCooldown(t *testing.T) {
	var out, errOut bytes.Buffer
	code := cmdStandingAdd([]string{"--name", "x", "--event", "task.failed", "--cooldown", "soon"}, &out, &errOut)
	if code != 2 {
		t.Fatalf("bad cooldown should exit 2, got %d", code)
	}
	if !strings.Contains(errOut.String(), "--cooldown") {
		t.Fatalf("expected cooldown error, got %q", errOut.String())
	}
}

func TestCmdStandingEdit_RequiresIDAndField(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdStandingEdit(nil, &out, &errOut); code != 2 {
		t.Fatalf("edit without id should exit 2, got %d", code)
	}
	if !strings.Contains(errOut.String(), "standing edit <id>") {
		t.Fatalf("expected edit usage, got %q", errOut.String())
	}
	out.Reset()
	errOut.Reset()
	if code := cmdStandingEdit([]string{"order-1"}, &out, &errOut); code != 2 {
		t.Fatalf("edit without a field should exit 2, got %d", code)
	}
	if !strings.Contains(errOut.String(), "at least one field") {
		t.Fatalf("expected field-required error, got %q", errOut.String())
	}
}

func TestCmdStandingEdit_RejectsBadValues(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdStandingEdit([]string{"order-1", "--cooldown", "soon"}, &out, &errOut); code != 2 {
		t.Fatalf("bad cooldown should exit 2, got %d", code)
	}
	if !strings.Contains(errOut.String(), "--cooldown") {
		t.Fatalf("expected cooldown error, got %q", errOut.String())
	}
	out.Reset()
	errOut.Reset()
	if code := cmdStandingEdit([]string{"order-1", "--assure", "-1"}, &out, &errOut); code != 2 {
		t.Fatalf("bad assure should exit 2, got %d", code)
	}
	if !strings.Contains(errOut.String(), "--assure") {
		t.Fatalf("expected assure error, got %q", errOut.String())
	}
}

func TestCmdStanding_UnknownSubcommand(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdStanding([]string{"frobnicate"}, &out, &errOut); code != 2 {
		t.Errorf("exit=%d", code)
	}
	if !strings.Contains(errOut.String(), `there is no "frobnicate"`) {
		t.Errorf("expected unknown-subcommand message, got %q", errOut.String())
	}
}

func TestCmdStandingSetEnabled_RequiresID(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdStandingSetEnabled(nil, &out, &errOut, false); code != 2 {
		t.Errorf("pause without id should exit 2, got %d", code)
	}
}
