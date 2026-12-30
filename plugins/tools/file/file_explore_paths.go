// SPDX-License-Identifier: MIT

package file

// File-tool path-resolution + result helpers: resolve +
// resolveNewWithinRoot + entryEscapesRoot + withinRoot + errResult +
// fileObservation. Carved out of file_explore.go during the Day 189
// god-file split so the explore file can stay focused on the four
// READ methods and the delete file can stay focused on doDelete.
// Public API unchanged.

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/agezt/agezt/kernel/contract/toolapi"
)

func (t *Tool) resolve(rel string) (string, error) {
	if rel == "" {
		return "", errors.New("path required")
	}
	var clean string
	if filepath.IsAbs(rel) {
		c, err := filepath.Abs(rel)
		if err != nil {
			return "", fmt.Errorf("resolve abs: %w", err)
		}
		clean = c
	} else {
		c, err := filepath.Abs(filepath.Join(t.root, rel))
		if err != nil {
			return "", fmt.Errorf("resolve: %w", err)
		}
		clean = c
	}
	// Resolve symlinks ONLY if the target exists; we need to allow writing
	// to new files inside root without failing the symlink check. This applies
	// to BOTH relative and absolute in-root paths (M252): the absolute branch
	// previously skipped symlink resolution, so a symlink inside root pointing
	// outside root was blocked when reached by its relative path but slipped
	// through when reached by its absolute path — a containment bypass.
	if _, err := os.Lstat(clean); err == nil {
		resolved, err := filepath.EvalSymlinks(clean)
		if err != nil {
			return "", fmt.Errorf("resolve symlink: %w", err)
		}
		if !withinRoot(t.root, resolved) {
			return "", fmt.Errorf("%w: %s (resolved to %s)", ErrEscape, rel, resolved)
		}
		return resolved, nil
	}
	// New file/dir: the target doesn't exist yet (EvalSymlinks would fail), so
	// resolve the deepest ANCESTOR that does exist and verify its real location
	// is inside root. A lexical-only check here would miss a symlinked parent
	// directory — e.g. writing "link/new.txt" where "<root>/link" -> /etc would
	// place the new file outside root (M253).
	return t.resolveNewWithinRoot(clean, rel)
}

// resolveNewWithinRoot canonicalizes a not-yet-existing path by symlink-
// resolving its deepest existing ancestor and confirming the result stays in
// root, then re-appending the non-existent suffix (which has no symlinks).
func (t *Tool) resolveNewWithinRoot(clean, rel string) (string, error) {
	dir := filepath.Dir(clean)
	suffix := filepath.Base(clean)
	for {
		if _, err := os.Lstat(dir); err == nil {
			resolvedDir, err := filepath.EvalSymlinks(dir)
			if err != nil {
				return "", fmt.Errorf("resolve symlink: %w", err)
			}
			if !withinRoot(t.root, resolvedDir) {
				return "", fmt.Errorf("%w: %s (parent resolves to %s)", ErrEscape, rel, resolvedDir)
			}
			final := filepath.Join(resolvedDir, suffix)
			if !withinRoot(t.root, final) {
				return "", fmt.Errorf("%w: %s", ErrEscape, rel)
			}
			return final, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break // reached the filesystem root without an existing ancestor
		}
		suffix = filepath.Join(filepath.Base(dir), suffix)
		dir = parent
	}
	// No existing ancestor (root always exists, so this is a safety net).
	if !withinRoot(t.root, clean) {
		return "", fmt.Errorf("%w: %s", ErrEscape, rel)
	}
	return clean, nil
}

// withinRoot reports whether child is the root or a descendant of it. Both
// arguments must be already-canonicalized absolute paths.
// entryEscapesRoot reports whether a walked entry is a symlink whose real target
// resolves outside the tool's root. WalkDir lstat-types entries (it never follows a
// link), so a symlink-to-file passes the d.IsDir() check and a later os.ReadFile would
// FOLLOW it out of the workspace — the per-op resolve() containment never runs during
// a walk. search/glob must re-check each link or they become an arbitrary-file-read
// primitive via an in-root symlink (M427). An unresolvable link is also skipped.
func (t *Tool) entryEscapesRoot(p string, d fs.DirEntry) bool {
	if d.Type()&fs.ModeSymlink == 0 {
		return false
	}
	resolved, err := filepath.EvalSymlinks(p)
	if err != nil {
		return true
	}
	return !withinRoot(t.root, resolved)
}

