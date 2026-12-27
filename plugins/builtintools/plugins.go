// SPDX-License-Identifier: MIT

package builtintools

// External-plugin host spec (Phase 2.2 PR 6): the AGEZT_PLUGINS spawn
// loop that used to close cmd/agezt's buildTools, migrated as ONE spec
// whose Built carries every plugin's tools (Extra), the plugin manifest
// (Infos) and the M900 declared capabilities (Caps). The spec is
// registered LAST and marked YieldOnConflict, so a plugin tool whose
// prefixed name collides with an in-process tool is dropped by
// toolregapi.BuildAll with a warning — in-process wins, never a boot error
// (the historical semantic, made explicit).

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/pluginapi"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/contract/toolregapi"
	"github.com/agezt/agezt/kernel/contract/types"
	"github.com/agezt/agezt/kernel/envscrub"
	"github.com/agezt/agezt/kernel/redact"
)

// specPlugins — external plugins via the AGEZT_PLUGINS env var (M1.y). Format:
//
//	AGEZT_PLUGINS="<prefix>=<path> <args...>"[,...]
//
// e.g. AGEZT_PLUGINS="search=/usr/local/bin/agezt-search,scrape=/opt/scraper".
// Each plugin is spawned at daemon start; its tools register under the given
// prefix. A plugin that fails to initialize is logged to stderr and skipped;
// the daemon continues with non-plugin tools so a broken plugin can't take
// down the kernel. Malformed AGEZT_PLUGIN_PINS / AGEZT_PLUGIN_TOOLS /
// AGEZT_PLUGINS specs are hard startup errors (fast operator feedback on a
// security setting beats a silently-broken pin).
func specPlugins() toolregapi.Spec {
	return toolregapi.Spec{
		Name:            "plugins",
		YieldOnConflict: true, // plugin tools always lose to in-process names
		Build:           buildPlugins,
	}
}

