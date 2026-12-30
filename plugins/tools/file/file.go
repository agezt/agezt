// SPDX-License-Identifier: MIT

package file

// Package documentation lives in doc.go.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
)

// MaxReadBytes caps how much of a single file the tool will return so a
// huge file can't blow the model's context.
const MaxReadBytes = 256 * 1024

// MaxListEntries caps a directory listing.
const MaxListEntries = 1000

// MaxSearchHits caps grep-style search results.
const MaxSearchHits = 200

// MaxScanBytes caps the size of a single file that search/replace will read whole
// into memory, so an agent that grows a workspace file to gigabytes can't OOM the
// daemon by grepping or replacing in it (M427). Generous for real source files.
const MaxScanBytes = 8 * 1024 * 1024

// Tool is the file tool implementation of toolapi.Tool.
type Tool struct {
	root         string // absolute, symlink-resolved
	rollbackBase string // AGEZT home for checkpoint catalog; empty disables checkpoints
}

// New returns a Tool scoped to root. The directory must exist and be
// readable. root is canonicalized so the containment check is robust
// against `..` and symlinks.
func New(root string) (*Tool, error) {
	if root == "" {
		return nil, errors.New("file: root required")
	}
	abs, err := filepath.Abs(root)
	if err != nil {
		return nil, fmt.Errorf("file: abs root: %w", err)
	}
	resolved, err := filepath.EvalSymlinks(abs)
	if err != nil {
		// If the root doesn't exist yet, allow it to be created on first
		// write but use the requested abs path as the containment root.
		if errors.Is(err, fs.ErrNotExist) {
			if mkErr := os.MkdirAll(abs, 0o755); mkErr != nil {
				return nil, fmt.Errorf("file: mkdir root %s: %w", abs, mkErr)
			}
			resolved, err = filepath.EvalSymlinks(abs)
			if err != nil {
				return nil, fmt.Errorf("file: resolve root after mkdir: %w", err)
			}
		} else {
			return nil, fmt.Errorf("file: resolve root %s: %w", abs, err)
		}
	}
	info, err := os.Stat(resolved)
	if err != nil {
		return nil, fmt.Errorf("file: stat root: %w", err)
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("file: root %s is not a directory", resolved)
	}
	return &Tool{root: resolved}, nil
}

// NewWithCheckpoint returns a file tool that writes pre-mutation rollback
// snapshots under baseDir. Tests and embedded callers that need no checkpointing
// can keep using New.
func NewWithCheckpoint(root, baseDir string) (*Tool, error) {
	t, err := New(root)
	if err != nil {
		return nil, err
	}
	t.rollbackBase = baseDir
	return t, nil
}

// Root returns the canonicalized root path.
func (t *Tool) Root() string { return t.root }

// Definition implements toolapi.Tool.
func (t *Tool) Definition() toolapi.ToolDef {
	return toolapi.ToolDef{
		Name: "file",
		Capability: toolapi.ToolCapability{
			// No fallback axis on purpose: an op outside this map is also outside the
			// schema enum above, so it cannot reach a handler. Deferring leaves it on
			// the policy engine's unknown-capability path, which denies — the right
			// answer for a call nobody can service.
			Field: "op",
			ByValue: map[string]string{
				"read":    string(edict.CapFileRead),
				"stat":    string(edict.CapFileRead),
				"search":  string(edict.CapFileRead),
				"list":    string(edict.CapFileList),
				"glob":    string(edict.CapFileList),
				"write":   string(edict.CapFileWrite),
				"append":  string(edict.CapFileWrite),
				"replace": string(edict.CapFileWrite),
				"delete":  string(edict.CapFileDelete),
			},
		},
		Description: "Read, write, list, search, and edit files in the workspace. " +
			"Paths are relative to the workspace root; a path outside it is refused. " +
			"search and glob leave out .git and node_modules unless `path` is in one. Prefer `replace` for small edits over rewriting a whole file. " +
			"To look at several files, read them in one call with `paths`; to change several places in a file, give `edits`.",
		Effect: toolapi.ToolEffect{
			Class: toolapi.EffectReversible,
			PredictedEffects: []string{
				"read workspace files for read/list/search/stat/glob operations",
				"mutate workspace files for write/append/delete/replace operations",
			},
			AffectedResources: []string{"workspace files under " + t.root},
			RollbackNotes:     "Read-only file operations need no rollback. Daemon-registered mutating operations write pre-mutation file.snapshot checkpoints that `agt rollback apply` can restore; otherwise use version control or backups.",
			Confidence:        0.85,
		},
		InputSchema: json.RawMessage(`{
  "type": "object",
  "required": ["op"],
  "properties": {
    "op":   {"type": "string", "enum": ["read","write","append","list","search","stat","delete","replace","glob"]},
    "path": {"type": "string"},
    "paths": {"type": "array", "items": {"type": "string"}, "description": "read: several files at once, at most 20."},
    "content": {"type": "string", "description": "write/append: the text."},
    "pattern": {"type": "string", "description": "For op=search: the text to find in the files. For op=glob: *.go finds files in every folder; src/**/*.{ts,tsx} is matched against the path."},
    "regex": {"type": "boolean", "description": "For op=search: pattern is an RE2 regular expression."},
    "start_line": {"type": "integer", "description": "read: first line, from 1."},
    "end_line": {"type": "integer", "description": "read: last line (default start_line + 200)."},
    "find": {"type": "string", "description": "replace: the exact text; it must be there once, unless all=true."},
    "replacement": {"type": "string", "description": "replace: the new text."},
    "all": {"type": "boolean", "description": "replace: every occurrence."},
    "edits": {"type": "array", "description": "replace: several changes in one file, in place of find; all are made or none.", "items": {"type": "object", "required": ["find", "replacement"], "properties": {"find": {"type": "string"}, "replacement": {"type": "string"}, "all": {"type": "boolean"}}}},
    "max_results": {"type": "integer", "description": "list/search: at most so many."}
  }
}`),
	}
}

