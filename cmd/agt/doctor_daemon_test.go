// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"errors"
	"github.com/agezt/agezt/kernel/journal"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/app/health"
)

func TestDaemonThatCannotCheckItself(t *testing.T) {
	answer := func(err error) health.Caller {
		return func(context.Context, string, map[string]any) (map[string]any, error) { return nil, err }
	}
	old := daemonChecks(answer(errors.New("unknown command: health_check")))
	if len(old) != 1 || old[0].Status != health.StatusWarn || !strings.Contains(old[0].Hint, "restart") {
		t.Errorf("an older daemon = %+v, want one warning to restart it", old)
	}
	broken := daemonChecks(answer(errors.New("connection reset")))
	if len(broken) != 1 || broken[0].Status != health.StatusFail {
		t.Errorf("a broken daemon = %+v, want a failure", broken)
	}
}

// Running out of time says nothing about the journal; it used to read as tampering.
func TestJournalThatIsSlowToVerifyIsNotTampered(t *testing.T) {
	answer := func(err error) health.Caller {
		return func(context.Context, string, map[string]any) (map[string]any, error) { return nil, err }
	}
	if c := checkJournal(answer(context.DeadlineExceeded), nil, nil); c.Status != health.StatusWarn || strings.Contains(c.Hint, "tampered") {
		t.Errorf("timeout = %+v", c)
	}
	if c := checkJournal(answer(errors.New("hash mismatch at 7")), nil, nil); c.Status != health.StatusFail {
		t.Errorf("broken chain = %+v", c)
	}
	home := t.TempDir()
	file := filepath.Join(home, "journal", "00000001.jsonl"+journal.QuarantineMarker+"20261227T000116Z")
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if c := checkJournal(answer(nil), nil, setAsideParts(home)); c.Status != health.StatusWarn || !strings.Contains(c.Hint, file) {
		t.Errorf("damaged part = %+v", c)
	}
}