func buildPlugins(d toolregapi.BuildDeps) (toolregapi.Built, error) {
	spec := strings.TrimSpace(d.Get(brand.EnvPrefix + "PLUGINS"))
	if spec == "" {
		return toolregapi.Built{}, nil
	}
	// Parse pin spec first (M1.ff). A syntactically-bad pin is a hard startup
	// error — operators want fast feedback on a security setting, not a
	// silently-broken pin that lets a modified binary slip through next
	// reboot. Unknown pins (for plugins not in AGEZT_PLUGINS) become warnings
	// after the plugin loop runs.
	var pins pluginapi.PinSpec
	if pinSpec := strings.TrimSpace(d.Get(brand.EnvPrefix + "PLUGIN_PINS")); pinSpec != "" {
		parsed, err := pluginapi.ParsePinSpec(pinSpec)
		if err != nil {
			return toolregapi.Built{}, fmt.Errorf("%sPLUGIN_PINS: %w", brand.EnvPrefix, err)
		}
		pins = parsed
	}
	// Tool allowlist (M1.hh) — same hard-error semantics as pins.
	var allowedTools pluginapi.ToolAllowlistSpec
	if allowSpec := strings.TrimSpace(d.Get(brand.EnvPrefix + "PLUGIN_TOOLS")); allowSpec != "" {
		parsed, err := pluginapi.ParseToolAllowlistSpec(allowSpec)
		if err != nil {
			return toolregapi.Built{}, fmt.Errorf("%sPLUGIN_TOOLS: %w", brand.EnvPrefix, err)
		}
		allowedTools = parsed
	}
	// Env grants — same spec shape and hard-error semantics as the tool
	// allowlist: prefix=NAME1+NAME2 passes exactly those variables to that
	// plugin on top of the scrubbed base environment (pluginEnv).
	var envGrants pluginapi.ToolAllowlistSpec
	if grantSpec := strings.TrimSpace(d.Get(brand.EnvPrefix + "PLUGIN_ENV")); grantSpec != "" {
		parsed, err := pluginapi.ParseToolAllowlistSpec(grantSpec)
		if err != nil {
			return toolregapi.Built{}, fmt.Errorf("%sPLUGIN_ENV: %w", brand.EnvPrefix, err)
		}
		envGrants = parsed
	}
	// Parse the spec up front (M223). A malformed entry — missing '=', empty
	// path, or a duplicate prefix — is a hard startup error, matching the
	// pin/allowlist specs parsed just above. A repeated prefix used to spawn
	// two processes whose tools then collided with a misleading "in-process
	// version" warning; rejecting it surfaces the typo instead.
	entries, err := pluginapi.ParsePluginSpec(spec)
	if err != nil {
		return toolregapi.Built{}, fmt.Errorf("%sPLUGINS: %w", brand.EnvPrefix, err)
	}
	usedPrefixes := make([]string, 0, len(entries))
	// Scrub secrets of known formats from plugin stderr before it reaches the
	// daemon log (M229). Pattern-only (no literals) — a plugin leaks its own
	// secrets, not the daemon's.
	pluginRedactor := redact.New()

	var built toolregapi.Built
	var registered []string
	var spawned []pluginapi.Spawned

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	for _, e := range entries {
		prefix := e.Prefix
		usedPrefixes = append(usedPrefixes, prefix)
		cfg := pluginapi.SpawnRequest{
			Path: e.Path,
			Args: e.Args,
			Logger: func(line string) {
				fmt.Fprintln(d.Stderr, pluginLogLine(pluginRedactor, prefix, line))
			},
			PinnedHash:   pins[prefix],         // empty if no pin configured for this prefix
			AllowedTools: allowedTools[prefix], // nil if no allowlist for this prefix
			Env:          pluginEnv(d.Get, envGrants[prefix]),
		}
		// The spawn itself is the HOST's job (the binary pinning, the frame
		// caps, the callback bridge, the teardown), and this plugin may not
		// name the host's module: the daemon hands the contract's port over.
		if d.Plugins == nil {
			return toolregapi.Built{}, fmt.Errorf("%sPLUGINS: the plugin host is not available", brand.EnvPrefix)
		}
		p, err := d.Plugins.Spawn(ctx, cfg)
		if err != nil {
			fmt.Fprintf(d.Stderr, "WARNING: plugin %q (%s) failed to start: %v\n", prefix, e.Path, err)
			built.Infos = append(built.Infos, types.PluginInfo{Prefix: prefix, Path: e.Path, Args: append([]string(nil), e.Args...), HashPinned: pins[prefix] != "", Error: err.Error()})
			continue
		}
		spawned = append(spawned, p)
		pluginTools := p.Tools(prefix + ".")
		declaredCaps := p.ToolCapabilities(prefix + ".") // M900: manifest-declared policy axes
		names := make([]string, 0, len(pluginTools))
		for name, tool := range pluginTools {
			if built.Extra == nil {
				built.Extra = map[string]toolapi.Tool{}
			}
			built.Extra[name] = tool
			names = append(names, name)
			if built.Caps == nil {
				built.Caps = map[string]string{}
			}
			built.Caps[name] = declaredCaps[name] // "" is governed as plugin.call
		}
		slices.Sort(names)
		registered = append(registered, fmt.Sprintf("plugin:%s(%d tools)", prefix, len(pluginTools)))
		// Record manifest entry. ToolCount here is the loaded count; a name
		// later dropped by BuildAll's in-process-wins conflict handling is
		// subtracted by Set.PluginManifest, so the served tool_count stays
		// the post-conflict number — what the model actually sees — and the
		// operator can spot when a conflict shadowed a tool they expected.
		built.Infos = append(built.Infos, types.PluginInfo{
			Prefix:       prefix,
			Path:         e.Path,
			Args:         append([]string(nil), e.Args...),
			ToolCount:    len(pluginTools),
			Tools:        names,
			HashPinned:   pins[prefix] != "",
			AllowedTools: append([]string(nil), allowedTools[prefix]...),
		})
	}
	// Warn about pin entries that didn't match any spawned plugin (typo,
	// removed plugin, etc.) — surfaces stale config without failing the daemon.
	for _, stale := range pins.UnusedPins(usedPrefixes) {
		fmt.Fprintf(d.Stderr, "WARNING: %sPLUGIN_PINS has entry for %q but no plugin with that prefix was loaded\n", brand.EnvPrefix, stale)
	}
	for _, stale := range allowedTools.Unused(usedPrefixes) {
		fmt.Fprintf(d.Stderr, "WARNING: %sPLUGIN_TOOLS has entry for %q but no plugin with that prefix was loaded\n", brand.EnvPrefix, stale)
	}
	for _, stale := range envGrants.Unused(usedPrefixes) {
		fmt.Fprintf(d.Stderr, "WARNING: %sPLUGIN_ENV has entry for %q but no plugin with that prefix was loaded\n", brand.EnvPrefix, stale)
	}
	built.Desc = strings.Join(registered, ", ")
	if len(spawned) > 0 {
		built.Close = func() error {
			var errs []error
			for _, p := range spawned {
				errs = append(errs, p.Close())
			}
			return errors.Join(errs...)
		}
	}
	return built, nil
}

// pluginEnv is the environment a plugin child starts with: the scrubbed OS
// base (PATH, HOME, locale, temp dirs — no secret-shaped names) plus exactly
// the variables AGEZT_PLUGIN_ENV grants this plugin.
//
// It used to be nil, which os/exec treats as "inherit everything": every
// third-party plugin received the daemon's full environment — every provider
// API key, the vault passphrase, channel tokens — while MCP servers, ACP
// agents and the coding bridge already got the scrubbed one. A plugin that
// needs a credential now receives it by name, and only that one.
func pluginEnv(get func(string) string, grants []string) []string {
	env := envscrub.Scrubbed()
	for _, name := range grants {
		if v := get(name); v != "" {
			env = append(env, name+"="+v)
		}
	}
	return env
}

// pluginLogLine formats a plugin's stderr line for the daemon log, scrubbing
// any secret of a known format it may have printed (M229). A third-party
// plugin's stderr is untrusted output that lands directly in the operator's
// logs — a path the bus redactor (which only covers journaled events) does not
// touch. Pattern-based redaction is the right fit here: a plugin leaks its OWN
// secrets, which the daemon doesn't hold as literals but whose formats (sk-,
// Telegram, Groq, …) the built-in detectors catch.
func pluginLogLine(r *redact.Redactor, prefix, line string) string {
	return fmt.Sprintf("[plugin:%s] %s", prefix, r.Redact(line))
}