type fileInput struct {
	Op          string     `json:"op"`
	Path        string     `json:"path,omitempty"`
	Paths       []string   `json:"paths,omitempty"`
	Content     string     `json:"content,omitempty"`
	Pattern     string     `json:"pattern,omitempty"`
	Find        string     `json:"find,omitempty"`
	Edits       []fileEdit `json:"edits,omitempty"`
	Replacement string     `json:"replacement,omitempty"`
	All         bool       `json:"all,omitempty"`
	Regex       bool       `json:"regex,omitempty"`
	StartLine   int        `json:"start_line,omitempty"`
	EndLine     int        `json:"end_line,omitempty"`
	MaxResults  int        `json:"max_results,omitempty"`
}

// Invoke implements toolapi.Tool.
func (t *Tool) Invoke(ctx context.Context, raw json.RawMessage) (toolapi.Result, error) {
	var in fileInput
	if err := json.Unmarshal(raw, &in); err != nil {
		return toolapi.Result{}, fmt.Errorf("file: parse input: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return toolapi.Result{}, err
	}

	// Per-agent workdir (M792): a run executing AS a named agent whose profile
	// names a workspace subdirectory operates THERE — relative paths rebase
	// under it (and an empty list/glob path means "my directory"). Absolute
	// paths are untouched; full root containment below still applies, and the
	// workdir itself is escape-proofed twice (profile validation + ctx setter).
	if wd := toolapi.WorkdirFromContext(ctx); wd != "" {
		for i, p := range in.Paths {
			if p != "" && !filepath.IsAbs(p) {
				in.Paths[i] = filepath.Join(wd, p)
			}
		}
		if in.Path == "" {
			if len(in.Paths) == 0 {
				in.Path = wd
			}
		} else if !filepath.IsAbs(in.Path) {
			in.Path = filepath.Join(wd, in.Path)
		}
	}

	if len(in.Paths) > 0 && in.Op != "read" {
		return errResult("paths is only for op=read; give one path"), nil
	}
	if len(in.Edits) > 0 && in.Op != "replace" {
		return errResult("edits is only for op=replace; nothing was changed"), nil
	}
	switch in.Op {
	case "write", "append":
		// Without this a forgotten field empties a file.
		var given struct{ Content *string }
		if _ = json.Unmarshal(raw, &given); given.Content == nil {
			return errResult(in.Op + ": content is required; nothing was changed. An empty string makes an empty file."), nil
		}
	}
	switch in.Op {
	case "read":
		if len(in.Paths) > 0 {
			return t.doReadSeveral(ctx, in)
		}
		return t.doRead(in)
	case "write":
		return t.doWrite(ctx, in, false)
	case "append":
		return t.doWrite(ctx, in, true)
	case "list":
		return t.doList(in)
	case "search":
		return t.doSearch(in)
	case "stat":
		return t.doStat(in)
	case "delete":
		return t.doDelete(ctx, in)
	case "replace":
		return t.doReplace(ctx, in)
	case "glob":
		return t.doGlob(in)
	case "":
		return errResult("op is required"), nil
	default:
		return errResult(fmt.Sprintf("unknown op %q", in.Op)), nil
	}
}
