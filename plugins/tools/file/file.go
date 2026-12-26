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
			"search and glob leave out .git and node_modules unless `path` is in one. Prefer `replace` for small edits over rewriting a whole file.",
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
    "path": {"type": "string", "description": "Path relative to the workspace root."},
    "content": {"type": "string", "description": "For write/append: the bytes to write."},
    "pattern": {"type": "string", "description": "For search: a substring (or RE2 regex when regex=true) to grep for. For glob: a file pattern such as *.go, which finds files in every folder, or src/**/*.{ts,tsx}, which is matched against the path."},
    "regex": {"type": "boolean", "description": "For search: treat 'pattern' as an RE2 regular expression instead of a literal substring."},
    "start_line": {"type": "integer", "description": "For read: 1-based first line to return (pages a large file; pair with search)."},
    "end_line": {"type": "integer", "description": "For read: 1-based last line to return (default: start_line + 200)."},
    "find": {"type": "string", "description": "For replace: the exact substring to find. Must be unique unless all=true."},
    "replacement": {"type": "string", "description": "For replace: the text to substitute for 'find'."},
    "all": {"type": "boolean", "description": "For replace: replace every occurrence instead of requiring a single unique match."},
    "max_results": {"type": "integer", "description": "For list/search: cap the entries returned."}
  }
}`),
	}
}

type fileInput struct {
	Op          string `json:"op"`
	Path        string `json:"path,omitempty"`
	Content     string `json:"content,omitempty"`
	Pattern     string `json:"pattern,omitempty"`
	Find        string `json:"find,omitempty"`
	Replacement string `json:"replacement,omitempty"`
	All         bool   `json:"all,omitempty"`
	Regex       bool   `json:"regex,omitempty"`
	StartLine   int    `json:"start_line,omitempty"`
	EndLine     int    `json:"end_line,omitempty"`
	MaxResults  int    `json:"max_results,omitempty"`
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
		if in.Path == "" {
			in.Path = wd
		} else if !filepath.IsAbs(in.Path) {
			in.Path = filepath.Join(wd, in.Path)
		}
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
