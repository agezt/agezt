// SPDX-License-Identifier: MIT

package file

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSeveralEditsInOneCall(t *testing.T) {
	tool := newTool(t)
	put(t, tool, "a.txt", "one two two three")
	out := invoke(t, tool, fileInput{Op: "replace", Path: "a.txt", Edits: []fileEdit{
		{Find: "one", Replacement: "1"},
		{Find: "two", Replacement: "2", All: true},
		{Find: "1 2", Replacement: "first"}, // sees what the edits before it made
	}})
	if got := readBack(t, tool, "a.txt"); got != "first 2 three" {
		t.Fatalf("file is %q", got)
	}
	if !strings.Contains(out, "4") {
		t.Errorf("answer does not count the places: %s", out)
	}
}

func TestSeveralEditsAreMadeAllOrNone(t *testing.T) {
	tool := newTool(t)
	const before = "one two two"
	for name, c := range map[string]struct {
		in   fileInput
		want string
	}{
		"missing":   {fileInput{Edits: []fileEdit{{Find: "one", Replacement: "1"}, {Find: "nine", Replacement: "9"}}}, "edit 2 of 2: 'find' is not in a.txt"},
		"ambiguous": {fileInput{Edits: []fileEdit{{Find: "one", Replacement: "1"}, {Find: "two", Replacement: "2"}}}, "edit 2 of 2: 'find' matches 2 times"},
		"empty":     {fileInput{Edits: []fileEdit{{Find: "one", Replacement: "1"}, {}}}, "edit 2 of 2: 'find' must be non-empty"},
		"same":      {fileInput{Edits: []fileEdit{{Find: "one", Replacement: "one"}}}, "identical"},
		"both":      {fileInput{Find: "one", Replacement: "1", Edits: []fileEdit{{Find: "one", Replacement: "1"}}}, "either find or edits"},
	} {
		put(t, tool, "a.txt", before)
		c.in.Op, c.in.Path = "replace", "a.txt"
		invokeExpectErr(t, tool, c.in, c.want)
		if got := readBack(t, tool, "a.txt"); got != before {
			t.Errorf("%s: file is %q", name, got)
		}
	}
	invokeExpectErr(t, tool, fileInput{Op: "delete", Path: "a.txt", Edits: []fileEdit{{Find: "one", Replacement: "1"}}}, "only for op=replace")
	if got := readBack(t, tool, "a.txt"); got != before {
		t.Errorf("delete with edits: file is %q", got)
	}
}

// Each edit may multiply what the one before made; the size is checked before the text is built.
func TestEditsCannotBlowUpAFile(t *testing.T) {
	tool := newTool(t)
	before := strings.Repeat("a", 1000)
	put(t, tool, "a.txt", before)
	grow := fileEdit{Find: "a", Replacement: strings.Repeat("a", 1000), All: true}
	invokeExpectErr(t, tool, fileInput{Op: "replace", Path: "a.txt", Edits: []fileEdit{grow, grow, grow, grow}}, "would become larger")
	invokeExpectErr(t, tool, fileInput{Op: "replace", Path: "a.txt", Edits: make([]fileEdit, maxEdits+1)}, "at most 50")
	if readBack(t, tool, "a.txt") != before {
		t.Error("a refused replace changed the file")
	}
}

func TestSeveralEditsKeepWindowsLineEnds(t *testing.T) {
	tool := newTool(t)
	put(t, tool, "a.txt", "a\r\nb\r\nc\r\n")
	invoke(t, tool, fileInput{Op: "replace", Path: "a.txt", Edits: []fileEdit{
		{Find: "a\nb", Replacement: "A\nB"}, {Find: "B\nc", Replacement: "B\nC"},
	}})
	if got := readBack(t, tool, "a.txt"); got != "A\r\nB\r\nC\r\n" {
		t.Fatalf("file is %q", got)
	}
}

func readBack(t *testing.T, tool *Tool, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(tool.root, name))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}
