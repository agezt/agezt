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
		return health.Fail(name, baseErr.Error(), "set AGEZT_HOME to a folder you can write to")
	}
	info, err := os.Stat(base)
	if os.IsNotExist(err) {
		return health.Warn(name, base+" (not created yet)",
			fmt.Sprintf("start `%s` once; it makes the folder", brand.Binary))
	}
	if err != nil {
		return health.Fail(name, err.Error(), "allow your user to read and write AGEZT's folder")
	}
	if !info.IsDir() {
		return health.Fail(name, base+" is a file, not a folder", "move the file away or set AGEZT_HOME")
	}
	// Prove writability rather than guessing from mode bits. The probe goes
	// through the platform's atomic writer like every other file the CLI
	// writes: a unique temp, fsynced, chmodded, renamed into place, and the
	// temp is gone either way. A plain os.WriteFile here would be a raw
	// write the forbidden-call gate counts — and the probe's whole point is
	// to be a faithful sample of what a write to this directory does.
	probe := filepath.Join(base, ".doctor-probe")
	if werr := atomicfile.WriteFile(probe, []byte("ok"), 0o600); werr != nil {
		if atomicfile.DiskFull(werr) {
			return health.Fail(name, base+" (the disk is full)", "free some space; AGEZT does nothing that it cannot record")
		}
		return health.Fail(name, base+" (not writable: "+werr.Error()+")", "allow your user to write to this folder")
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
		return health.Fail(name, "cannot read memory.json: "+err.Error(), "allow your user to read and write AGEZT's folder")
	}
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		if !repair {
			return health.Warn(name, "memory.json is empty", "run `agt doctor --repair` to start a new one")
		}
		if err := filestore.Save(path, map[string]json.RawMessage{}); err != nil {
			return health.Fail(name, "cannot repair empty memory.json: "+err.Error(), "allow your user to read and write AGEZT's folder")
		}
		return health.Pass(name, "memory.json was empty; a new one is in place")
	}
	clean := bytes.TrimPrefix(trimmed, []byte{0xEF, 0xBB, 0xBF})
	var decoded map[string]json.RawMessage
	if err := json.Unmarshal(clean, &decoded); err != nil {
		if !repair {
			return health.Fail(name, "memory.json is damaged: "+err.Error(), "run `agt doctor --repair` to keep a copy of it and start a new one")
		}
		backup := path + ".bad-" + time.Now().Format("20060102-150405")
		if err := os.Rename(path, backup); err != nil {
			return health.Fail(name, "cannot make a copy of the damaged memory.json: "+err.Error(), "allow your user to read and write AGEZT's folder")
		}
		if err := filestore.Save(path, map[string]json.RawMessage{}); err != nil {
			return health.Fail(name, "the damaged memory.json was moved away, but no new one could be made: "+err.Error(), "the old one is in "+backup+"; allow your user to write to its folder")
		}
		return health.Pass(name, "memory.json was damaged; the old one is kept as "+filepath.Base(backup)+" and a new one is in place")
	}
	if !bytes.Equal(clean, trimmed) {
		if !repair {
			return health.Warn(name, "memory.json starts with extra bytes that an editor put there", "it still works; `agt doctor --repair` removes them")
		}
		if err := filestore.Save(path, decoded); err != nil {
			return health.Fail(name, "cannot write memory.json: "+err.Error(), "allow your user to read and write AGEZT's folder")
		}
		return health.Pass(name, "removed the extra bytes; "+noted(len(decoded)))
	}
	return health.Pass(name, noted(len(decoded)))
}

func noted(n int) string {
	return fmt.Sprintf("%d %s, all readable", n, plural(n, "note", "notes"))
}

