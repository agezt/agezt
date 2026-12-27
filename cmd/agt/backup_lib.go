// SPDX-License-Identifier: MIT

package main

// Provenance: Package main: backup read/build helpers (inspectBackup + createBackup
//             + writeTarFile). inspectBackup parses a tar.gz backup; createBackup
//             writes a fresh tar.gz of the data tree; writeTarFile is the tar-entry
//             writer. Extracted from backup.go during the Day-211 god-file split.
//             Public API unchanged.

import (
	"archive/tar"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"github.com/agezt/agezt/internal/brand"
)

// inspectBackup reads a gzip+tar backup WITHOUT writing anything, returning its
// manifest and the list of regular-file entries (name + size). It is the
// read-only counterpart to restoreBackup; sizes come from the tar headers, so
// no file body is buffered.
func inspectBackup(r io.Reader) (backupManifest, []backupEntry, error) {
	var man backupManifest
	gz, err := gzip.NewReader(r)
	if err != nil {
		return man, nil, fmt.Errorf("not a gzip archive: %w", err)
	}
	defer gz.Close()
	tr := tar.NewReader(gz)

	var entries []backupEntry
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return man, entries, damaged(err)
		}
		if hdr.Typeflag != tar.TypeReg {
			continue
		}
		if hdr.Name == backupManifestName {
			data, rerr := io.ReadAll(tr)
			if rerr != nil {
				return man, entries, fmt.Errorf("read manifest: %w", rerr)
			}
			if uerr := json.Unmarshal(data, &man); uerr != nil {
				return man, entries, fmt.Errorf("parse manifest: %w", uerr)
			}
			continue
		}
		entries = append(entries, backupEntry{
			Name: hdr.Name, Size: hdr.Size, OK: isAllowedBackupPath(hdr.Name),
		})
	}
	if _, err := io.Copy(io.Discard, gz); err != nil { // the checksum is at the end
		return man, entries, damaged(err)
	}
	return man, entries, nil
}

// createBackup tars+gzips the included entries of home into w and returns the
// manifest. The manifest goes last because it lists what was redacted on the
// way; readers accept it at any position. Pure enough to test (no daemon).
func createBackup(home string, w io.Writer, headSeq int64, headHash string, now time.Time) (backupManifest, error) {
	man := backupManifest{
		Tool: brand.CLI, FormatVersion: 2, CreatedUnixMS: now.UnixMilli(),
		JournalHeadSeq: headSeq, JournalHeadHsh: headHash,
	}
	var err error
	if man.Includes, man.Skipped, err = planBackup(home); err != nil {
		return man, err
	}
	gz := gzip.NewWriter(w)
	tw := tar.NewWriter(gz)
	for _, name := range man.Includes {
		err := filepath.WalkDir(filepath.Join(home, name), func(path string, d os.DirEntry, err error) error {
			if err != nil || d.IsDir() || isBackupNoise(d.Name()) {
				return err
			}
			rel, err := filepath.Rel(home, path)
			if err != nil {
				return err
			}
			// Only regular files: a symlink could pull in anything on the host.
			if !d.Type().IsRegular() {
				man.Skipped = append(man.Skipped, backupSkip{Name: filepath.ToSlash(rel), Reason: "a link, not a file"})
				return nil
			}
			redacted, err := archiveFile(tw, filepath.ToSlash(rel), path)
			man.Redacted = append(man.Redacted, redacted...)
			return err
		})
		if err != nil {
			return man, fmt.Errorf("archive %s: %w", name, err)
		}
	}

	manBytes, err := json.MarshalIndent(man, "", "  ")
	if err != nil {
		return man, err
	}
	if err := writeTarFile(tw, backupManifestName, manBytes); err != nil {
		return man, err
	}
	if err := tw.Close(); err != nil {
		return man, err
	}
	if err := gz.Close(); err != nil {
		return man, err
	}
	return man, nil
}

// archiveFile adds one file to the archive with its secrets blanked, and
// returns the labels of the blanked values.
func archiveFile(tw *tar.Writer, name, path string) ([]string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	data, redacted, err := redactForBackup(name, data)
	if err != nil {
		return nil, err
	}
	return redacted, writeTarFile(tw, name, data)
}

func writeTarFile(tw *tar.Writer, name string, data []byte) error {
	hdr := &tar.Header{Name: name, Mode: 0o600, Size: int64(len(data)), Typeflag: tar.TypeReg}
	if err := tw.WriteHeader(hdr); err != nil {
		return err
	}
	_, err := tw.Write(data)
	return err
}

// cmdRestore implements `agt restore <file> [--home <dir>]` (M113) — the
// read-back half: unpack a backup into an EMPTY home (never clobbers an existing
// journal), path-traversal-safe, then confirm the restored journal boots.
