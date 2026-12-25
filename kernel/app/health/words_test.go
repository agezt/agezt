// SPDX-License-Identifier: MIT

package health

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// The console shows these texts to people who never read the code. This keeps out what
// they do not know: "run(s)", words of the daemon's own making, dashes for full stops.
func TestTheChecksSpeakPlainly(t *testing.T) {
	jargon := regexp.MustCompile(`"[^"]*(\(s\)| — |HITL|egress|loopback|SSRF|cadence|resident is|\bthrottled \w|operator)[^"]*"`)
	files, err := filepath.Glob("*.go")
	if err != nil || len(files) == 0 {
		t.Fatalf("no sources: %v", err)
	}
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		src, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for i, line := range strings.Split(string(src), "\n") {
			if hit := jargon.FindString(line); hit != "" && hit != `"approvals (HITL)"` && !strings.Contains(line, `m["loopback"]`) {
				t.Errorf("%s:%d: %s", f, i+1, hit)
			}
		}
	}
}

func TestCount(t *testing.T) {
	for n, want := range map[int64]string{0: "0 runs", 1: "1 run", 12: "12 runs"} {
		if got := count(n, "run"); got != want {
			t.Errorf("count(%d) = %q, want %q", n, got, want)
		}
	}
}
