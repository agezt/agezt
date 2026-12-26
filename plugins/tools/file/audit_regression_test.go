// SPDX-License-Identifier: MIT

package file

import (
	"os"
	"path/filepath"
	"testing"
)

func TestOpenFileNoFollow_RefusesSymlinkBeforeTruncate(t *testing.T) {
	ws := t.TempDir()
	outside := t.TempDir()
	target := filepath.Join(outside, "keep.txt")
	if err := os.WriteFile(target, []byte("precious"), 0o644); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(ws, "link.txt")
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	f, err := openFileNoFollow(link, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644, ws)
	if err == nil {
		_ = f.Close()
		t.Fatal("expected symlink target to be refused")
	}
	got, rerr := os.ReadFile(target)
	if rerr != nil {
		t.Fatal(rerr)
	}
	if string(got) != "precious" {
		t.Fatalf("outside target was modified/truncated to %q", string(got))
	}
}
