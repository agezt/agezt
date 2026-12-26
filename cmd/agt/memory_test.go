// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"io"
	"strings"
	"testing"
)

// These tests cover the daemon-free paths: flag/arg validation, help, and
// usage errors. The dial-and-call paths are exercised by the control-plane
// integration tests.

// The bare word lists: with no daemon that ends where every list does.
func TestBareCommandsList(t *testing.T) {
	t.Setenv("AGEZT_HOME", t.TempDir())
	for name, cmd := range map[string]func([]string, io.Writer, io.Writer) int{
		"memory": cmdMemory, "runs": cmdRuns, "schedule": cmdSchedule, "skill": cmdSkill, "journal": cmdJournal,
	} {
		var out, errOut bytes.Buffer
		if code := cmd(nil, &out, &errOut); code != 1 || !strings.Contains(errOut.String(), "is not running") {
			t.Errorf("%s: exit=%d, said %q", name, code, errOut.String())
		}
	}
}

func TestCmdMemory_HelpExitsCleanly(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdMemory([]string{"--help"}, &out, &errOut); code != 0 {
		t.Fatalf("exit=%d want 0", code)
	}
	if !strings.Contains(out.String(), "memory <subcommand>") {
		t.Errorf("help missing usage; got %q", out.String())
	}
}

func TestCmdMemory_RejectsUnknownSubcommand(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdMemory([]string{"flibber"}, &out, &errOut); code != 2 {
		t.Errorf("exit=%d want 2", code)
	}
}

func TestCmdMemoryAdd_HelpAndTypes(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdMemoryAdd([]string{"--help"}, &out, &errOut); code != 0 {
		t.Fatalf("exit=%d want 0", code)
	}
	if !strings.Contains(out.String(), "PREFERENCE") || !strings.Contains(out.String(), "evidence") {
		t.Errorf("add --help should list types; got %q", out.String())
	}
}

func TestCmdMemoryAdd_RequiresContent(t *testing.T) {
	var out, errOut bytes.Buffer
	// Zero positionals → usage error, exit 2, before any dial.
	if code := cmdMemoryAdd([]string{"--type", "FACT"}, &out, &errOut); code != 2 {
		t.Fatalf("exit=%d want 2; stderr=%q", code, errOut.String())
	}
}

func TestCmdMemoryAdd_FlagNeedsValue(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdMemoryAdd([]string{"subject", "content", "--type"}, &out, &errOut); code != 2 {
		t.Errorf("dangling --type should be exit 2, got %d", code)
	}
	out.Reset()
	errOut.Reset()
	if code := cmdMemoryAdd([]string{"s", "c", "--conf", "notanumber"}, &out, &errOut); code != 2 {
		t.Errorf("bad --conf should be exit 2, got %d", code)
	}
	out.Reset()
	errOut.Reset()
	if code := cmdMemoryAdd([]string{"s", "c", "--tag", "novalue"}, &out, &errOut); code != 2 {
		t.Errorf("malformed --tag should be exit 2, got %d", code)
	}
	out.Reset()
	errOut.Reset()
	if code := cmdMemoryAdd([]string{"s", "c", "--evidence", "guess"}, &out, &errOut); code != 2 {
		t.Errorf("bad --evidence should be exit 2, got %d", code)
	}
	out.Reset()
	errOut.Reset()
	if code := cmdMemoryAdd([]string{"s", "c", "--half-life", "soon"}, &out, &errOut); code != 2 {
		t.Errorf("bad --half-life should be exit 2, got %d", code)
	}
}

func TestCmdMemoryAdd_TooManyPositionals(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdMemoryAdd([]string{"a", "b", "c"}, &out, &errOut); code != 2 {
		t.Errorf("three positionals should be exit 2, got %d", code)
	}
}

func TestCmdMemorySearch_RequiresQuery(t *testing.T) {
	var out, errOut bytes.Buffer
	// Only flags, no query term → exit 2 before dialing.
	if code := cmdMemorySearch([]string{"--json"}, &out, &errOut); code != 2 {
		t.Errorf("exit=%d want 2", code)
	}
}

func TestCmdMemoryGet_RequiresID(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdMemoryGet(nil, &out, &errOut); code != 2 {
		t.Errorf("exit=%d want 2", code)
	}
}

func TestCmdMemoryForget_RequiresID(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdMemoryForget([]string{"--json"}, &out, &errOut); code != 2 {
		t.Errorf("exit=%d want 2", code)
	}
}

func TestCmdMemoryAudit_HelpAndUnexpectedArg(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdMemoryAudit([]string{"--help"}, &out, &errOut); code != 0 {
		t.Fatalf("help exit=%d want 0", code)
	}
	if !strings.Contains(out.String(), "memory audit") {
		t.Fatalf("help missing usage: %q", out.String())
	}
	out.Reset()
	errOut.Reset()
	if code := cmdMemoryAudit([]string{"extra"}, &out, &errOut); code != 2 {
		t.Fatalf("unexpected arg exit=%d want 2", code)
	}
}

func TestCmdMemoryClean_HelpAndBadFlag(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := cmdMemoryClean([]string{"--help"}, &out, &errOut); code != 0 {
		t.Fatalf("help exit=%d want 0", code)
	}
	if !strings.Contains(out.String(), "memory clean") {
		t.Fatalf("help missing usage: %q", out.String())
	}
	out.Reset()
	errOut.Reset()
	if code := cmdMemoryClean([]string{"--bad"}, &out, &errOut); code != 2 {
		t.Fatalf("bad flag exit=%d want 2", code)
	}
}

func TestRenderRecordLine(t *testing.T) {
	line := renderRecordLine(map[string]any{
		"id": "abcdef0123456789", "type": "FACT", "subject": "proj", "content": "hello",
	})
	if !strings.Contains(line, "abcdef012345") || !strings.Contains(line, "[FACT]") || !strings.Contains(line, "proj: hello") {
		t.Errorf("unexpected line: %q", line)
	}
	// No subject → no trailing colon.
	bare := renderRecordLine(map[string]any{"id": "x", "type": "FACT", "content": "c"})
	if strings.Contains(bare, ":") {
		t.Errorf("subjectless record should not render a colon: %q", bare)
	}
}
