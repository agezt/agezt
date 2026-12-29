// SPDX-License-Identifier: MIT

package main

import (
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/app/acpbridge"
	"github.com/agezt/agezt/kernel/app/pluginhost"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/contract/toolregapi"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/kernel/warden"
	"github.com/agezt/agezt/plugins/builtintools"
)

// buildTools builds the first-party tool map for the kernel — entirely from
// the kernel/toolreg registry (Phase 2.2; the specs live in
// plugins/builtintools, the tool mirror of builtinchannels):
//
//	tools map + registry Set + plugin manifest + per-tool policy cap map +
//	human banner description.
//
// The *toolregapi.Set carries the built specs alongside the map so main.go can
// drive the remaining phases against the SAME instances the map holds:
// Set.ApplyPreOpen before runtime.Open, Set.Configure after it, and
// Set.ConfigureLate once the live channels + shared board store exist.
// notifyTargets (channel kind → operator allowlist ids, derived from the
// channel manifests BEFORE this call) gates the notify/send_media specs.
// AGEZT_ALLOW_ALL is the master permissive switch (M611): it implies the full
// open posture for the network tools too — any host, including loopback and
// the private network.
func buildTools(baseDir string, stderr io.Writer, ward warden.Engine, notifyTargets map[string][]string) (map[string]toolapi.Tool, *toolregapi.Set, []kernelruntime.PluginInfo, map[string]string, string, error) {
	set, err := buildToolSet(toolBuildDeps(baseDir, stderr, ward, notifyTargets))
	if err != nil {
		return nil, nil, nil, nil, "", err
	}

	// Arm the netguard drift alarm against the REAL built Set (2026-08-12).
	// Set.NetguardGaps reports egress-guarded specs whose built instances do
	// not implement NetguardAware — their SSRF refusals never reach the
	// journal, so a blocked request looks identical to one that was never
	// made. The check existed since Phase 2.2 but only its unit test ever
	// called it, against a fixture Set; a real gap at boot was undetectable.
	//
	// Warn and continue rather than refuse: an unjournaled refusal is a
	// visibility loss, not an open door (the guard still blocks), and a
	// recoverable mismatch must degrade rather than take the daemon down.
	if gaps := set.NetguardGaps(); len(gaps) > 0 {
		fmt.Fprintf(stderr, "warning: netguard-guarded tools not journaling their refusals: %s\n", strings.Join(gaps, ", "))
	}

	return set.Tools(), set, set.PluginManifest(), set.ToolCapabilities(), strings.Join(set.Descs(), ", "), nil
}

// buildToolSet builds a set of tools of its own. RegisterAll replaces the specs by name
// with fresh ones, and a set keeps the specs it was built from, so sets do not share an
// instance: the owner has one, and each tenant.
func buildToolSet(deps toolregapi.BuildDeps) (*toolregapi.Set, error) {
	builtintools.RegisterAll()
	return toolregapi.BuildAll(deps)
}

// toolBuildDeps assembles the pre-kernel dependencies the registry's Build
// phase hands to the tools.
//
// It is a named function (not an inline literal in buildTools) because the
// wiring it performs is a CONTRACT with the tools: the daemon hands over the
// implementations of the ports those tools read through. A port that is
// silently dropped here would leave a tool answering "not available" on every
// live daemon — invisible to every test that builds the tool by hand. The
// composition root's own test therefore asserts that the port this function
// supplies is present and answers the live catalogue.
func toolBuildDeps(baseDir string, stderr io.Writer, ward warden.Engine, notifyTargets map[string][]string) toolregapi.BuildDeps {
	return toolregapi.BuildDeps{
		BaseDir: baseDir,
		// Workspace root — both the file tool (scoped to it) and the shell
		// tool (runs in it, M609) use this so `dir`/`ls` (shell) and `file
		// read x` (file) agree on what "here" is.
		WorkspaceRoot: workspaceRoot(baseDir),
		Warden:        ward,
		Stderr:        stderr,
		Get:           os.Getenv,
		AllowAll:      os.Getenv(brand.EnvPrefix+"ALLOW_ALL") == "1",
		NotifyTargets: notifyTargets,
		// The acp_agent tool asks the ACP catalogue which agents this host
		// has installed and which command a slug maps to; the tool is a
		// plugin and may not name the catalogue module, so the daemon hands
		// the contract's port over.
		ACP: acpbridge.NewCatalog(),
		// The built-in tools plugin hosts out-of-process plugins; the host
		// side of that lives in a module the plugin may not name, so the
		// daemon hands the contract's spawn port over.
		Plugins: pluginhost.NewSpawner(),
	}
}

// applyPreOpen runs the registry's pre-Open phase against the daemon's
// configuration.
//
// It is a named function (not an inline call in main.go) because the wiring
// it performs is a CONTRACT with the tools: the daemon must hand the phase a
// port built over ITS OWN configuration, or the script-tool forge keeps
// reporting itself unavailable (M794) — and a call site nobody can reach is a
// call site nobody measures.
//
// The registry used to wrap the configuration itself, because the registry
// was the one place that knew both the contract and the daemon. The registry
// now lives in the CONTRACT layer (W3.39h) and may not name the daemon's
// runtime at all, so the composition root builds the port and hands THAT
// over — the adapter travels to the place that owns the configuration.
func applyPreOpen(set *toolregapi.Set, cfg *kernelruntime.Config) {
	if set == nil {
		return
	}
	set.ApplyPreOpen(runtimeConfigPort{cfg: cfg})
}

// councilSeatName labels the i-th council seat (M837): the first three get
// distinct elder names, the rest a numbered fallback.
func councilSeatName(i int) string {
	names := []string{"Elder Alpha", "Elder Beta", "Elder Gamma"}
	if i < len(names) {
		return names[i]
	}
	return fmt.Sprintf("Elder %d", i+1)
}