func withinRoot(root, child string) bool {
	rel, err := filepath.Rel(root, child)
	if err != nil {
		return false
	}
	// On Windows, filepath.Rel may produce paths like "..\\foo" — any
	// path starting with ".." escapes.
	if rel == "." {
		return true
	}
	return !strings.HasPrefix(rel, "..") && rel != ".."
}

func errResult(msg string) toolapi.Result {
	return toolapi.Result{Output: msg, IsError: true}
}

func fileObservation(path, output string) toolapi.Result {
	path = strings.TrimSpace(path)
	if path == "" {
		path = "."
	}
	return toolapi.Result{
		Output:            output,
		ObservationTrust:  toolapi.ObservationUntrusted,
		ObservationSource: "workspace:" + filepath.ToSlash(path),
	}
}

// pathError says in plain words why a path could not be read. It leaves out where the
// workspace is on the disk.
func (t *Tool) pathError(path string, err error) toolapi.Result {
	if errors.Is(err, fs.ErrNotExist) {
		return errResult(path + " does not exist. op=list shows a folder, op=glob finds a file.")
	}
	var pe *fs.PathError
	if errors.As(err, &pe) {
		err = pe.Err
	}
	return errResult(path + ": " + err.Error())
}

// isBinary looks at the start of a file. A file that cannot be opened is not judged here.
func (t *Tool) isBinary(p string) bool {
	f, err := openFileNoFollow(p, os.O_RDONLY, 0, t.root)
	if err != nil {
		return false
	}
	defer f.Close()
	head, _ := readUpTo(f, sniffBytes)
	return looksBinary(head)
}

const (
	sniffBytes = 8 << 10
	// maxHitText bounds a line of a search result: a minified file is one line.
	maxHitText = 400
)

// looksBinary uses the rule of git: a zero byte near the start.
func looksBinary(data []byte) bool {
	return bytes.IndexByte(data[:min(len(data), sniffBytes)], 0) >= 0
}

// globPattern turns a pattern into an expression over a path with forward slashes: *
// and ? stay in one folder, ** crosses folders, and {a,b} is one of several. A pattern
// without a slash is about the file's name, in any folder.
func globPattern(pattern string) (*regexp.Regexp, error) {
	pattern = strings.TrimPrefix(strings.ReplaceAll(pattern, `\`, "/"), "./")
	if !strings.Contains(pattern, "/") {
		pattern = "**/" + pattern
	}
	var b strings.Builder
	b.WriteString("^")
	inClass, inBraces := false, false
	for i := 0; i < len(pattern); i++ {
		c := pattern[i]
		switch {
		case inClass:
			if (c == '!' || c == '^') && pattern[i-1] == '[' {
				c = '^'
				// Negation must not turn a single filename character into a
				// directory separator. Keep a leading dash literal.
				if i+1 < len(pattern) && pattern[i+1] != ']' {
					b.WriteString("^/")
					if pattern[i+1] == '-' {
						b.WriteByte('\\')
					}
					continue
				}
			}
			inClass = c != ']'
			b.WriteByte(c)
		case strings.HasPrefix(pattern[i:], "**/"):
			b.WriteString("(?:.*/)?")
			i += 2
		case strings.HasPrefix(pattern[i:], "**"):
			b.WriteString(".*")
			i++
		case c == '*':
			b.WriteString("[^/]*")
		case c == '?':
			b.WriteString("[^/]")
		case c == '[':
			inClass = true
			b.WriteByte(c)
		case c == '{':
			inBraces = true
			b.WriteString("(?:")
		case c == '}' && inBraces:
			inBraces = false
			b.WriteByte(')')
		case c == ',' && inBraces:
			b.WriteByte('|')
		default:
			b.WriteString(regexp.QuoteMeta(pattern[i : i+1]))
		}
	}
	b.WriteString("$")
	return regexp.Compile(b.String())
}
