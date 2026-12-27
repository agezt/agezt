// SPDX-License-Identifier: MIT

package file

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/toolapi"
)

func TestLoadStaysInTheWorkspace(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "ws")
	for path, text := range map[string]string{"ws/a.txt": "root", "ws/team/a.txt": "agent", "secret.txt": "no"} {
		full := filepath.Join(base, filepath.FromSlash(path))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	tl, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if got, err := tl.Load(ctx, "a.txt", 100); err != nil || string(got) != "root" {
		t.Errorf("a.txt = %q, %v", got, err)
	}
	// An agent with a folder of its own means the file in that folder.
	if got, err := tl.Load(toolapi.WithWorkdir(ctx, "team"), "a.txt", 100); err != nil || string(got) != "agent" {
		t.Errorf("a.txt of the agent = %q, %v", got, err)
	}
	for path, want := range map[string]string{
		"../secret.txt":                   "escapes",
		filepath.Join(base, "secret.txt"): "escapes",
		"team":                            "not a file",
		"none.txt":                        "no file",
		"":                                "path required",
	} {
		if got, err := tl.Load(ctx, path, 100); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%q = %q, %v; want an error with %q", path, got, err, want)
		}
	}
	if _, err := tl.Load(ctx, "a.txt", 3); err == nil {
		t.Error("a file over the limit was read")
	}
}
