// SPDX-License-Identifier: MIT

package filestore

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestSetAsideNeverReplacesAnEarlierFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "x.json")
	seen := map[string]string{}
	for _, body := range []string{"{one", "{two", "{three"} {
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		var damaged *DamagedError
		if err := Load(path, &struct{}{}); !errors.As(err, &damaged) || damaged.Path != path {
			t.Fatalf("Load = %v, want a DamagedError for %s", err, path)
		}
		aside, err := SetAside(path)
		if err != nil {
			t.Fatal(err)
		}
		seen[aside] = body
	}
	if len(seen) != 3 {
		t.Fatalf("names were used twice: %v", seen)
	}
	for aside, body := range seen {
		if got, err := os.ReadFile(aside); err != nil || string(got) != body {
			t.Errorf("%s = %q, %v; want %q", aside, got, err, body)
		}
	}
	if _, err := SetAside(path); err == nil {
		t.Error("a file that is not there was set aside")
	}
}
