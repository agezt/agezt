// SPDX-License-Identifier: MIT

package standing

import (
	"os"
	"path/filepath"
	"testing"
)

func TestOpen_MalformedJSON(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "standing.json")
	if err := os.WriteFile(path, []byte(`not json`), 0o644); err != nil {
		t.Fatal(err)
	}
	_, err := Open(dir)
	if err == nil {
		t.Fatal("Open with malformed JSON should error")
	}
}

func TestList_Empty(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	out := s.List()
	if len(out) != 0 {
		t.Fatalf("List on empty store = %d, want 0", len(out))
	}
}
