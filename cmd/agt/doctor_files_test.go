// SPDX-License-Identifier: MIT

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/app/health"
	"github.com/agezt/agezt/kernel/settings"
)

func TestDoctorFindsAndSetsAsideDamagedSetupFiles(t *testing.T) {
	home := t.TempDir()
	write := func(name, body string) {
		path := filepath.Join(home, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("okr/okr.json", "\ufeff{}\n") // a mark that Windows editors leave
	write("mcp/servers.json", "")
	if got := checkSetupFiles(home, false); len(got) != 0 {
		t.Fatalf("good files: %+v", got)
	}

	write("config.json", `{"_default":{"AGEZT_POLICY_PROFILE":"gua`)
	write("roster/roster.json", `[{"slug":"ada"},`)
	write("state/pulse.json", "\x00\x00")
	write("tenants/acme/okr/okr.json", "[")
	found := checkSetupFiles(home, false)
	if len(found) != 4 {
		t.Fatalf("found: %+v", found)
	}
	for _, c := range found {
		if c.Status != health.StatusFail || !strings.Contains(c.Hint, "doctor --repair") {
			t.Errorf("%+v", c)
		}
	}

	if fixed := checkSetupFiles(home, true); len(fixed) != 4 {
		t.Fatalf("repaired: %+v", fixed)
	}
	if left := checkSetupFiles(home, false); len(left) != 0 {
		t.Errorf("still damaged: %+v", left)
	}
	kept, _ := filepath.Glob(filepath.Join(home, "roster", "roster.json.damaged-*"))
	if len(kept) != 1 {
		t.Fatalf("kept: %v", kept)
	}
	if raw, _ := os.ReadFile(kept[0]); string(raw) != `[{"slug":"ada"},` {
		t.Errorf("the kept file changed: %q", raw)
	}
	store := settings.NewStore(home)
	if err := store.Load(); err != nil {
		t.Fatal(err)
	}
	if v, _ := store.Get("AGEZT_POLICY_PROFILE"); v != "guarded" {
		t.Errorf("profile after the repair = %q, want guarded", v)
	}
}
