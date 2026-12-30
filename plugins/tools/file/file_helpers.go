// SPDX-License-Identifier: MIT

package file

// Provenance: file_helpers.go: doRead + doReadRange split off from file.go during
//             the Day 211 god-file refactor (#137). Public API unchanged.

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/toolapi"
)

// ----- ops -----

func (t *Tool) doRead(in fileInput) (toolapi.Result, error) {
	p, err := t.resolve(in.Path)
	if err != nil {
		return errResult(err.Error()), nil
	}
	info, err := os.Stat(p)
	if err != nil {
		return t.pathError(in.Path, err), nil
	}
	if info.IsDir() {
		return errResult(in.Path + " is a directory; use op=list"), nil
	}
	// Line-range read (M117): page a region of a file rather than the whole
	// thing — essential for large files (where the default read truncates to the
	// first MaxReadBytes) and for reading around a `search` hit.
	if t.isBinary(p) {
		return errResult(fmt.Sprintf("%s is not text (%d bytes). Open it with a program: code_exec or shell.", in.Path, info.Size())), nil
	}
	if in.StartLine > 0 || in.EndLine > 0 {
		return t.doReadRange(in, p)
	}
	if info.Size() > MaxReadBytes {
		// Partial read with a notice.
		f, err := openFileNoFollow(p, os.O_RDONLY, 0, t.root)
		if err != nil {
			return errResult("read: " + err.Error()), nil
		}
		defer f.Close()
		// One byte of lookahead tells us if the cap falls inside a UTF-8 rune.
		buf, rerr := readUpTo(f, MaxReadBytes+1)
		if rerr != nil {
			return errResult("read: " + rerr.Error()), nil
		}
		prefix := strutil.Ellipsis(string(buf), MaxReadBytes, "")
		out := fmt.Sprintf("[file truncated: showing first %d of %d bytes]\n%s",
			len(prefix), info.Size(), prefix)
		return fileObservation(in.Path, out), nil
	}
	f, err := openFileNoFollow(p, os.O_RDONLY, 0, t.root)
	if err != nil {
		return errResult("read: " + err.Error()), nil
	}
	defer f.Close()
	data, err := io.ReadAll(f)
	if err != nil {
		return errResult("read: " + err.Error()), nil
	}
	return fileObservation(in.Path, string(data)), nil
}

// defaultReadRangeLines is the window size when only start_line is given.
const defaultReadRangeLines = 200

// maxReadRangeLines caps a single line-range read.
const maxReadRangeLines = 5000

// doReadRange returns lines [start_line, end_line] of a file (M117), bounded by
// maxReadRangeLines and MaxReadBytes. The output is the raw line content (usable
// directly for a follow-up `replace`) under a "[lines X-Y]" header.
func (t *Tool) doReadRange(in fileInput, p string) (toolapi.Result, error) {
	start := in.StartLine
	if start < 1 {
		start = 1
	}
	end := in.EndLine
	if end <= 0 {
		end = start + defaultReadRangeLines - 1
	}
	if end < start {
		return errResult("read: end_line is before start_line"), nil
	}
	if end-start+1 > maxReadRangeLines {
		end = start + maxReadRangeLines - 1
	}

	f, err := openFileNoFollow(p, os.O_RDONLY, 0, t.root)
	if err != nil {
		return errResult("read: " + err.Error()), nil
	}
	defer f.Close()
	line := 0
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 0, 64*1024), 4*1024*1024) // tolerate long lines
	// Use ScanLines for boundaries, but keep the exact bytes for replace.
	sc.Split(func(data []byte, atEOF bool) (int, []byte, error) {
		advance, token, err := bufio.ScanLines(data, atEOF)
		if token != nil {
			token = data[:advance]
		} else if line+1 < start && !atEOF && len(data) > 1 {
			// Discard skipped line fragments. Keep one byte so an unterminated
			// final line is still counted when the next read reaches EOF.
			return len(data) - 1, nil, nil
		}
		return advance, token, err
	})

	var b strings.Builder
	emitted := 0
	truncated := false
	for line < end && sc.Scan() {
		line++
		if line < start {
			continue
		}
		if b.Len()+len(sc.Bytes()) > MaxReadBytes {
			truncated = true
			break
		}
		b.Write(sc.Bytes())
		emitted++
	}
	if emitted == 0 && (truncated || sc.Err() == bufio.ErrTooLong) {
		return errResult(fmt.Sprintf("read: line %d exceeds the %d byte limit", start, MaxReadBytes)), nil
	}
	if err := sc.Err(); err != nil {
		return errResult("scan: " + err.Error()), nil
	}
	if emitted == 0 {
		return errResult(fmt.Sprintf("read: no lines in range [%d,%d]; file has %d line(s)", start, end, line)), nil
	}
	header := fmt.Sprintf("[lines %d-%d]", start, start+emitted-1)
	if truncated {
		header += " [truncated at byte cap]"
	}
	return fileObservation(in.Path, header+"\n"+b.String()), nil
}
