// SPDX-License-Identifier: MIT

package main

// agt backup restore: cmdRestore + restoreBackup + isAllowedBackupPath +
// resolveHome + verifyHomeJournal + parseAtSpec + pointInTimeRestore.
// Carved out of backup.go during the Day 172 god-file split so the main
// file can stay focused on the backup creation + inspect surface.
// Public API unchanged.

import (
	"archive/tar"
	"compress/gzip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/paths"
	"github.com/agezt/agezt/kernel/journal"
)

func cmdRestore(args []string, stdout, stderr io.Writer) int {
	homeOverride := ""
	archivePath := ""
	atSpec := "" // point-in-time target (seq or RFC3339 timestamp)
	toDir := ""  // where a point-in-time restore writes the branched home
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case a == "--home":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s restore: --home needs a directory\n", brand.CLI)
				return 2
			}
			i++
			homeOverride = args[i]
		case strings.HasPrefix(a, "--home="):
			homeOverride = strings.TrimPrefix(a, "--home=")
		case a == "--at":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s restore: --at needs a seq or RFC3339 timestamp\n", brand.CLI)
				return 2
			}
			i++
			atSpec = args[i]
		case strings.HasPrefix(a, "--at="):
			atSpec = strings.TrimPrefix(a, "--at=")
		case a == "--to":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s restore: --to needs a directory\n", brand.CLI)
				return 2
			}
			i++
			toDir = args[i]
		case strings.HasPrefix(a, "--to="):
			toDir = strings.TrimPrefix(a, "--to=")
		case a == "-h" || a == "--help":
			fmt.Fprintf(stdout, "usage: %s restore <file> [--home <dir>]\n", brand.CLI)
			fmt.Fprintf(stdout, "       %s restore --at <seq|RFC3339> --to <dir> [--home <src>]\n", brand.CLI)
			fmt.Fprintf(stdout, "unpack a backup into an EMPTY home; re-provision credentials afterwards.\n")
			fmt.Fprintf(stdout, "--at copies the source JOURNAL up to a point in time into a fresh --to home\n")
			fmt.Fprintf(stdout, "(for reading history: memory, agents and schedules are not rebuilt from it).\n")
			return 0
		case strings.HasPrefix(a, "-"):
			fmt.Fprintf(stderr, "%s restore: unexpected flag %q\n", brand.CLI, a)
			return 2
		default:
			if archivePath != "" {
				fmt.Fprintf(stderr, "%s restore: one archive at a time\n", brand.CLI)
				return 2
			}
			archivePath = a
		}
	}

	// Point-in-time mode (SPEC-09 §5): `--at <seq|timestamp> --to <dir>`.
	if atSpec != "" {
		if archivePath != "" {
			fmt.Fprintf(stderr, "%s restore: --at restores from the journal, not an archive — drop %q\n", brand.CLI, archivePath)
			return 2
		}
		if toDir == "" {
			fmt.Fprintf(stderr, "%s restore: --at needs --to <dir> (a fresh home to write the point-in-time state)\n", brand.CLI)
			return 2
		}
		return pointInTimeRestore(homeOverride, toDir, atSpec, stdout, stderr)
	}
	if toDir != "" {
		fmt.Fprintf(stderr, "%s restore: --to is only valid with --at\n", brand.CLI)
		return 2
	}

	if archivePath == "" {
		fmt.Fprintf(stderr, "%s restore: an archive path is required\n", brand.CLI)
		return 2
	}

	home, err := resolveHome(homeOverride)
	if err != nil {
		fmt.Fprintf(stderr, "%s restore: %v\n", brand.CLI, err)
		return 1
	}
	// Refuse to mix a bundle into a home that already has state. Credentials may
	// be provisioned first: they are not in the bundle.
	if existing, _, perr := planBackup(home); perr == nil && len(existing) > 0 {
		fmt.Fprintf(stderr, "%s restore: %s already has %s — restore only into an empty home\n", brand.CLI, home, strings.Join(existing, ", "))
		return 1
	}

	f, err := os.Open(archivePath)
	if err != nil {
		fmt.Fprintf(stderr, "%s restore: %v\n", brand.CLI, err)
		return 1
	}
	defer f.Close()
	man, headSeq, headHash, err := restoreInto(f, home)
	if err != nil {
		fmt.Fprintf(stderr, "%s restore: %v. Nothing was restored.\n", brand.CLI, err)
		return 1
	}
	fmt.Fprintf(stdout, "Restored into %s: %s.\n", home, strings.Join(man.Includes, ", "))
	fmt.Fprintf(stdout, "  journal head: seq=%d hash=%s\n", headSeq, shortHash(headHash))
	if man.FormatVersion < 2 {
		fmt.Fprintf(stdout, "  WARNING: this bundle is from an older version that saved only the journal and catalog.\n")
		fmt.Fprintf(stdout, "           Memory, agents, schedules, workflows and settings are NOT in it.\n")
	}
	for _, r := range man.Redacted {
		fmt.Fprintf(stdout, "  set this secret again: %s\n", r)
	}
	fmt.Fprintf(stdout, "  its schedules, MCP servers and tools are at work again as soon as agezt starts\n")
	fmt.Fprintf(stdout, "  keys are not in a backup: start agezt and give them again in the console, or with `%s provider creds set` and `%s provider reload`\n", brand.CLI, brand.CLI)
	return 0
}

