// SPDX-License-Identifier: MIT

package codeexec

import (
	"bytes"
	"compress/gzip"
	"os"
	"path/filepath"
	"testing"
)

func TestExtractArtifactArchive_RejectsNegativeSize(t *testing.T) {
	// Construct a raw 512-byte POSIX/GNU tar header with negative base-256 size (-1024).
	var hdr [512]byte
	copy(hdr[0:8], "evil.bin")
	copy(hdr[100:107], "0000600")
	copy(hdr[108:115], "0000000")
	copy(hdr[116:123], "0000000")
	// GNU base-256 negative encoding: high bit set (0xFF prefix for negative int64).
	for i := 124; i < 136; i++ {
		hdr[i] = 0xFF
	}
	hdr[134] = 0xFC
	hdr[135] = 0x00
	hdr[156] = '0' // TypeReg
	copy(hdr[148:156], "        ")
	var sum int64
	for _, b := range hdr {
		sum += int64(b)
	}
	copy(hdr[148:154], []byte{
		byte('0' + (sum>>15)&7),
		byte('0' + (sum>>12)&7),
		byte('0' + (sum>>9)&7),
		byte('0' + (sum>>6)&7),
		byte('0' + (sum>>3)&7),
		byte('0' + sum&7),
	})
	hdr[154] = 0
	hdr[155] = ' '

	var buf bytes.Buffer
	gw := gzip.NewWriter(&buf)
	_, _ = gw.Write(hdr[:])
	var trailer [1024]byte
	_, _ = gw.Write(trailer[:])
	_ = gw.Close()
	if err := extractArtifactArchive(buf.Bytes(), t.TempDir()); err == nil {
		t.Fatal("expected negative tar entry size to be rejected")
	}
}

func TestPathConfinedNoSymlinkEscape(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	link := filepath.Join(root, "out")
	if err := os.Symlink(outside, link); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	resolvedRoot, _ := filepath.EvalSymlinks(root)
	if pathConfinedNoSymlinkEscape(resolvedRoot, filepath.Join(link, "escaped.txt")) {
		t.Fatal("expected symlink escaping root to be rejected")
	}
	if !pathConfinedNoSymlinkEscape(resolvedRoot, filepath.Join(root, "sub", "ok.txt")) {
		t.Fatal("expected valid nested path inside root to be allowed")
	}
}
