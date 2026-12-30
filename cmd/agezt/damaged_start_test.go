// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/creds"
	"github.com/agezt/agezt/kernel/modules/providers/catalog"
)

// config.json holds the policy profile and the daily limit: without it AGEZT would ask less
// and spend more than its owner allowed.
func TestDamagedSettingsStopTheStart(t *testing.T) {
	t.Setenv("AGEZT_CONFIG", "")
	home := t.TempDir()
	file := filepath.Join(home, "config.json")
	const cut = `{"_default":{"AGEZT_POLICY_PROFILE":"guarded","AGEZT_DAILY_CEILING":"1.0`
	if err := os.WriteFile(file, []byte(cut), 0o600); err != nil {
		t.Fatal(err)
	}
	_, err := injectConfig(home, creds.NewStore(home), io.Discard)
	if err == nil {
		t.Fatal("AGEZT starts without the owner's settings")
	}
	var said bytes.Buffer
	sayStartFailed(&said, "", err)
	for _, want := range []string{file, "correct it", "doctor --repair"} {
		if !strings.Contains(said.String(), want) {
			t.Errorf("%q is missing in:\n%s", want, said.String())
		}
	}
	if raw, _ := os.ReadFile(file); string(raw) != cut {
		t.Errorf("the file changed: %q", raw)
	}

	t.Setenv("AGEZT_CONFIG", "off") // the owner says to go without it
	if _, err := injectConfig(home, creds.NewStore(home), io.Discard); err != nil {
		t.Errorf("AGEZT_CONFIG=off: %v", err)
	}
}

func TestOnlyTheCatalogPartsThatCanBeMadeAgainAreSetAside(t *testing.T) {
	home := t.TempDir()
	write := func(name, body string) {
		if err := os.WriteFile(filepath.Join(home, name), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write(catalog.FileAPI, "\x00\x00\x00")
	write(catalog.FileLocal, `{"ollama":`)
	write(catalog.FileCustom, `{"mine":{"id":"mine"}}`)
	var warn bytes.Buffer
	if err := loadCatalog(catalog.NewStore(home), &warn); err != nil {
		t.Fatal(err)
	}
	if n := strings.Count(warn.String(), "is damaged"); n != 2 {
		t.Errorf("%d warnings:\n%s", n, warn.String())
	}
	if kept, _ := filepath.Glob(filepath.Join(home, "*.damaged-*")); len(kept) != 2 {
		t.Errorf("kept: %v", kept)
	}

	write(catalog.FileCustom, `{"mine":`)
	if err := loadCatalog(catalog.NewStore(home), &warn); err == nil {
		t.Error("the owner's own providers were dropped without a word")
	}
}