func checkPlugins() health.Check {
	spec := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "PLUGINS"))
	if spec == "" {
		return health.Pass("plugins", "none is set up")
	}
	entries, err := pluginapi.ParsePluginSpec(spec)
	if err != nil {
		return health.Fail("plugins", "AGEZT_PLUGINS cannot be read: "+err.Error(),
			"the daemon will not start until it is right: AGEZT_PLUGINS=\"<prefix>=<path> [args],…\"")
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
			return health.Fail("plugins", "AGEZT_PLUGIN_PINS cannot be read: "+err.Error(),
				"the daemon will not start until it is right: AGEZT_PLUGIN_PINS=\"<prefix>=<hash>,…\"")
		}
	}
	var allowed pluginapi.ToolAllowlistSpec
	if toolSpec := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "PLUGIN_TOOLS")); toolSpec != "" {
		allowed, err = pluginapi.ParseToolAllowlistSpec(toolSpec)
		if err != nil {
			return health.Fail("plugins", "AGEZT_PLUGIN_TOOLS cannot be read: "+err.Error(),
				"the daemon will not start until it is right: AGEZT_PLUGIN_TOOLS=\"<prefix>=<tool>+<tool>,…\"")
		}
	}
	var envGrants pluginapi.ToolAllowlistSpec
	if grantSpec := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "PLUGIN_ENV")); grantSpec != "" {
		envGrants, err = pluginapi.ParseToolAllowlistSpec(grantSpec)
		if err != nil {
			return health.Fail("plugins", "AGEZT_PLUGIN_ENV cannot be read: "+err.Error(),
				"the daemon will not start until it is right: AGEZT_PLUGIN_ENV=\"<prefix>=<VAR>+<VAR>,…\"")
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
			fmt.Sprintf("%d set up, but these entries belong to none of them: %s",
				len(entries), strings.Join(stale, ", ")),
			"correct the name or remove the entry from AGEZT_PLUGIN_PINS, AGEZT_PLUGIN_TOOLS or AGEZT_PLUGIN_ENV")
	}

	detail := fmt.Sprintf("%d set up", len(entries))
	if len(pins) > 0 {
		detail += fmt.Sprintf(", %d accepted only in one exact version", len(pins))
	}
	if len(allowed) > 0 {
		detail += fmt.Sprintf(", %d limited to some tools", len(allowed))
	}
	return health.Pass("plugins", detail)
}

func checkTenantPeers(spec string) (health.Check, bool) {
	if spec == "" {
		return health.Check{}, false
	}
	tp, err := peer.ParseTenantPeers(spec)
	if err != nil {
		return health.Fail("tenant-peers", "AGEZT_TENANT_PEERS cannot be read: "+err.Error(),
			"the daemon will not start until it is right: {\"<workspace>\":\"name=url|token,…\"}"), true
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
		parts[i] = fmt.Sprintf("%s (%d)", t, len(tp[t]))
	}

	if len(dropped) > 0 {
		loaded := "none"
		if len(parts) > 0 {
			loaded = strings.Join(parts, ", ")
		}
		return health.Warn("tenant-peers",
			fmt.Sprintf("these workspaces name no computer and use the common list: %s; with a list of their own: %s",
				strings.Join(dropped, ", "), loaded),
			"name computers for them, or remove their entry from AGEZT_TENANT_PEERS"), true
	}
	if len(tp) == 0 {
		return health.Pass("tenant-peers", "no workspace has a list of its own"), true
	}
	return health.Pass("tenant-peers",
		"workspaces with a list of their own: "+strings.Join(parts, ", ")), true
}

func checkVersionSkew(status map[string]any) health.Check {
	const name = "version skew"
	daemonVer, _ := status["daemon"].(string)
	daemonProto := intOfStatus(status["protocol"])
	if daemonVer == brand.Version && daemonProto == int64(brand.ProtocolVersion) {
		return health.Pass(name, fmt.Sprintf("%s and the daemon are the same version, %s", brand.CLI, brand.Version))
	}
	return health.Warn(name,
		fmt.Sprintf("%s is %s (protocol %d), the daemon is %s (protocol %d)", brand.CLI, brand.Version, brand.ProtocolVersion, daemonVer, daemonProto),
		fmt.Sprintf("restart the daemon: `%s shutdown`, then `%s`", brand.CLI, brand.Binary))
}
