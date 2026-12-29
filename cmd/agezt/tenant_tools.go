// SPDX-License-Identifier: MIT

package main

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"

	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/kernel/warden"
)

// ownerTools are the tools a tenant's agents do not get, and why. Every other tool is
// built anew for the tenant, over its own home and bound to its own kernel.
var ownerTools = map[string]string{
	"schedule":   "only the owner's schedules are fired; one of a tenant would never run",
	"standing":   "only the owner's standing orders are watched",
	"notify":     "it writes to the owner's chats",
	"send_media": "it writes to the owner's chats",
	"board":      "it is the board of the owner's agents and of the peers",
	"config":     "it sets the daemon's own settings, which hold for everybody",
}

// tenantBuild keeps tenants that open at the same time apart: building a set replaces
// the registered specs, which are the process's.
var tenantBuild sync.Mutex

// openTenantKernel opens a tenant's kernel in dir. From the owner's configuration it
// takes the choices, such as the model and the limits, and none of the live parts:
// tools, stores and the workspace are the tenant's own. A tool is a door to what it was
// built over, so handing over the owner's would hand over the owner's home.
func openTenantKernel(owner kernelruntime.Config, id, dir string, wardOpts warden.Options, stdout io.Writer) (*kernelruntime.Kernel, error) {
	tenantBuild.Lock()
	defer tenantBuild.Unlock()

	cfg := owner
	cfg.BaseDir = dir
	cfg.TenantID = id                                   // stamped onto every run's ctx (M219)
	cfg.OnReload = nil                                  // no per-tenant reload wiring yet
	cfg.ConfigVault = nil                               // never the owner's vault: keys would share its namespace
	cfg.Schedules = nil                                 // openAppKernel opens the tenant's own
	cfg.Standing = nil                                  // likewise
	cfg.ScriptRunner = nil                              // set by applyPreOpen below, when there is a sandbox
	cfg.WorkspaceRoot = filepath.Join(dir, "workspace") // also when AGEZT_WORKSPACE names the owner's
	if err := os.MkdirAll(cfg.WorkspaceRoot, 0o755); err != nil {
		return nil, fmt.Errorf("workspace: %w", err)
	}

	ward := warden.NewWithOptions(nil, wardOpts)
	deps := toolBuildDeps(dir, io.Discard, ward, nil) // the owner's tools gave the warnings
	deps.WorkspaceRoot = cfg.WorkspaceRoot
	deps.TenantsDir = filepath.Dir(dir)
	set, err := buildToolSet(deps)
	if err != nil {
		return nil, err
	}
	cfg.Warden = ward
	cfg.Tools = set.Tools()
	for name := range ownerTools {
		delete(cfg.Tools, name)
	}
	cfg.Plugins = set.PluginManifest()
	cfg.ToolCapabilities = set.ToolCapabilities()
	cfg.OnClose = set.Close
	applyPreOpen(set, &cfg)

	k, err := openAppKernel(cfg)
	if err != nil {
		_ = set.Close()
		return nil, err
	}
	ward.SetBus(k.Bus())
	if err := set.Configure(toolKernelDeps(k, dir, stdout)); err != nil {
		_ = k.Close()
		return nil, err
	}
	return k, nil
}
