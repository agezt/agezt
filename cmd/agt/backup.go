// SPDX-License-Identifier: MIT

package main

// Provenance: Package main: `agt backup` (the CLI dispatcher) + `agt backup inspect`
//             — backupManifest + backupEntry types. The read/build helpers
//             (inspectBackup + createBackup + writeTarFile) moved to backup_lib.go.
//             Day-211 god-file split. Public API unchanged.

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/atomicfile"
	"github.com/agezt/agezt/internal/brand"
)

// backupManifest is the metadata entry written at the root of a backup archive
// (M113). It records what the bundle holds and the journal head at backup time
// so a restore can sanity-check it.
type backupManifest struct {
	Tool           string   `json:"tool"`
	FormatVersion  int      `json:"format_version"`
	CreatedUnixMS  int64    `json:"created_unix_ms"`
	Includes       []string `json:"includes"`
	JournalHeadSeq int64    `json:"journal_head_seq"`
	JournalHeadHsh string   `json:"journal_head_hash"`
	// Skipped and Redacted (format v2) say what a restore will not bring back.
	Skipped  []backupSkip `json:"skipped,omitempty"`
	Redacted []string     `json:"redacted,omitempty"`
}

const backupManifestName = "backup-manifest.json"

// cmdBackup implements `agt backup [--home <dir>] [--out <file>]` (M113) — a
// portable home snapshot for node migration / archival, without credentials.
// Runs offline (no daemon). What it captures and leaves out is backup_layout.go.
func cmdBackup(args []string, stdout, stderr io.Writer) int {
	if len(args) > 0 && args[0] == "inspect" {
		return cmdBackupInspect(args[1:], stdout, stderr)
	}
	homeOverride := ""
	outPath := "agezt-backup.tar.gz"
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case a == "--home":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s backup: --home needs a directory\n", brand.CLI)
				return 2
			}
			i++
			homeOverride = args[i]
		case strings.HasPrefix(a, "--home="):
			homeOverride = strings.TrimPrefix(a, "--home=")
		case a == "--out":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s backup: --out needs a file path\n", brand.CLI)
				return 2
			}
			i++
			outPath = args[i]
		case strings.HasPrefix(a, "--out="):
			outPath = strings.TrimPrefix(a, "--out=")
		case a == "-h" || a == "--help":
			fmt.Fprintf(stdout, "usage: %s backup [--home <dir>] [--out <file>]\n", brand.CLI)
			fmt.Fprintf(stdout, "       %s backup inspect <file> [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "write a portable home snapshot: journal, memory, agents, schedules, workflows, settings...\n")
			fmt.Fprintf(stdout, "  --out <file>  archive path (default agezt-backup.tar.gz)\n")
			fmt.Fprintf(stdout, "  inspect       show a bundle's manifest + contents without restoring it\n")
			fmt.Fprintf(stdout, "keys, tokens and passwords are left out; the workspace directory is not included\nthe daemon may run meanwhile\n")
			return 0
		default:
			fmt.Fprintf(stderr, "%s backup: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}

	home, err := resolveHome(homeOverride)
	if err != nil {
		fmt.Fprintf(stderr, "%s backup: %v\n", brand.CLI, err)
		return 1
	}

	// Verify the journal chain before backing up a corrupt one.
	headSeq, headHash, verr := verifyHomeJournal(home)
	if verr != nil {
		fmt.Fprintf(stderr, "%s backup: %v\n", brand.CLI, verr)
		return 1
	}

	// The archive is a STREAM (tar + gzip), so it cannot go through
	// atomicfile.WriteFile's []byte. The streaming writer gives it the same
	// guarantees: a unique temp, fsynced, renamed into place — so a failed
	// backup leaves the PREVIOUS good archive intact. That is why the old
	// "os.Remove(outPath) on error" cleanup is gone: under an atomic write
	// the target still holds the last good archive, and removing it would
	// destroy exactly what the operator needs.
	var man backupManifest
	err = atomicfile.WriteStream(outPath, 0o600, func(w io.Writer) error {
		var werr error
		man, werr = createBackup(home, w, headSeq, headHash, time.Now())
		return werr
	})
	if err != nil {
		fmt.Fprintf(stderr, "%s backup: %v\n", brand.CLI, err)
		return 1
	}
	fmt.Fprintf(stdout, "Backed up into %s: %s.\n", outPath, strings.Join(man.Includes, ", "))
	fmt.Fprintf(stdout, "  journal head: seq=%d hash=%s\n", man.JournalHeadSeq, shortHash(man.JournalHeadHsh))
	for _, file := range setAsideParts(home) {
		fmt.Fprintf(stdout, "  a damaged part of the history is in it as a file: %s\n", filepath.Base(file))
	}
	for _, s := range man.Skipped {
		fmt.Fprintf(stdout, "  not included: %s (%s)\n", s.Name, s.Reason)
	}
	for _, r := range man.Redacted {
		fmt.Fprintf(stdout, "  secret left blank: %s\n", r)
	}
	fmt.Fprintf(stdout, "  restore with: %s restore %s --home <fresh-dir>\n", brand.CLI, outPath)
	return 0
}

// backupEntry is one file recorded inside a backup archive, as surfaced by
// `agt backup inspect`. OK is false for an entry outside the known include
// subtrees (a sign of a tampered or foreign archive).
type backupEntry struct {
	Name string `json:"name"`
	Size int64  `json:"size"`
	OK   bool   `json:"within_known_subtree"`
}

// cmdBackupInspect implements `agt backup inspect <file> [--json]` (M266) — an
// OFFLINE read of a backup bundle's manifest and contents WITHOUT unpacking it,
// so an operator can confirm which home/journal-head a bundle holds (and that it
// is not tampered) before restoring it onto a fresh host. Mirrors
// `agt journal verify --bundle` for the whole-home backup format.
func cmdBackupInspect(args []string, stdout, stderr io.Writer) int {
	bundlePath := ""
	asJSON := false
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case a == "--json":
			asJSON = true
		case a == "-h" || a == "--help":
			fmt.Fprintf(stdout, "usage: %s backup inspect <file> [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "show a backup bundle's manifest and contents without restoring it\n")
			return 0
		case strings.HasPrefix(a, "-"):
			fmt.Fprintf(stderr, "%s backup inspect: unexpected flag %q\n", brand.CLI, a)
			return 2
		default:
			if bundlePath != "" {
				fmt.Fprintf(stderr, "%s backup inspect: unexpected arg %q (one bundle path)\n", brand.CLI, a)
				return 2
			}
			bundlePath = a
		}
	}
	if bundlePath == "" {
		fmt.Fprintf(stderr, "%s backup inspect: a bundle path is required\n", brand.CLI)
		return 2
	}

	f, err := os.Open(bundlePath)
	if err != nil {
		fmt.Fprintf(stderr, "%s backup inspect: open %s: %v\n", brand.CLI, bundlePath, err)
		return 1
	}
	defer f.Close()
	man, entries, ierr := inspectBackup(f)
	if ierr != nil {
		fmt.Fprintf(stderr, "%s backup inspect: %v\n", brand.CLI, ierr)
		return 1
	}

	var total int64
	suspicious := 0
	for _, e := range entries {
		total += e.Size
		if !e.OK {
			suspicious++
		}
	}

	if asJSON {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(map[string]any{
			"path":               bundlePath,
			"manifest":           man,
			"entries":            entries,
			"file_count":         len(entries),
			"total_bytes":        total,
			"suspicious_entries": suspicious,
		})
		return 0
	}

	fmt.Fprintf(stdout, "backup:       %s\n", bundlePath)
	tool := man.Tool
	if tool == "" {
		tool = "(unknown)"
	}
	fmt.Fprintf(stdout, "tool:         %s (format v%d)\n", tool, man.FormatVersion)
	if man.CreatedUnixMS > 0 {
		fmt.Fprintf(stdout, "created:      %s\n", time.UnixMilli(man.CreatedUnixMS).Format("2006-01-02 15:04:05"))
	}
	fmt.Fprintf(stdout, "journal head: seq=%d hash=%s\n", man.JournalHeadSeq, shortHash(man.JournalHeadHsh))
	if len(man.Includes) > 0 {
		fmt.Fprintf(stdout, "includes:     %s\n", strings.Join(man.Includes, " + "))
	}
	fmt.Fprintf(stdout, "contents:     %d file(s), %s\n", len(entries), humanBytes(total))

	const maxList = 20
	for i, e := range entries {
		if i >= maxList {
			fmt.Fprintf(stdout, "  ... and %d more\n", len(entries)-maxList)
			break
		}
		flag := ""
		if !e.OK {
			flag = "  (!) unexpected path"
		}
		fmt.Fprintf(stdout, "  %-34s %10s%s\n", e.Name, humanBytes(e.Size), flag)
	}

	if suspicious > 0 {
		fmt.Fprintf(stderr, "%s backup inspect: %d entry(ies) outside the known subtrees — this bundle may be tampered; `%s restore` will refuse it\n",
			brand.CLI, suspicious, brand.CLI)
		return 1
	}
	fmt.Fprintf(stdout, "restore with: %s restore %s --home <fresh-dir>\n", brand.CLI, bundlePath)
	return 0
}
