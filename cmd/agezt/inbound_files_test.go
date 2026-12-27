// SPDX-License-Identifier: MIT

package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestInboundFilesGetPlainNamesInTheInbox(t *testing.T) {
	ws := filepath.Join(t.TempDir(), "ws")
	if err := os.Mkdir(ws, 0o755); err != nil {
		t.Fatal(err)
	}
	save := inboundFiles(ws)
	for _, c := range []struct{ name, want string }{
		{"report.pdf", "inbox/report.pdf"},
		{"report.pdf", "inbox/report-2.pdf"}, // the first one is kept
		{"../../etc/passwd", "inbox/passwd"},
		{`..\..\boot.ini`, "inbox/boot.ini"},
		{"a b\n]ignore: x.txt", "inbox/a-b--ignore--x.txt"},
		{"..", "inbox/file"},
		{"", "inbox/file-2"},
		{"con.txt", "inbox/file-con.txt"},
		{".env", "inbox/env"},
		{"\u00f6zet.csv", "inbox/\u00f6zet.csv"},
	} {
		got, err := save(c.name, []byte(c.name))
		if err != nil || got != c.want {
			t.Errorf("%q is kept as %q (%v), want %q", c.name, got, err, c.want)
			continue
		}
		if data, err := os.ReadFile(filepath.Join(ws, filepath.FromSlash(got))); err != nil || string(data) != c.name {
			t.Errorf("%q holds %q, %v", got, data, err)
		}
	}
}

func TestInboundFilesDoNotFollowALinkOutOfTheWorkspace(t *testing.T) {
	base := t.TempDir()
	ws, out := filepath.Join(base, "ws"), filepath.Join(base, "out")
	for _, dir := range []string{ws, out} {
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(out, filepath.Join(ws, inboxDir)); err != nil {
		t.Skip("no links here:", err)
	}
	if got, err := inboundFiles(ws)("a.txt", []byte("x")); err == nil {
		t.Errorf("kept as %q", got)
	}
	if left, _ := os.ReadDir(out); len(left) > 0 {
		t.Errorf("written outside the workspace: %v", left)
	}
}
