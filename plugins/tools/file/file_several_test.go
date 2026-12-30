// SPDX-License-Identifier: MIT

package file

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/toolapi"
)

func put(t *testing.T, tool *Tool, name, text string) {
	t.Helper()
	p := filepath.Join(tool.root, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func readSeveral(t *testing.T, ctx context.Context, tool *Tool, in fileInput) toolapi.Result {
	t.Helper()
	in.Op = "read"
	raw, err := json.Marshal(in)
	if err != nil {
		t.Fatal(err)
	}
	res, err := tool.Invoke(ctx, raw)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestReadSeveralFilesAtOnce(t *testing.T) {
	tool := newTool(t)
	put(t, tool, "shop/report.py", "print(1)")
	put(t, tool, "shop/README.md", "# Shop\n")

	res := readSeveral(t, context.Background(), tool, fileInput{
		Path: "shop/report.py", Paths: []string{"shop/README.md", "shop/none.csv", "../outside.txt"},
	})
	if res.IsError {
		t.Fatalf("one missing file must not spoil the others: %s", res.Output)
	}
	for _, want := range []string{
		"=== shop/report.py ===\nprint(1)\n=== shop/README.md ===\n# Shop\n=== shop/none.csv ===\nshop/none.csv does not exist",
		"=== ../outside.txt ===\n",
	} {
		if !strings.Contains(res.Output, want) {
			t.Errorf("missing %q in:\n%s", want, res.Output)
		}
	}
	if res.ObservationTrust != toolapi.ObservationUntrusted || !strings.Contains(res.ObservationSource, "shop/README.md") {
		t.Errorf("trust %q source %q", res.ObservationTrust, res.ObservationSource)
	}
}

func TestReadSeveralStaysInsideTheWorkspace(t *testing.T) {
	tool := newTool(t)
	secret := filepath.Join(t.TempDir(), "secret.txt")
	if err := os.WriteFile(secret, []byte("hush"), 0o600); err != nil {
		t.Fatal(err)
	}
	put(t, tool, "a.txt", "a")
	res := readSeveral(t, context.Background(), tool, fileInput{Paths: []string{"a.txt", secret}})
	if strings.Contains(res.Output, "hush") || !strings.Contains(res.Output, "=== a.txt ===\na\n") {
		t.Fatalf("got: %s", res.Output)
	}
	if res := readSeveral(t, context.Background(), tool, fileInput{Paths: []string{secret, "none.txt"}}); !res.IsError {
		t.Fatalf("nothing was read, yet no error: %s", res.Output)
	}
}

func TestReadSeveralInTheAgentsOwnFolder(t *testing.T) {
	tool := newTool(t)
	put(t, tool, "research/a.txt", "mine a")
	put(t, tool, "research/b.txt", "mine b")
	put(t, tool, "a.txt", "root a")
	ctx := toolapi.WithWorkdir(context.Background(), "research")
	for name, in := range map[string]fileInput{
		"paths alone": {Paths: []string{"a.txt", "b.txt"}},
		"with a path": {Path: "a.txt", Paths: []string{"b.txt"}},
	} {
		res := readSeveral(t, ctx, tool, in)
		if res.IsError || !strings.Contains(res.Output, "mine a") || !strings.Contains(res.Output, "mine b") ||
			strings.Contains(res.Output, "root a") || strings.Contains(res.Output, "is a directory") {
			t.Errorf("%s: %s", name, res.Output)
		}
	}
}

func TestReadSeveralKeepsTheAnswerShort(t *testing.T) {
	tool := newTool(t)
	big := strings.Repeat("x", MaxReadBytes*2/3)
	put(t, tool, "one.txt", big)
	put(t, tool, "two.txt", big)
	put(t, tool, "small.txt", "still fits")
	put(t, tool, "huge.txt", strings.Repeat("y", MaxReadBytes+10))

	res := readSeveral(t, context.Background(), tool, fileInput{Paths: []string{"one.txt", "two.txt", "small.txt"}})
	if len(res.Output) > MaxReadBytes+1024 {
		t.Fatalf("answer is %d bytes", len(res.Output))
	}
	if !strings.Contains(res.Output, "still fits") || !strings.Contains(res.Output, "too long: two.txt]") {
		t.Fatalf("end of answer: %s", res.Output[len(res.Output)-200:])
	}
	res = readSeveral(t, context.Background(), tool, fileInput{Paths: []string{"huge.txt", "small.txt"}})
	if !strings.Contains(res.Output, "file truncated") || !strings.Contains(res.Output, "too long: small.txt]") {
		t.Fatalf("end of answer: %s", res.Output[len(res.Output)-200:])
	}
}

func TestReadSeveralLimits(t *testing.T) {
	tool := newTool(t)
	put(t, tool, "a.txt", "l1\nl2\nl3\n")
	put(t, tool, "b.txt", "m1\nm2\nm3\n")

	if res := readSeveral(t, context.Background(), tool, fileInput{Paths: []string{"a.txt"}}); res.Output != "l1\nl2\nl3\n" {
		t.Errorf("one file reads like path: %q", res.Output)
	}
	res := readSeveral(t, context.Background(), tool, fileInput{Paths: []string{"a.txt", "b.txt"}, StartLine: 2, EndLine: 2})
	if !strings.Contains(res.Output, "l2") || !strings.Contains(res.Output, "m2") || strings.Contains(res.Output, "l3") {
		t.Errorf("lines: %q", res.Output)
	}
	many := make([]string, maxReadPaths+1)
	for i := range many {
		many[i] = fmt.Sprintf("f%d", i)
	}
	if res := readSeveral(t, context.Background(), tool, fileInput{Paths: many}); !res.IsError || !strings.Contains(res.Output, "at most 20") {
		t.Errorf("too many: %q", res.Output)
	}
	invokeExpectErr(t, tool, fileInput{Op: "delete", Path: "a.txt", Paths: []string{"b.txt"}}, "only for op=read")
	if _, err := os.Stat(filepath.Join(tool.root, "a.txt")); err != nil {
		t.Error("a refused delete removed a file")
	}
}
