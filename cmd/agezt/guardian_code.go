// SPDX-License-Identifier: MIT

package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"sort"
	"strings"

	"github.com/agezt/agezt/kernel/contract/toolforgeapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
)

// noCodeToReview is the answer of a nightly code review that had nothing to look at.
const noCodeToReview = "No tool and no code in the workspace changed since the last review, so no model was asked."

// maxReviewScan is how many files the check looks at. In a larger workspace the
// guardian looks for itself.
const maxReviewScan = 50000

// codeExts are the files the check takes for code. A file without an extension counts
// too: scripts, Makefiles.
var codeExts = map[string]bool{
	"": true, ".bash": true, ".bat": true, ".c": true, ".cc": true, ".cjs": true, ".cmd": true, ".cpp": true, ".cs": true,
	".css": true, ".dart": true, ".ex": true, ".exs": true, ".go": true, ".h": true, ".hpp": true, ".html": true, ".ipynb": true,
	".java": true, ".js": true, ".jsx": true, ".kt": true, ".lua": true, ".mjs": true, ".mod": true, ".php": true, ".pl": true,
	".ps1": true, ".py": true, ".r": true, ".rb": true, ".rs": true, ".scala": true, ".sh": true, ".sql": true, ".svelte": true,
	".swift": true, ".tf": true, ".toml": true, ".ts": true, ".tsx": true, ".vue": true, ".yaml": true, ".yml": true, ".zig": true,
}

// notWritten are folders whose files programs put there, not agents. A shell on Windows
// keeps its own files under AppData in the workspace.
var notWritten = map[string]bool{".git": true, "node_modules": true, "AppData": true, ".cache": true, ".npm": true, ".venv": true, "venv": true, "__pycache__": true}

// codeFingerprintKey is where a firing of the review records what code there was.
const codeFingerprintKey = "code_fingerprint"

// codeReview says whether the nightly review of the agents' code can be left out,
// because the tools they forged and the code in the workspace are what they were when
// the last completed review began. fingerprint goes into the record of the firing, for
// the next one to compare with; whenever the check cannot tell, it is empty and the
// guardian looks for itself.
//
// What the review itself changes is looked at once more, together with what others
// wrote meanwhile.
func codeReview(k *kernelruntime.Kernel, workspace, scheduleID string) (fingerprint string, leaveOut bool) {
	var tools []toolforgeapi.ScriptTool
	if forge := k.ToolForge(); forge != nil {
		tools = forge.List()
	}
	now, found, err := fingerprintCode(workspace, tools)
	if err != nil {
		return "", false
	}
	if found == 0 {
		return now, true
	}
	last, err := lastCompletedFiring(k.Journal(), scheduleID)
	return now, err == nil && last.code == now
}

// firing is one firing of a schedule: when it began, how far the journal reached when it
// looked and, of a code review, what code there was.
type firing struct {
	at, seq int64
	code    string
}

// lastCompletedFiring is the last firing of the schedule that ran to its end. When there
// is none, it lies before the start of the journal.
func lastCompletedFiring(j *journal.Journal, scheduleID string) (firing, error) {
	last := firing{seq: -1}
	var failed error
	err := j.RangeBack(scheduleID, 0, func(e *event.Event) bool {
		if e.Kind != event.KindScheduleFired || e.CorrelationID == "" {
			return true
		}
		// The id is only a text somewhere in the event: another schedule may name it.
		var fired struct {
			ID   string `json:"schedule_id"`
			Code string `json:"code_fingerprint"`
			Seq  *int64 `json:"looked_to_seq"`
		}
		if json.Unmarshal(e.Payload, &fired) != nil || fired.ID != scheduleID {
			return true
		}
		completed := false
		failed = j.RangeRun(e.CorrelationID, func(r *event.Event) bool {
			completed = r.Kind == event.KindTaskCompleted
			return !completed
		})
		if completed {
			last = firing{at: e.TSUnixMS, seq: e.Seq, code: fired.Code}
			if fired.Seq != nil {
				last.seq = *fired.Seq
			}
		}
		return !completed && failed == nil
	})
	return last, errors.Join(err, failed)
}

var errNotSure = errors.New("more than the check looks at")

// fingerprintCode sums up the tools and the files of code below root by name, size and
// time, and counts them.
func fingerprintCode(root string, tools []toolforgeapi.ScriptTool) (string, int, error) {
	sum, seen, found := sha256.New(), 0, 0
	sort.Slice(tools, func(i, j int) bool { return tools[i].ID < tools[j].ID })
	for _, t := range tools {
		found++
		fmt.Fprintf(sum, "tool %q %d\n", t.ID, t.UpdatedMS)
	}
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			if path == root && errors.Is(err, fs.ErrNotExist) {
				return nil // nothing was ever written
			}
			return err
		}
		if seen++; seen > maxReviewScan {
			return errNotSure
		}
		if d.IsDir() {
			if notWritten[d.Name()] {
				return filepath.SkipDir
			}
			return nil
		}
		if d.Type()&fs.ModeSymlink != 0 {
			return errNotSure // what it leads to is not looked at
		}
		if !codeExts[strings.ToLower(filepath.Ext(d.Name()))] {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		found++
		fmt.Fprintf(sum, "file %q %d %d\n", path, info.Size(), info.ModTime().UnixNano())
		return nil
	})
	if err != nil {
		return "", 0, err
	}
	return hex.EncodeToString(sum.Sum(nil)), found, nil
}
