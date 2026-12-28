// SPDX-License-Identifier: MIT

package browser

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestResolveActionDriverPath_FindsTheBundledDriver: the browser-use bundle is
// embedded in the binary AND shipped in the source tree — the skills module's
// built-in bundles (kernel/modules/skills/builtins). The driver lookup walks
// the working directory's ancestors to find it, so when the bundle moved into
// the module the lookup has to follow it: a stale path would silently resolve
// to nothing and the browser action would lose its driver in every source
// checkout (the e2e test skips when the driver is missing, so nothing else
// would notice).
func TestResolveActionDriverPath_FindsTheBundledDriver(t *testing.T) {
	driver := resolveActionDriverPath()
	if driver == "" {
		t.Fatal("the bundled browser-use driver was not found (the bundle path is stale)")
	}
	want := filepath.Join("kernel", "modules", "skills", "builtins", "browseruse", "scripts", "browse.mjs")
	if !strings.HasSuffix(filepath.ToSlash(driver), filepath.ToSlash(want)) {
		t.Errorf("the driver resolved to %q, want a path ending in %q", driver, want)
	}
	st, err := os.Stat(driver)
	if err != nil {
		t.Fatalf("stat the resolved driver: %v", err)
	}
	if st.IsDir() || st.Size() == 0 {
		t.Errorf("the resolved driver is not a readable file: %q", driver)
	}
}

// resolveActionDriverPath finds the bundled browser-use Playwright driver when
// running from a source checkout.
func resolveActionDriverPath() string {
	// The browser-use bundle lives in the skills module (W3.3), so the driver
	// script is looked up under the module's built-in bundles.
	rel := filepath.Join("kernel", "modules", "skills", "builtins", "browseruse", "scripts", "browse.mjs")
	candidates := []string{
		rel,
		filepath.Join("..", "..", rel),
	}
	if cwd, err := os.Getwd(); err == nil {
		for dir := cwd; ; dir = filepath.Dir(dir) {
			candidates = append(candidates, filepath.Join(dir, rel))
			parent := filepath.Dir(dir)
			if parent == dir {
				break
			}
		}
	}
	if exe, err := os.Executable(); err == nil {
		base := filepath.Dir(exe)
		candidates = append(candidates,
			filepath.Join(base, rel),
			filepath.Join(base, "..", rel),
		)
	}
	for _, c := range candidates {
		abs, err := filepath.Abs(c)
		if err != nil {
			continue
		}
		if st, err := os.Stat(abs); err == nil && !st.IsDir() {
			return abs
		}
	}
	return ""
}
