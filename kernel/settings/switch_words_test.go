// SPDX-License-Identifier: MIT

package settings

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// The console saves a switch as "on" or "off". Code that compares it with "1" leaves the
// switch without effect, and nobody is told. The two exceptions open a lot at once: they
// stay a matter of the environment, and their help says so.
func TestNoSwitchOfTheConsoleIsReadAsOneOnly(t *testing.T) {
	exceptions := map[string]bool{"AGEZT_ALLOW_ALL": true, "AGEZT_AWS_CREDENTIAL_PROCESS_ALLOWED": true}
	switches := map[string]bool{}
	for _, sec := range builtinSections() {
		for _, f := range sec.Fields {
			if f.Type != TypeBool {
				continue
			}
			if exceptions[f.Env] {
				if !strings.Contains(f.Help, f.Env+"=1 in the environment") {
					t.Errorf("%s: its help must say how it works: %q", f.Env, f.Help)
				}
				continue
			}
			switches[strings.TrimPrefix(f.Env, "AGEZT_")] = true
		}
	}
	oneOnly := regexp.MustCompile(`"(?:AGEZT_)?([A-Z0-9_]+)"\)+ [!=]= "1"`)
	for _, dir := range []string{"cmd", "kernel", "plugins"} {
		err := filepath.WalkDir(filepath.Join("..", "..", dir), func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
				return err
			}
			src, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			for _, m := range oneOnly.FindAllStringSubmatch(string(src), -1) {
				if switches[m[1]] {
					t.Errorf("%s reads AGEZT_%s as on only for \"1\"; use strutil.IsOn", path, m[1])
				}
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}
