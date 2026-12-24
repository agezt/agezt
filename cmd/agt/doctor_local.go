// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/atomicfile"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/app/health"
	"github.com/agezt/agezt/kernel/contract/pluginapi"
	"github.com/agezt/agezt/kernel/platform/filestore"
	"github.com/agezt/agezt/plugins/tools/peer"
)

// The checks that need no daemon: its files, and the settings that keep it from
// starting.

func checkBaseDir(base string, baseErr error) health.Check {
	const name = "base directory"
	if baseErr != nil {
		return health.Fail(name, baseErr.Error(), "set AGEZT_HOME or check filesystem permissions")
	}
	info, err := os.Stat(base)
	if os.IsNotExist(err) {
		return health.Warn(name, base+" (not created yet)",
			fmt.Sprintf("run `%s` once to initialise it", brand.Binary))
	}
	if err != nil {
		return health.Fail(name, err.Error(), "check filesystem permissions")
	}
	if !info.IsDir() {
		return health.Fail(name, base+" exists but is not a directory", "remove the file or set AGEZT_HOME")
	}
	// Prove writability rather than guessing from mode bits. The probe goes
	// through the platform's atomic writer like every other file the CLI
	// writes: a unique temp, fsynced, chmodded, renamed into place, and the
	// temp is gone either way. A plain os.WriteFile here would be a raw
	// write the forbidden-call gate counts — and the probe's whole point is
	// to be a faithful sample of what a write to this directory does.
	probe := filepath.Join(base, ".doctor-probe")
	if werr := atomicfile.WriteFile(probe, []byte("ok"), 0o600); werr != nil {
		return health.Fail(name, base+" (not writable: "+werr.Error()+")", "fix ownership/permissions on the base dir")
	}
	_ = os.Remove(probe)
	return health.Pass(name, base+" (writable)")
}

func checkMemoryStoreFile(base string, repair bool) health.Check {
	const name = "memory store"
	path := filepath.Join(base, "memory", "memory.json")
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return health.Pass(name, "nothing remembered yet") // written with the first memory
	}
	if err != nil {
		return health.Fail(name, "cannot read memory.json: "+err.Error(), "check filesystem permissions")
	}
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		if !repair {
			return health.Warn(name, "memory.json is empty", "run `agt doctor --repair` to reset it to an empty JSON object")
		}
		if err := filestore.Save(path, map[string]json.RawMessage{}); err != nil {
			return health.Fail(name, "cannot repair empty memory.json: "+err.Error(), "check filesystem permissions")
		}
		return health.Pass(name, "repaired empty memory.json as empty store")
	}
	clean := bytes.TrimPrefix(trimmed, []byte{0xEF, 0xBB, 0xBF})
	var decoded map[string]json.RawMessage
	if err := json.Unmarshal(clean, &decoded); err != nil {
		if !repair {
			return health.Fail(name, "memory.json is not valid JSON: "+err.Error(), "run `agt doctor --repair` to back it up and recreate an empty store")
		}
		backup := path + ".bad-" + time.Now().Format("20060102-150405")
		if err := os.Rename(path, backup); err != nil {
			return health.Fail(name, "cannot back up corrupt memory.json: "+err.Error(), "check filesystem permissions")
		}
		if err := filestore.Save(path, map[string]json.RawMessage{}); err != nil {
			return health.Fail(name, "backed up corrupt memory.json but could not recreate it: "+err.Error(), "restore from "+backup+" after fixing permissions")
		}
		return health.Pass(name, "backed up corrupt memory.json to "+filepath.Base(backup)+" and recreated empty store")
	}
	if !bytes.Equal(clean, trimmed) {
		if !repair {
			return health.Warn(name, "memory.json has a UTF-8 BOM", "daemon tolerates it, but `agt doctor --repair` will normalize the file")
		}
		if err := filestore.Save(path, decoded); err != nil {
			return health.Fail(name, "cannot rewrite memory.json without BOM: "+err.Error(), "check filesystem permissions")
		}
		return health.Pass(name, fmt.Sprintf("normalized memory.json (%d record(s), BOM removed)", len(decoded)))
	}
	return health.Pass(name, fmt.Sprintf("memory.json valid (%d record(s))", len(decoded)))
}

