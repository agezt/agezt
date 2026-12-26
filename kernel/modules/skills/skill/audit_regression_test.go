// SPDX-License-Identifier: MIT

package skill

import (
	"os"
	"path/filepath"
	"testing"
)

func TestBundleStoreRead_RejectsCrossBundleSymlink(t *testing.T) {
	root := t.TempDir()
	b, err := OpenBundles(root)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "alpha"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "beta"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "beta", "secret.txt"), []byte("topsecret"), 0o644); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "alpha", "link.txt")
	if err := os.Symlink(filepath.Join("..", "beta", "secret.txt"), link); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	if _, err := b.Read("alpha", "link.txt"); err == nil {
		t.Fatal("expected cross-bundle symlink read to be rejected")
	}
}
