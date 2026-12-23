// SPDX-License-Identifier: MIT

package brand

import (
	"os"
	"strings"
	"testing"
)

// The installers build a pinned tag. The pin stayed at v1.0.0 while the product
// moved on, so every new user got an old daemon. A release bumps Version; this
// makes it bump the pins too.
func TestInstallersPinTheCurrentVersion(t *testing.T) {
	for file, want := range map[string]string{
		"../../install.sh":  `AGEZT_REF="${AGEZT_REF:-v` + Version + `}"`,
		"../../install.ps1": `{ $env:AGEZT_REF } else { 'v` + Version + `' }`,
	} {
		src, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(src), want) {
			t.Errorf("%s does not install v%s by default (want %s)", file, Version, want)
		}
	}
}
