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

// Only a new home may be made guarded: an existing install whose env file is
// gone still has its journal, and must keep the posture its owner runs.
// Both ways the installers start the daemon, the service and "run", use it.
func TestInstallersGuardNewHomesOnly(t *testing.T) {
	for file, want := range map[string][]string{
		"../../install.sh":  {`[ ! -d "$AGEZT_HOME/journal" ] || return 0`, "$(policy_env)", `policy="$(env_file_value AGEZT_POLICY_PROFILE)"`, `AGEZT_POLICY_PROFILE="${policy:-${AGEZT_POLICY_PROFILE:-}}"`},
		"../../install.ps1": {`if (Test-Path -LiteralPath (Join-Path $AgeztHome 'journal')) { return '' }`, "$(Get-PolicyEnv)", `if ($policy) { $env:AGEZT_POLICY_PROFILE = $policy }`},
	} {
		src, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		for _, w := range append(want, "AGEZT_POLICY_PROFILE=guarded") {
			if strings.Count(string(src), w) != 1 {
				t.Errorf("%s must contain %q exactly once", file, w)
			}
		}
	}
}