func checkPlugins() health.Check {
	spec := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "PLUGINS"))
	if spec == "" {
		return health.Pass("plugins", "no external plugins configured")
	}
	entries, err := pluginapi.ParsePluginSpec(spec)
	if err != nil {
		return health.Fail("plugins", "AGEZT_PLUGINS is malformed: "+err.Error(),
			"the daemon will refuse to start — fix the spec: AGEZT_PLUGINS=\"<prefix>=<path> [args],…\"")
	}

	prefixes := make([]string, len(entries))
	for i, e := range entries {
		prefixes[i] = e.Prefix
	}

	// Pins and tool-allowlists are parsed with the same hard-error semantics;
	// a malformed one is equally startup-blocking.
	var pins pluginapi.PinSpec
	if pinSpec := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "PLUGIN_PINS")); pinSpec != "" {
		pins, err = pluginapi.ParsePinSpec(pinSpec)
		if err != nil {
			return health.Fail("plugins", "AGEZT_PLUGIN_PINS is malformed: "+err.Error(),
				"the daemon will refuse to start — fix the spec: AGEZT_PLUGIN_PINS=\"<prefix>=<hash>,…\"")
		}
	}
	var allowed pluginapi.ToolAllowlistSpec
	if toolSpec := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "PLUGIN_TOOLS")); toolSpec != "" {
		allowed, err = pluginapi.ParseToolAllowlistSpec(toolSpec)
		if err != nil {
			return health.Fail("plugins", "AGEZT_PLUGIN_TOOLS is malformed: "+err.Error(),
				"the daemon will refuse to start — fix the spec: AGEZT_PLUGIN_TOOLS=\"<prefix>=<tool>+<tool>,…\"")
		}
	}
	var envGrants pluginapi.ToolAllowlistSpec
	if grantSpec := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "PLUGIN_ENV")); grantSpec != "" {
		envGrants, err = pluginapi.ParseToolAllowlistSpec(grantSpec)
		if err != nil {
			return health.Fail("plugins", "AGEZT_PLUGIN_ENV is malformed: "+err.Error(),
				"the daemon will refuse to start — fix the spec: AGEZT_PLUGIN_ENV=\"<prefix>=<VAR>+<VAR>,…\"")
		}
	}

	// Stale pin/tool/env entries (a prefix with no matching plugin) are the
	// daemon's startup WARNINGs — surface them here too so a typo'd prefix is caught.
	var stale []string
	for _, p := range pins.UnusedPins(prefixes) {
		stale = append(stale, "pin:"+p)
	}
	for _, p := range allowed.Unused(prefixes) {
		stale = append(stale, "tools:"+p)
	}
	for _, p := range envGrants.Unused(prefixes) {
		stale = append(stale, "env:"+p)
	}
	if len(stale) > 0 {
		sort.Strings(stale)
		return health.Warn("plugins",
			fmt.Sprintf("%d plugin(s) configured, but these entries reference no plugin prefix: %s",
				len(entries), strings.Join(stale, ", ")),
			"fix the prefix or remove the stale AGEZT_PLUGIN_PINS/AGEZT_PLUGIN_TOOLS/AGEZT_PLUGIN_ENV entry")
	}

	detail := fmt.Sprintf("%d plugin(s) configured", len(entries))
	if len(pins) > 0 {
		detail += fmt.Sprintf(", %d pinned", len(pins))
	}
	if len(allowed) > 0 {
		detail += fmt.Sprintf(", %d allow-listed", len(allowed))
	}
	return health.Pass("plugins", detail)
}

func checkTenantPeers(spec string) (health.Check, bool) {
	if spec == "" {
		return health.Check{}, false
	}
	tp, err := peer.ParseTenantPeers(spec)
	if err != nil {
		return health.Fail("tenant-peers", "AGEZT_TENANT_PEERS is malformed: "+err.Error(),
			"the daemon will refuse to start — fix the spec (JSON: {\"<tenant>\":\"name=url|token,…\"})"), true
	}
	// Tenants present in the spec but with an empty peer set are silently
	// dropped by the parser — and so ignored by the daemon. Surface that: the
	// override the operator wrote does nothing, and the tenant falls back to the
	// global set with no other signal.
	var raw map[string]string
	var dropped []string
	if json.Unmarshal([]byte(spec), &raw) == nil {
		for tenant := range raw {
			if tenant = strings.TrimSpace(tenant); tenant != "" {
				if _, kept := tp[tenant]; !kept {
					dropped = append(dropped, tenant)
				}
			}
		}
	}
	sort.Strings(dropped)

	names := make([]string, 0, len(tp))
	for t := range tp {
		names = append(names, t)
	}
	sort.Strings(names)
	parts := make([]string, len(names))
	for i, t := range names {
		parts[i] = fmt.Sprintf("%s→%d peer(s)", t, len(tp[t]))
	}

	if len(dropped) > 0 {
		loaded := "none"
		if len(parts) > 0 {
			loaded = strings.Join(parts, ", ")
		}
		return health.Warn("tenant-peers",
			fmt.Sprintf("loaded %d override(s) [%s]; ignored (empty peer set): %s",
				len(tp), loaded, strings.Join(dropped, ", ")),
			"give the ignored tenant(s) peers, or remove the empty entry"), true
	}
	if len(tp) == 0 {
		return health.Pass("tenant-peers", "no per-tenant peer overrides"), true
	}
	return health.Pass("tenant-peers",
		fmt.Sprintf("%d tenant override(s): %s", len(tp), strings.Join(parts, ", "))), true
}

func checkVersionSkew(status map[string]any) health.Check {
	const name = "version skew"
	daemonVer, _ := status["daemon"].(string)
	daemonProto := intOfStatus(status["protocol"])
	if daemonVer == brand.Version && daemonProto == int64(brand.ProtocolVersion) {
		return health.Pass(name, fmt.Sprintf("client and daemon aligned (%s, protocol v%d)", brand.Version, brand.ProtocolVersion))
	}
	return health.Warn(name,
		fmt.Sprintf("client %s/v%d vs daemon %s/v%d", brand.Version, brand.ProtocolVersion, daemonVer, daemonProto),
		fmt.Sprintf("restart the daemon to align (`%s shutdown` then `%s`)", brand.CLI, brand.Binary))
}