// restoreInto unpacks a backup beside the home's files, checks it, and only then moves it
// in: a damaged archive leaves no half home behind, into which nothing could be restored.
func restoreInto(r io.Reader, home string) (man backupManifest, seq int64, hash string, err error) {
	_, statErr := os.Stat(home)
	if err = os.MkdirAll(home, 0o700); err != nil {
		return man, 0, "", err
	}
	stage, err := os.MkdirTemp(home, ".restore-")
	if err != nil {
		return man, 0, "", err
	}
	var moved []string
	defer func() {
		if err != nil {
			for _, name := range moved {
				_ = os.RemoveAll(filepath.Join(home, name))
			}
		}
		_ = os.RemoveAll(stage)
		if err != nil && os.IsNotExist(statErr) {
			_ = os.Remove(home)
		}
	}()
	if man, err = restoreBackup(r, stage); err != nil {
		return man, 0, "", err
	}
	if seq, hash, err = verifyHomeJournal(stage); err != nil {
		return man, 0, "", fmt.Errorf("the journal in the backup is not intact: %w", err)
	}
	entries, err := os.ReadDir(stage)
	if err != nil {
		return man, 0, "", err
	}
	for _, e := range entries {
		target := filepath.Join(home, e.Name())
		if fi, serr := os.Lstat(target); serr == nil && fi.IsDir() {
			_ = os.Remove(target) // succeeds only when it is empty
		}
		if _, serr := os.Lstat(target); serr == nil {
			err = fmt.Errorf("%s is in the way", target)
			return man, 0, "", err
		}
		if err = os.Rename(filepath.Join(stage, e.Name()), target); err != nil {
			return man, 0, "", err
		}
		moved = append(moved, e.Name())
	}
	return man, seq, hash, nil
}

// restoreBackup unpacks a gzip+tar backup into destHome. Each entry's path is
// validated to stay within destHome and within the known include subtrees, so a
// malicious archive cannot write outside the home (zip-slip) or drop unexpected
// files. Returns the manifest.
func restoreBackup(r io.Reader, destHome string) (backupManifest, error) {
	var man backupManifest
	gz, err := gzip.NewReader(r)
	if err != nil {
		return man, fmt.Errorf("not a gzip archive: %w", err)
	}
	defer gz.Close()
	tr := tar.NewReader(gz)

	cleanDest := filepath.Clean(destHome)
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return man, damaged(err)
		}
		if hdr.Typeflag != tar.TypeReg {
			continue
		}
		name := hdr.Name
		if name == backupManifestName {
			data, _ := io.ReadAll(tr)
			_ = json.Unmarshal(data, &man)
			continue
		}
		// Only known subtrees, no traversal.
		if !isAllowedBackupPath(name) {
			return man, fmt.Errorf("refusing suspicious archive entry %q", name)
		}
		target := filepath.Join(cleanDest, filepath.FromSlash(name))
		if target != cleanDest && !strings.HasPrefix(target, cleanDest+string(os.PathSeparator)) {
			return man, fmt.Errorf("refusing path-traversal entry %q", name)
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			return man, err
		}
		out, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if err != nil {
			return man, fmt.Errorf("write %s: %w", name, err)
		}
		if _, err := io.Copy(out, tr); err != nil {
			out.Close()
			return man, damaged(err)
		}
		if err := out.Close(); err != nil {
			return man, err
		}
	}
	// The end of the stream carries the checksum of all of it.
	if _, err := io.Copy(io.Discard, gz); err != nil {
		return man, damaged(err)
	}
	return man, nil
}

// damaged says in words that an archive ends too early or was changed.
func damaged(err error) error {
	if errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, gzip.ErrChecksum) || errors.Is(err, gzip.ErrHeader) {
		return fmt.Errorf("the backup is damaged or not complete (%w)", err)
	}
	return err
}

// resolveHome returns the override if set, else the configured base dir.
func resolveHome(override string) (string, error) {
	if override != "" {
		return override, nil
	}
	return paths.BaseDir()
}

// verifyHomeJournal opens the home's journal read-only, verifies its chain, and
// returns the head. Used by both backup (refuse a corrupt source) and restore
// (confirm the result boots).
func verifyHomeJournal(home string) (int64, string, error) {
	dir := filepath.Join(home, "journal")
	if segs, _ := filepath.Glob(filepath.Join(dir, "*.jsonl")); len(segs) == 0 {
		return 0, "", fmt.Errorf("no journal at %s", dir)
	}
	j, err := journal.Open(dir, journal.Options{ReadOnly: true})
	if err != nil {
		return 0, "", fmt.Errorf("open journal: %w", err)
	}
	defer j.Close()
	if err := j.Verify(); err != nil {
		return 0, "", fmt.Errorf("journal chain invalid: %w", err)
	}
	seq, hash := j.Head()
	return seq, hash, nil
}
