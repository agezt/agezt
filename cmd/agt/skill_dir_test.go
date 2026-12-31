// SPDX-License-Identifier: MIT

package main

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// A picture arrived broken, and the tokens in .env and .git went into the skill with it.
func TestSkillDirFiles_KeepsBytesAndLeavesSecretsOut(t *testing.T) {
	dir := t.TempDir()
	png := []byte{0x89, 'P', 'N', 'G', 0, 0xff}
	for name, data := range map[string][]byte{
		"SKILL.md": []byte("x"), "scripts/run.sh": []byte("echo"), "assets/a.png": png,
		".env": []byte("KEY=1"), ".git/config": []byte("token"), "node_modules/x/i.js": []byte("1"),
	} {
		p := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	want := []string{".env"}
	if os.Symlink(filepath.Join(t.TempDir(), "id_rsa"), filepath.Join(dir, "notes.txt")) == nil {
		want = append(want, "notes.txt")
	}
	text, binary, skipped, err := skillDirFiles(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(text) != 1 || text["scripts/run.sh"] != "echo" {
		t.Errorf("text %v", text)
	}
	if len(binary) != 1 || binary["assets/a.png"] != base64.StdEncoding.EncodeToString(png) {
		t.Errorf("binary %v", binary)
	}
	if !slices.Equal(skipped, want) {
		t.Errorf("left out %v, want %v", skipped, want)
	}
}
