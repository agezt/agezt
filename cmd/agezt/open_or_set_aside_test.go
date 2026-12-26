// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/modules/knowledge/memory"
)

func TestDamagedMemoryIsKeptAndAgeztStarts(t *testing.T) {
	dir := t.TempDir()
	const cut = `{"abc":{"id":"abc","content":"half of a`
	if err := os.WriteFile(filepath.Join(dir, "memory.json"), []byte(cut), 0o600); err != nil {
		t.Fatal(err)
	}
	var warn bytes.Buffer
	store, err := openOrSetAside(memory.Open, dir, "memory.json", &warn)
	if err != nil {
		t.Fatal(err)
	}
	if all, _ := store.All(); len(all) != 0 {
		t.Errorf("records: %v", all)
	}
	kept, _ := filepath.Glob(filepath.Join(dir, "memory.json.damaged-*"))
	if len(kept) != 1 {
		t.Fatalf("kept: %v", kept)
	}
	if raw, _ := os.ReadFile(kept[0]); string(raw) != cut {
		t.Errorf("the kept file changed: %q", raw)
	}
	if !strings.Contains(warn.String(), "is damaged") {
		t.Errorf("warning: %q", warn.String())
	}
}
